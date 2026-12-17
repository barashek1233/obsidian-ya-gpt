import { App, ItemView, WorkspaceLeaf, MarkdownRenderer, Notice, setIcon, Editor, MarkdownView, TFile, Platform, AbstractInputSuggest, FuzzySuggestModal } from "obsidian";
import type YaGptPlugin from "../main";
import { AIMessage as ChatMessage, AIClient } from "../api/types";
import { createAIClient, getActiveProvodEntry, clientSupportsTools } from "../api/factory";
import { VaultSearch } from "../vault/VaultSearch";
import { getT } from "../i18n";
import {
  StoredMessage, StoredToolCall, readChat, writeChat, createChat, chatsDirFor, chatMeta,
  listChats, listProjects, CHATS_SUBDIR,
} from "../projects/ChatStore";
import { TOOL_DEFS } from "../tools/definitions";
import { buildSandbox } from "../tools/sandbox";
import { executeTool, ToolContext, ToolExecResult } from "../tools/executor";
import { ToolConfirmModal } from "../tools/ToolConfirmModal";
import { CHAT_LIST_VIEW_TYPE } from "./ChatListView";

export const CHAT_VIEW_TYPE = "ya-gpt-chat";

export class ChatView extends ItemView {
  plugin: YaGptPlugin;
  private messages: StoredMessage[] = [];
  private chatFile: TFile | null = null;
  private abortController: AbortController | null = null;
  private isLoading = false;
  private vaultSearch: VaultSearch;
  // Inline edit context — set when triggered from editor selection
  private inlineEditor: Editor | null = null;
  private inlineSelection: string | null = null;

  // DOM refs
  private messagesContainer: HTMLElement;
  inputEl: HTMLTextAreaElement;
  private sendBtn: HTMLButtonElement;
  private stopBtn: HTMLButtonElement;
  private statusBar: HTMLElement;
  private modelBadge: HTMLElement;
  private chatTitleEl: HTMLElement;
  private projectLabelEl: HTMLElement;
  private viewportCleanup: (() => void) | null = null;
  private attachments: TFile[] = [];
  private attachmentsEl: HTMLElement;

  constructor(leaf: WorkspaceLeaf, plugin: YaGptPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.vaultSearch = new VaultSearch(plugin.app);
  }

  getViewType(): string {
    return CHAT_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Smart vault chat";
  }

  getIcon(): string {
    return "bot";
  }

  onOpen(): Promise<void> {
    this.buildUI();
    void this.initChat();
    return Promise.resolve();
  }

  private async initChat(): Promise<void> {
    try {
      await this.initChatInner();
    } catch (e) {
      console.error("ya-gpt initChat", e);
      new Notice(`❌ init: ${e instanceof Error ? e.message : String(e)}`);
      this.messages = [];
      this.renderWelcome();
    }
  }

  private async initChatInner(): Promise<void> {
    // migrate legacy single-chat localStorage into a file once
    const legacy = this.app.loadLocalStorage("ya-gpt-history");
    if (legacy) {
      try {
        const data: StoredMessage[] = JSON.parse(legacy);
        if (data.length) {
          const now = Date.now();
          const f = await createChat(this.app, chatsDirFor(""), {
            title: this.t.migratedChat, project: "", provider: this.plugin.settings.provider,
            model: "", created: now, updated: now,
          });
          await writeChat(this.app, f, chatMeta(this.app, f), data);
        }
      } catch { /* ignore */ }
      this.app.saveLocalStorage("ya-gpt-history", "");
    }
    const active = this.plugin.activeChatPath
      ? this.app.vault.getAbstractFileByPath(this.plugin.activeChatPath)
      : null;
    if (active instanceof TFile) { await this.openChat(active); return; }
    // else open most recent chat across all projects
    let newest: TFile | null = null; let newestTs = -1;
    const dirs = ["", ...listProjects(this.app).map((p) => p.folder)];
    for (const d of dirs) {
      for (const f of listChats(this.app, chatsDirFor(d))) {
        const ts = chatMeta(this.app, f).updated;
        if (ts > newestTs) { newestTs = ts; newest = f; }
      }
    }
    if (newest) await this.openChat(newest);
    else { this.messages = []; this.renderWelcome(); this.updateChatHeader(); }
  }

  async openChat(f: TFile): Promise<void> {
    try {
      const doc = await readChat(this.app, f);
      this.chatFile = f;
      this.plugin.activeChatPath = f.path;
      this.messages = doc.messages;
      this.messagesContainer.empty();
      if (this.messages.length === 0) this.renderWelcome();
      else for (const m of this.messages) this.renderMessage(m);
      this.updateChatHeader();
      this.scrollToBottom();
    } catch (e) {
      console.error("ya-gpt openChat", e);
      new Notice(`❌ openChat: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async newChat(): Promise<void> {
    try {
      const folder = this.currentProjectFolder();
      const now = Date.now();
      const f = await createChat(this.app, chatsDirFor(folder), {
        title: this.t.newChatTitle, project: folder, provider: this.plugin.settings.provider,
        model: "", created: now, updated: now,
      });
      await this.openChat(f);
      this.plugin.refreshChatList();
    } catch (e) {
      console.error("ya-gpt newChat", e);
      new Notice(`❌ newChat: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private currentProjectFolder(): string {
    if (!this.chatFile) return "";
    const parent = this.chatFile.parent;
    if (!parent) return "";
    if (parent.name === CHATS_SUBDIR) {
      const grand = parent.parent;
      return grand && grand.path !== "/" ? grand.path : "";
    }
    return parent.path === "/" ? "" : parent.path;
  }

  private updateChatHeader(): void {
    if (!this.chatTitleEl) return;
    const meta = this.chatFile ? chatMeta(this.app, this.chatFile) : null;
    this.chatTitleEl.setText(meta ? meta.title : this.t.newChatTitle);
    const folder = this.currentProjectFolder();
    const proj = listProjects(this.app).find((p) => p.folder === folder);
    this.projectLabelEl.setText(proj ? proj.name : this.t.noProject);
  }

  get t() { return getT(); }

  addAttachment(f: TFile): void {
    if (this.attachments.some((a) => a.path === f.path)) return;
    this.attachments.push(f);
    this.renderAttachments();
  }

  private removeAttachment(path: string): void {
    this.attachments = this.attachments.filter((a) => a.path !== path);
    this.renderAttachments();
  }

  private renderAttachments(): void {
    this.attachmentsEl.empty();
    if (this.attachments.length === 0) {
      this.attachmentsEl.hide();
      return;
    }
    this.attachmentsEl.show();
    for (const f of this.attachments) {
      const chip = this.attachmentsEl.createDiv("yagpt-attach-chip");
      chip.createEl("span", { text: f.basename, cls: "yagpt-attach-chip-name", attr: { title: f.path } });
      const x = chip.createEl("button", {
        cls: "yagpt-attach-chip-x",
        attr: { title: this.t.attachRemove, "aria-label": this.t.attachRemove },
      });
      setIcon(x, "x");
      x.addEventListener("click", () => this.removeAttachment(f.path));
    }
  }

  onClose(): Promise<void> {
    this.abortController?.abort();
    this.viewportCleanup?.();
    this.viewportCleanup = null;
    return Promise.resolve();
  }

  private buildUI(): void {
    const root = this.containerEl.children[1] as HTMLElement;
    root.empty();
    root.addClass("yagpt-chat-root");

    // Мобильная клавиатура: контейнеры Obsidian могут не сжиматься (или
    // сохраняют запас под нижнюю панель), поэтому при открытой клавиатуре
    // прибиваем поле ввода к низу видимой области через position:fixed.
    if (Platform.isMobile && window.visualViewport) {
      const vv = window.visualViewport;
      const onViewport = () => {
        const kbOpen = window.innerHeight - vv.height > 150 || vv.offsetTop > 150;
        const inputArea = root.querySelector(".yagpt-input-area") as HTMLElement | null;
        if (kbOpen && inputArea) {
          const rect = root.getBoundingClientRect();
          inputArea.style.position = "fixed";
          inputArea.style.bottom = "0";
          inputArea.style.left = `${rect.left}px`;
          inputArea.style.width = `${rect.width}px`;
          inputArea.style.zIndex = "var(--layer-popover, 30)";
          this.messagesContainer.style.paddingBottom = `${inputArea.offsetHeight + 8}px`;
        } else if (inputArea) {
          inputArea.style.position = "";
          inputArea.style.bottom = "";
          inputArea.style.left = "";
          inputArea.style.width = "";
          inputArea.style.zIndex = "";
          this.messagesContainer.style.paddingBottom = "";
        }
        this.scrollToBottom();
      };
      vv.addEventListener("resize", onViewport);
      vv.addEventListener("scroll", onViewport);
      this.viewportCleanup = () => {
        vv.removeEventListener("resize", onViewport);
        vv.removeEventListener("scroll", onViewport);
      };
    }

    // Header
    const header = root.createDiv("yagpt-chat-header");
    const headerLeft = header.createDiv("yagpt-chat-header-left");

    const logo = headerLeft.createDiv("yagpt-logo");
    logo.createEl("span", { text: "Я", cls: "yagpt-logo-letter" });

    const titleBlock = headerLeft.createDiv("yagpt-header-title-block");
    this.projectLabelEl = titleBlock.createEl("span", { text: "", cls: "yagpt-project-label" });
    this.chatTitleEl = titleBlock.createEl("span", { text: "Smart vault chat", cls: "yagpt-header-title" });
    this.modelBadge = titleBlock.createEl("span", { cls: "yagpt-model-badge" });
    this.updateModelBadge();

    const headerActions = header.createDiv("yagpt-chat-header-actions");

    // Open projects/chats list
    const listBtn = headerActions.createEl("button", {
      cls: "yagpt-icon-btn",
      attr: { title: this.t.chatListTitle, "aria-label": this.t.chatListTitle },
    });
    setIcon(listBtn, "folders");
    listBtn.addEventListener("click", () => void this.plugin.activateChatList());

    // New chat button
    const newChatBtn = headerActions.createEl("button", {
      cls: "yagpt-icon-btn",
      attr: { title: this.t.btnNewChat, "aria-label": this.t.btnNewChat },
    });
    setIcon(newChatBtn, "plus");
    newChatBtn.addEventListener("click", () => void this.newChat());

    // Settings button
    const settingsBtn = headerActions.createEl("button", {
      cls: "yagpt-icon-btn",
      attr: { title: this.t.btnSettings, "aria-label": this.t.btnSettings },
    });
    setIcon(settingsBtn, "settings");
    settingsBtn.addEventListener("click", () => {
      const appWithSetting = this.app as App & { setting: { open: () => void; openTabById: (id: string) => void } };
      appWithSetting.setting.open();
      appWithSetting.setting.openTabById("ya-gpt");
    });

    // Messages area
    this.messagesContainer = root.createDiv("yagpt-messages");

    // Welcome screen (shown when no messages)
    this.renderWelcome();

    // Status bar
    this.statusBar = root.createDiv("yagpt-status-bar");
    this.statusBar.hide();

    // Input area
    const inputArea = root.createDiv("yagpt-input-area");

    // Attached files chips (explicit per-message context)
    this.attachmentsEl = inputArea.createDiv("yagpt-attachments");
    this.attachmentsEl.hide();

    const inputWrapper = inputArea.createDiv("yagpt-input-wrapper");

    this.inputEl = inputWrapper.createEl("textarea", {
      cls: "yagpt-textarea",
      attr: {
        placeholder: this.t.inputPlaceholder,
        rows: "1",
      },
    });

    // Auto-resize textarea
    this.inputEl.addEventListener("input", () => {
      this.inputEl.setCssProps({ height: "auto" });
      this.inputEl.setCssProps({ height: Math.min(this.inputEl.scrollHeight, 200) + "px" });
    });

    // Send on Ctrl+Enter or Cmd+Enter
    this.inputEl.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void this.handleSend();
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void this.handleSend();
      }
    });

    const btnGroup = inputWrapper.createDiv("yagpt-btn-group");

    const attachBtn = btnGroup.createEl("button", {
      cls: "yagpt-attach-btn",
      attr: { title: this.t.btnAttach, "aria-label": this.t.btnAttach },
    });
    setIcon(attachBtn, "paperclip");
    attachBtn.addEventListener("click", () => new AttachFileModal(this.app, this).open());

    new AttachSuggest(this.app, this.inputEl, this);

    this.stopBtn = btnGroup.createEl("button", {
      cls: "yagpt-stop-btn",
      attr: { title: this.t.btnStop },
    });
    this.stopBtn.hide();
    setIcon(this.stopBtn, "square");
    this.stopBtn.addEventListener("click", () => this.stopGeneration());

    this.sendBtn = btnGroup.createEl("button", { cls: "yagpt-send-btn", attr: { title: this.t.btnSend } });
    setIcon(this.sendBtn, "send");
    this.sendBtn.addEventListener("click", () => { void this.handleSend(); });

    // Footer hint
    const hint = inputArea.createDiv("yagpt-input-hint");
    hint.createEl("span", { text: this.t.inputHint });
  }

  private renderWelcome(): void {
    if (this.messages.length > 0) return;

    const welcome = this.messagesContainer.createDiv("yagpt-welcome");
    const logo = welcome.createDiv("yagpt-welcome-logo");
    logo.createEl("span", { text: "Я", cls: "yagpt-welcome-logo-letter" });
    welcome.createEl("h2", { text: "Smart vault chat", cls: "yagpt-welcome-title" });
    welcome.createEl("p", { text: this.t.welcomeSubtitle, cls: "yagpt-welcome-subtitle" });

    const suggestions = welcome.createDiv("yagpt-suggestions");
    const items = [
      { icon: "✍️", text: this.t.suggestionImprove },
      { icon: "📋", text: this.t.suggestionSummarize },
      { icon: "🔍", text: this.t.suggestionKeyIdeas },
      { icon: "🌐", text: this.t.suggestionTranslate },
    ];
    for (const item of items) {
      const chip = suggestions.createEl("button", { cls: "yagpt-suggestion-chip" });
      chip.createEl("span", { text: item.icon, cls: "yagpt-chip-icon" });
      chip.createEl("span", { text: item.text });
      chip.addEventListener("click", () => {
        this.inputEl.value = item.text;
        this.inputEl.dispatchEvent(new Event("input"));
        this.inputEl.focus();
      });
    }
  }

  private updateModelBadge(): void {
    const p = this.plugin.settings.provider;
    const provodEntry = p === "provod" ? getActiveProvodEntry(this.plugin.settings) : null;
    const badges: Record<string, string> = {
      yandex: this.plugin.settings.modelId.replace("yandexgpt", "YaGPT").replace("-lite", " Lite").replace("-32k", " 32k"),
      groq: this.plugin.settings.groqModel.split("-").slice(0, 3).join(" "),
      openai: this.plugin.settings.openaiModel,
      anthropic: this.plugin.settings.anthropicModel.split("-").slice(0, 2).join(" "),
      gigachat: this.plugin.settings.gigachatModel,
      provod: provodEntry ? (provodEntry.model || provodEntry.name) : "—",
      qwen: this.plugin.settings.qwenModel,
    };
    this.modelBadge.setText(badges[p] || p);
  }

  private async handleSend(): Promise<void> {
    const text = this.inputEl.value.trim();
    if (!text || this.isLoading) return;
    if (!this.chatFile) await this.newChat();
    if (!this.plugin.settings.apiKey && this.plugin.settings.provider === "yandex") {
      new Notice(this.t.errNoApiKey);
      const appWithSetting = this.app as App & { setting: { open: () => void; openTabById: (id: string) => void } };
      appWithSetting.setting.open();
      appWithSetting.setting.openTabById("ya-gpt");
      return;
    }

    // Clear welcome screen
    this.messagesContainer.find(".yagpt-welcome")?.remove();

    this.inputEl.value = "";
    this.inputEl.setCssProps({ height: "auto" });

    // Add user message
    const userMsg: StoredMessage = { role: "user", content: text, timestamp: Date.now() };
    this.messages.push(userMsg);
    this.renderMessage(userMsg);
    this.scrollToBottom();

    this.setLoading(true);

    try {
      if (this.plugin.settings.vaultSearchEnabled) {
        this.showStatus(this.t.statusSearching);
      }
      const { messages: apiMessages, sources } = await this.buildApiMessages();
      const attachedPaths = this.attachments.map((f) => f.path);
      this.attachments = [];
      this.renderAttachments();
      this.showStatus("");
      const client = createAIClient(this.plugin.settings, this.app);
      this.abortController = new AbortController();
      const signal = this.abortController.signal;

      let msgEl: HTMLElement | null = null;
      let assistantMsg: StoredMessage | null = null;
      if (this.plugin.settings.toolsEnabled && clientSupportsTools(client, this.plugin.settings)) {
        // inline-правка несовместима с агентным циклом
        this.inlineEditor = null;
        this.inlineSelection = null;
        await this.runAgentLoop(client, apiMessages, sources, attachedPaths, signal);
      } else {
        assistantMsg = { role: "assistant", content: "", timestamp: Date.now(), sources };
        this.messages.push(assistantMsg);
        msgEl = this.renderMessage(assistantMsg);
        const contentEl = msgEl.querySelector(".yagpt-msg-content") as HTMLElement;

        if (this.plugin.settings.streamResponse) {
          let fullText = "";
          const stream = client.completeStream(apiMessages);
          for await (const chunk of stream) {
            fullText = chunk;
            assistantMsg.content = fullText;
            contentEl.empty();
            await MarkdownRenderer.render(this.app, fullText, contentEl, "", this);
            this.scrollToBottom();
          }
          this.linkifyNoteRefs(contentEl);
        } else {
          const reply = await client.complete(apiMessages);
          assistantMsg.content = reply.text;
          contentEl.empty();
          await MarkdownRenderer.render(this.app, reply.text, contentEl, "", this);
          this.linkifyNoteRefs(contentEl);
          if (this.plugin.settings.showTokenCount && (reply.inputTokens || reply.outputTokens)) {
            this.showStatus(this.t.statusTokens(reply.inputTokens, reply.outputTokens));
          }
        }
      }

      // If inline edit mode — show replace button
      if (msgEl && this.inlineEditor && this.inlineSelection) {
        const bubble = msgEl.querySelector(".yagpt-msg-bubble") as HTMLElement;
        if (bubble) {
          const finalText = assistantMsg?.content ?? "";
          const capturedEditor = this.inlineEditor;
          const capturedSelection = this.inlineSelection;
          this.renderReplaceButton(bubble, finalText, capturedEditor, capturedSelection);
        }
        // Reset inline context
        this.inlineEditor = null;
        this.inlineSelection = null;
      }

      this.scrollToBottom();
      this.saveHistory();
    } catch (e) {
      if (e.name === "AbortError") {
        // User stopped generation - that's fine
        if (this.messages[this.messages.length - 1]?.role === "assistant") {
          const last = this.messages[this.messages.length - 1];
          if (!last.content && !last.toolCalls?.length) {
            this.messages.pop();
            this.messagesContainer.lastElementChild?.remove();
          }
        }
      } else {
        const errMsg: StoredMessage = {
          role: "assistant",
          content: `**Ошибка:** ${e.message}`,
          timestamp: Date.now(),
          error: true,
        };
        this.messages.push(errMsg);
        this.renderMessage(errMsg);
        new Notice(`❌ ${e.message}`);
      }
    } finally {
      this.setLoading(false);
      this.abortController = null;
    }
  }

  private async runAgentLoop(
    client: AIClient,
    apiMessages: ChatMessage[],
    sources: string[],
    attachedPaths: string[],
    signal: AbortSignal
  ): Promise<void> {
    const t = this.t;
    const settings = this.plugin.settings;
    const sandbox = buildSandbox(this.app, this.currentProjectFolder(), attachedPaths);
    apiMessages[0].content += "\n\n" + t.toolsSystemPrompt(sandbox.kind, sandbox.root, attachedPaths);

    const ctx: ToolContext = {
      app: this.app,
      sandbox,
      settings,
      signal,
      confirm: (req) => ToolConfirmModal.confirm(this.app, req, signal),
    };

    for (let iter = 0; iter < settings.maxToolIterations; iter++) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      this.showStatus(t.statusToolThinking(iter + 1));
      const resp = await client.completeTools!(apiMessages, TOOL_DEFS, signal);

      // Финальный ответ
      if (resp.toolCalls.length === 0) {
        const assistantMsg: StoredMessage = { role: "assistant", content: resp.text, timestamp: Date.now(), sources };
        this.messages.push(assistantMsg);
        const el = this.renderMessage(assistantMsg);
        const contentEl = el.querySelector(".yagpt-msg-content") as HTMLElement;
        if (contentEl) this.linkifyNoteRefs(contentEl);
        if (settings.showTokenCount && (resp.inputTokens || resp.outputTokens)) {
          this.showStatus(t.statusTokens(resp.inputTokens, resp.outputTokens));
        } else {
          this.showStatus("");
        }
        return;
      }

      // Assistant-ход с вызовами
      const storedCalls: StoredToolCall[] = resp.toolCalls.map((tc) => {
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(tc.arguments); } catch { args = { _raw: tc.arguments }; }
        return { id: tc.id, name: tc.name, args };
      });
      const callMsg: StoredMessage = { role: "assistant", content: resp.text || "", timestamp: Date.now(), toolCalls: storedCalls };
      this.messages.push(callMsg);
      this.renderMessage(callMsg);
      apiMessages.push({
        role: "assistant",
        content: resp.text || "",
        tool_calls: resp.toolCalls.map((tc) => ({
          id: tc.id, type: "function" as const,
          function: { name: tc.name, arguments: tc.arguments },
        })),
      });

      // Последовательное исполнение
      for (let i = 0; i < resp.toolCalls.length; i++) {
        const tc = resp.toolCalls[i];
        const result: ToolExecResult = signal.aborted
          ? { status: "error", content: t.toolCancelledResult }
          : await executeTool(tc, ctx);

        const toolMsg: StoredMessage = {
          role: "tool",
          content: result.content.slice(0, 4000), // в историю — обрезанная копия
          timestamp: Date.now(),
          toolCallId: tc.id,
          toolName: tc.name,
          toolArgs: storedCalls[i].args,
          toolStatus: result.status,
        };
        this.messages.push(toolMsg);
        this.renderMessage(toolMsg);
        apiMessages.push({ role: "tool", tool_call_id: tc.id, content: result.content });
        this.saveHistory();
        this.scrollToBottom();

        if (signal.aborted) {
          // каждому оставшемуся id — синтетический результат, иначе история невалидна
          for (let j = i + 1; j < resp.toolCalls.length; j++) {
            const rest = resp.toolCalls[j];
            const cancelledMsg: StoredMessage = {
              role: "tool", content: t.toolCancelledResult, timestamp: Date.now(),
              toolCallId: rest.id, toolName: rest.name, toolArgs: storedCalls[j].args, toolStatus: "error",
            };
            this.messages.push(cancelledMsg);
            this.renderMessage(cancelledMsg);
            apiMessages.push({ role: "tool", tool_call_id: rest.id, content: t.toolCancelledResult });
          }
          this.saveHistory();
          throw new DOMException("Aborted", "AbortError");
        }
      }
    }

    // Лимит итераций исчерпан
    const limitMsg: StoredMessage = { role: "assistant", content: t.toolLoopLimit(settings.maxToolIterations), timestamp: Date.now() };
    this.messages.push(limitMsg);
    this.renderMessage(limitMsg);
    this.showStatus("");
  }

  private async buildApiMessages(): Promise<{ messages: ChatMessage[]; sources: string[] }> {
    const msgs: ChatMessage[] = [];
    const sources: string[] = [];

    let systemText = this.plugin.settings.systemPrompt;
    const lastMsg = this.messages[this.messages.length - 1];
    const userQuery = lastMsg?.role === "user" ? lastMsg.content : "";

    // Project instructions only (_project.md) — project files are never auto-added
    const projFolder = this.currentProjectFolder();
    if (projFolder) {
      const proj = listProjects(this.app).find((p) => p.folder === projFolder);
      if (proj?.marker) {
        const instructions = await this.app.vault.cachedRead(proj.marker);
        if (instructions.trim()) {
          systemText += `\n\n${this.t.projectInstructionsPrompt(proj.name)}\n\n${instructions.slice(0, 4000)}`;
        }
      }
    }

    // Vault-wide context with relevance + date search
    if (this.plugin.settings.vaultSearchEnabled) {
      const files = this.app.vault.getMarkdownFiles();
      const scored: Array<{ path: string; content: string; score: number; ctime: number; mtime: number }> = [];

      const keywords = userQuery
        .toLowerCase()
        .replace(/[^\wа-яё\s]/gi, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2);

      // Try to detect a date mention in the query
      const queryDate = this.extractDateFromQuery(userQuery);

      for (const file of files) {
        const content = await this.app.vault.cachedRead(file);
        if (!content.trim()) continue;

        let score = 0;
        const haystack = (file.path + " " + content).toLowerCase();

        // Keyword scoring
        for (const kw of keywords) {
          if (file.path.toLowerCase().includes(kw)) score += 5;
          const matches = haystack.match(new RegExp(kw, "gi"));
          if (matches) score += Math.min(matches.length, 10);
        }

        // Date proximity scoring — boost files created/modified near the mentioned date
        if (queryDate) {
          const dayMs = 86400000;
          const ctimeDiff = Math.abs(file.stat.ctime - queryDate.getTime());
          const mtimeDiff = Math.abs(file.stat.mtime - queryDate.getTime());
          const closest = Math.min(ctimeDiff, mtimeDiff);
          if (closest < dayMs) score += 30;         // same day
          else if (closest < dayMs * 3) score += 15; // within 3 days
          else if (closest < dayMs * 7) score += 7;  // within a week
        }

        scored.push({ path: file.path, content, score, ctime: file.stat.ctime, mtime: file.stat.mtime });
      }

      scored.sort((a, b) => b.score - a.score);
      const maxResults = this.plugin.settings.vaultSearchResults;
      const topScored = scored.filter((f) => f.score > 0).slice(0, maxResults);
      const toInclude = topScored.length > 0 ? topScored : scored.slice(0, 20);

      const parts: string[] = [];
      for (const item of toInclude) {
        sources.push(item.path);
        const created = this.formatDate(item.ctime);
        const modified = this.formatDate(item.mtime);
        const dateMeta = this.t.vaultDateMeta(created, modified);
        parts.push(`### ${item.path}\n${dateMeta}\n${item.content.slice(0, 2000)}`);
      }

      new Notice(this.t.vaultLoaded(parts.length), 3000);
      systemText += `\n\n${this.t.vaultContextPrompt}\n\n${parts.join("\n\n---\n\n")}`;
    }

    // Explicitly attached files
    if (this.attachments.length > 0) {
      const parts: string[] = [];
      for (const f of this.attachments) {
        const content = await this.app.vault.cachedRead(f);
        sources.push(f.path);
        parts.push(`### ${f.path}\n${content}`);
      }
      systemText += `\n\n${this.t.attachedFilesPrompt}\n\n${parts.join("\n\n---\n\n")}`;
    }

    msgs.push({ role: "system", content: systemText });

    // Conversation history
    const maxHistory = this.plugin.settings.maxHistoryLength;
    const history = this.messages.slice(-(maxHistory + 1), -1).filter((m) => !m.error);
    // срез не должен начинаться посреди tool-последовательности (иначе 400 от API)
    while (history.length > 0 && history[0].role !== "user") history.shift();

    const resultIds = new Set<string>();
    for (const m of history) {
      if (m.role === "tool" && m.toolCallId) resultIds.add(m.toolCallId);
    }
    const keptCallIds = new Set<string>();
    for (const m of history) {
      if (m.role === "assistant" && m.toolCalls?.length && m.toolCalls.every((tc) => resultIds.has(tc.id))) {
        for (const tc of m.toolCalls) keptCallIds.add(tc.id);
      }
    }
    for (const m of history) {
      if (m.role === "tool") {
        if (m.toolCallId && keptCallIds.has(m.toolCallId)) {
          msgs.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
        }
      } else if (m.role === "assistant" && m.toolCalls?.length) {
        if (m.toolCalls.every((tc) => keptCallIds.has(tc.id))) {
          msgs.push({
            role: "assistant",
            content: m.content || "",
            tool_calls: m.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function" as const,
              function: { name: tc.name, arguments: JSON.stringify(tc.args) },
            })),
          });
        }
      } else {
        msgs.push({ role: m.role, content: m.content });
      }
    }

    if (userQuery) {
      msgs.push({ role: "user", content: userQuery });
    }

    return { messages: msgs, sources };
  }

  private renderMessage(msg: StoredMessage): HTMLElement {
    if (msg.role === "tool") return this.renderToolBlock(msg);

    const wrapper = this.messagesContainer.createDiv(
      `yagpt-msg-wrapper yagpt-msg-${msg.role}${msg.toolCalls?.length ? " yagpt-msg-toolcall" : ""}`
    );

    if (msg.role === "assistant") {
      const avatar = wrapper.createDiv("yagpt-avatar");
      avatar.createEl("span", { text: "Я", cls: "yagpt-avatar-letter" });
    }

    const bubble = wrapper.createDiv("yagpt-msg-bubble");

    const contentEl = bubble.createDiv("yagpt-msg-content");
    if (msg.content) {
      if (msg.role === "assistant") {
        void MarkdownRenderer.render(this.app, msg.content, contentEl, "", this);
      } else {
        contentEl.setText(msg.content);
      }
    }

    if (msg.role === "assistant" && msg.toolCalls?.length) {
      bubble.createDiv("yagpt-toolcalls-line").setText(this.t.toolCallsLine(msg.toolCalls.length));
    }

    // Actions (for assistant messages)
    if (msg.role === "assistant" && (msg.content || !msg.toolCalls?.length)) {
      const actions = bubble.createDiv("yagpt-msg-actions");

      const copyBtn = actions.createEl("button", { cls: "yagpt-action-btn", attr: { title: this.t.msgCopy } });
      setIcon(copyBtn, "copy");
      copyBtn.addEventListener("click", () => {
        void navigator.clipboard.writeText(msg.content).then(() => {
          new Notice(this.t.msgCopied);
          setIcon(copyBtn, "check");
          setTimeout(() => setIcon(copyBtn, "copy"), 2000);
        });
      });

      const insertBtn = actions.createEl("button", { cls: "yagpt-action-btn", attr: { title: this.t.msgInsert } });
      setIcon(insertBtn, "file-plus");
      insertBtn.addEventListener("click", () => { void this.insertIntoNote(msg.content); });

      const timeEl = actions.createEl("span", { cls: "yagpt-msg-time" });
      timeEl.setText(this.formatTime(msg.timestamp));

      // Sources from history
      if (msg.sources && msg.sources.length > 0) {
        this.renderSources(bubble, msg.sources);
      }
    }

    return wrapper;
  }

  private renderToolBlock(msg: StoredMessage): HTMLElement {
    const t = this.t;
    const wrapper = this.messagesContainer.createDiv("yagpt-msg-wrapper yagpt-msg-tool");
    const block = wrapper.createDiv(`yagpt-tool-block yagpt-tool-${msg.toolStatus ?? "ok"}`);
    const path = typeof msg.toolArgs?.path === "string" ? msg.toolArgs.path : "";
    const statusWord = msg.toolStatus === "denied" ? t.toolStatusDenied
      : msg.toolStatus === "error" ? t.toolStatusError : t.toolStatusOk;
    const header = block.createDiv("yagpt-tool-header");
    header.setText(`🔧 ${msg.toolName ?? "tool"}${path ? `(${path})` : ""} — ${statusWord}`);
    header.addEventListener("click", () => {
      block.toggleClass("is-open", !block.hasClass("is-open"));
    });
    const details = block.createDiv("yagpt-tool-details");
    if (msg.toolArgs) {
      details.createEl("pre", { text: t.toolArgsLabel + "\n" + JSON.stringify(msg.toolArgs, null, 1).slice(0, 500) });
    }
    details.createEl("pre", { text: t.toolResultLabel + "\n" + msg.content.slice(0, 1500) });
    return wrapper;
  }

  private renderReplaceButton(bubble: HTMLElement, newText: string, editor: Editor, originalSelection: string): void {
    const replaceBar = bubble.createDiv("yagpt-replace-bar");

    const previewEl = replaceBar.createDiv("yagpt-replace-preview");
    previewEl.createEl("span", { text: this.t.replaceWillReplace + " ", cls: "yagpt-replace-label" });
    previewEl.createEl("span", {
      text: `"${originalSelection.slice(0, 60)}${originalSelection.length > 60 ? "…" : ""}"`,
      cls: "yagpt-replace-original",
    });

    const btns = replaceBar.createDiv("yagpt-replace-btns");

    const replaceBtn = btns.createEl("button", { cls: "yagpt-replace-btn yagpt-replace-btn--confirm" });
    setIcon(replaceBtn, "check");
    replaceBtn.createEl("span", { text: this.t.replaceBtnConfirm });
    replaceBtn.addEventListener("click", () => {
      editor.replaceSelection(newText);
      new Notice(this.t.replaceSuccess);
      replaceBar.remove();
    });

    const dismissBtn = btns.createEl("button", { cls: "yagpt-replace-btn yagpt-replace-btn--dismiss" });
    setIcon(dismissBtn, "x");
    dismissBtn.createEl("span", { text: this.t.replaceBtnDismiss });
    dismissBtn.addEventListener("click", () => {
      replaceBar.remove();
    });
  }

  private renderSources(msgEl: HTMLElement, sources: string[]): void {
    const sourcesEl = msgEl.createDiv("yagpt-sources");
    const label = sourcesEl.createEl("span", {
      text: `Источники: ${sources.length}`,
      cls: "yagpt-sources-label",
    });
    label.addEventListener("click", () => {
      sourcesEl.toggleClass("is-open", !sourcesEl.hasClass("is-open"));
    });
    const list = sourcesEl.createDiv("yagpt-sources-list");
    for (const path of sources) {
      const name = path.split("/").pop()?.replace(/\.md$/, "") || path;
      const link = list.createEl("button", { cls: "yagpt-source-link" });
      link.createEl("span", { text: "📄", cls: "yagpt-source-icon" });
      link.createEl("span", { text: name, cls: "yagpt-source-name" });
      link.setAttribute("title", path);
      link.addEventListener("click", () => {
        void this.app.workspace.openLinkText(path, "", false);
      });
    }
  }

  private async insertIntoNote(text: string): Promise<void> {
    const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (activeView) {
      const editor = activeView.editor;
      const cursor = editor.getCursor();
      editor.replaceRange("\n" + text + "\n", cursor);
      new Notice(this.t.msgInserted);
    } else {
      await navigator.clipboard.writeText(text);
      new Notice(this.t.msgCopiedFallback);
    }
  }

  private setLoading(loading: boolean): void {
    this.isLoading = loading;
    if (loading) { this.sendBtn.hide(); this.stopBtn.show(); }
    else { this.sendBtn.show(); this.stopBtn.hide(); }
    this.inputEl.disabled = loading;

    if (loading) {
      // Add typing indicator
      const typingEl = this.messagesContainer.createDiv("yagpt-typing yagpt-msg-wrapper yagpt-msg-assistant");
      const avatar = typingEl.createDiv("yagpt-avatar");
      avatar.createEl("span", { text: "Я", cls: "yagpt-avatar-letter" });
      const bubble = typingEl.createDiv("yagpt-msg-bubble");
      const dots = bubble.createDiv("yagpt-typing-dots");
      dots.createDiv("yagpt-dot");
      dots.createDiv("yagpt-dot");
      dots.createDiv("yagpt-dot");
      this.scrollToBottom();
    } else {
      this.messagesContainer.find(".yagpt-typing")?.remove();
    }
  }

  private stopGeneration(): void {
    this.abortController?.abort();
  }

  private clearChat(): void {
    this.messages = [];
    this.messagesContainer.empty();
    this.renderWelcome();
    this.saveHistory();
  }

  // Post-process rendered AI content: make note .md refs clickable
  private linkifyNoteRefs(el: HTMLElement): void {
    const allFiles = this.app.vault.getMarkdownFiles();
    const pathMap = new Map<string, string>();
    for (const f of allFiles) {
      pathMap.set(f.name.toLowerCase(), f.path);
      pathMap.set(f.basename.toLowerCase(), f.path);
      pathMap.set(f.path.toLowerCase(), f.path);
    }

    // Walk all text nodes
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodesToProcess: Text[] = [];
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (node.textContent && /[\wа-яёА-ЯЁ][\w\sа-яёА-ЯЁ-]*\.md/i.test(node.textContent)) {
        nodesToProcess.push(node as Text);
      }
    }

    for (const textNode of nodesToProcess) {
      const text = textNode.textContent || "";
      // Match: optional «» or "" quotes, word chars + spaces + .md
      const regex = /([«"]?)([\wа-яёА-ЯЁ][\w\sа-яёА-ЯЁ/-]*\.md)([»"]?)/gi;
      const parts: (string | HTMLElement)[] = [];
      let lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = regex.exec(text)) !== null) {
        if (match.index > lastIndex) {
          parts.push(text.slice(lastIndex, match.index));
        }

        const openQuote = match[1];
        const filename = match[2].trim();
        const closeQuote = match[3];

        // Check if this file exists in vault
        const foundPath = pathMap.get(filename.toLowerCase()) ||
          pathMap.get(filename.replace(/\.md$/i, "").toLowerCase());

        if (foundPath) {
          if (openQuote) parts.push(openQuote);
          const link = document.createElement("button");
          link.className = "yagpt-note-ref";
          link.textContent = filename;
          link.title = foundPath;
          link.addEventListener("click", () => {
            void this.app.workspace.openLinkText(foundPath, "", false);
          });
          parts.push(link);
          if (closeQuote) parts.push(closeQuote);
        } else {
          parts.push(match[0]);
        }

        lastIndex = match.index + match[0].length;
      }

      if (parts.length === 0) continue;
      if (lastIndex < text.length) parts.push(text.slice(lastIndex));

      const frag = document.createDocumentFragment();
      for (const part of parts) {
        if (typeof part === "string") frag.appendChild(document.createTextNode(part));
        else frag.appendChild(part);
      }
      textNode.parentNode?.replaceChild(frag, textNode);
    }
  }

  private formatDate(ts: number): string {
    return new Date(ts).toLocaleDateString("ru-RU", {
      day: "numeric", month: "long", year: "numeric",
    });
  }

  private extractDateFromQuery(query: string): Date | null {
    const now = new Date();
    const q = query.toLowerCase();

    // "вчера"
    if (q.includes("вчера")) {
      const d = new Date(now); d.setDate(d.getDate() - 1); return d;
    }
    // "сегодня"
    if (q.includes("сегодня")) return now;
    // "позавчера"
    if (q.includes("позавчера")) {
      const d = new Date(now); d.setDate(d.getDate() - 2); return d;
    }
    // "на прошлой неделе"
    if (q.includes("прошлой неделе") || q.includes("на прошлой неделе")) {
      const d = new Date(now); d.setDate(d.getDate() - 7); return d;
    }

    const RU_MONTHS: Record<string, number> = {
      "январ": 0, "феврал": 1, "март": 2, "апрел": 3, "ма": 4, "июн": 5,
      "июл": 6, "август": 7, "сентябр": 8, "октябр": 9, "ноябр": 10, "декабр": 11,
    };

    // "12 апреля", "12 апреля 2024"
    const datePattern = /(\d{1,2})\s+(январ\w*|феврал\w*|март\w*|апрел\w*|ма[яе]\w*|июн\w*|июл\w*|август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*)(?:\s+(\d{4}))?/i;
    const m = q.match(datePattern);
    if (m) {
      const day = parseInt(m[1]);
      const monthKey = Object.keys(RU_MONTHS).find((k) => m[2].toLowerCase().startsWith(k));
      const month = monthKey !== undefined ? RU_MONTHS[monthKey] : -1;
      const year = m[3] ? parseInt(m[3]) : now.getFullYear();
      if (month >= 0 && day >= 1 && day <= 31) {
        return new Date(year, month, day);
      }
    }

    // "в апреле", "в марте 2024" — return first day of month
    const monthOnly = /в\s+(январ\w*|феврал\w*|март\w*|апрел\w*|ма[яе]\w*|июн\w*|июл\w*|август\w*|сентябр\w*|октябр\w*|ноябр\w*|декабр\w*)(?:\s+(\d{4}))?/i;
    const m2 = q.match(monthOnly);
    if (m2) {
      const monthKey = Object.keys(RU_MONTHS).find((k) => m2[1].toLowerCase().startsWith(k));
      const month = monthKey !== undefined ? RU_MONTHS[monthKey] : -1;
      const year = m2[2] ? parseInt(m2[2]) : now.getFullYear();
      if (month >= 0) return new Date(year, month, 15); // mid-month
    }

    return null;
  }

  private showStatus(text: string): void {
    if (!text) {
      this.statusBar.hide();
      return;
    }
    this.statusBar.setText(text);
    this.statusBar.show();
  }

  private scrollToBottom(): void {
    requestAnimationFrame(() => {
      this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    });
  }

  private formatTime(ts: number): string {
    return new Date(ts).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  private saveHistory(): void {
    if (!this.chatFile) return;
    const meta = chatMeta(this.app, this.chatFile);
    meta.updated = Date.now();
    meta.provider = this.plugin.settings.provider;
    // авто-заголовок из первого вопроса
    if (meta.title === this.t.newChatTitle || meta.title === this.t.migratedChat) {
      const firstUser = this.messages.find((m) => m.role === "user");
      if (firstUser) meta.title = firstUser.content.replace(/\s+/g, " ").trim().slice(0, 50) || meta.title;
    }
    void writeChat(this.app, this.chatFile, meta, this.messages.slice(-200)).then(() => {
      this.updateChatHeader();
      this.plugin.refreshChatList();
    });
  }

  // Called from plugin when settings change
  refreshSettings(): void {
    this.updateModelBadge();
    this.updateChatHeader();
  }

  // Set inline edit context from editor selection
  setInlineEditContext(editor: Editor, selection: string): void {
    this.inlineEditor = editor;
    this.inlineSelection = selection;
  }

  // Programmatically send the current input
  triggerSend(): void {
    void this.handleSend();
  }
}

// @-mention autocomplete for vault files in the chat textarea
class AttachSuggest extends AbstractInputSuggest<TFile> {
  private inputEl: HTMLTextAreaElement;
  private view: ChatView;
  private vault: App["vault"];

  constructor(app: App, inputEl: HTMLTextAreaElement, view: ChatView) {
    super(app, inputEl as unknown as HTMLInputElement);
    this.inputEl = inputEl;
    this.view = view;
    this.vault = app.vault;
    this.limit = 20;
  }

  protected getSuggestions(query: string): TFile[] {
    const m = query.match(/@([^\s@]*)$/);
    if (!m) return [];
    const q = m[1].toLowerCase();
    const files = this.vault.getMarkdownFiles();
    if (!q) return files.slice(0, this.limit);
    return files
      .filter((f) => f.basename.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
      .slice(0, this.limit);
  }

  renderSuggestion(f: TFile, el: HTMLElement): void {
    el.createEl("div", { text: f.basename });
    el.createEl("small", { text: f.path, cls: "yagpt-suggest-path" });
  }

  selectSuggestion(f: TFile): void {
    const pos = this.inputEl.selectionStart ?? this.inputEl.value.length;
    const before = this.inputEl.value.slice(0, pos).replace(/@[^\s@]*$/, "");
    const after = this.inputEl.value.slice(pos);
    this.inputEl.value = before + after;
    this.inputEl.selectionStart = this.inputEl.selectionEnd = before.length;
    this.inputEl.dispatchEvent(new Event("input"));
    this.view.addAttachment(f);
    this.close();
  }
}

// Paperclip button: fuzzy file picker, reopens for multi-attach
class AttachFileModal extends FuzzySuggestModal<TFile> {
  private view: ChatView;

  constructor(app: App, view: ChatView) {
    super(app);
    this.view = view;
    this.setPlaceholder(view.t.attachPlaceholder);
  }

  getItems(): TFile[] {
    return this.app.vault.getMarkdownFiles();
  }

  getItemText(f: TFile): string {
    return f.path;
  }

  onChooseItem(f: TFile): void {
    this.view.addAttachment(f);
    setTimeout(() => new AttachFileModal(this.app, this.view).open(), 0);
  }
}
