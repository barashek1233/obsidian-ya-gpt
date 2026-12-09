import { Plugin, addIcon, Editor, MarkdownView, Menu, TFolder, TFile, Notice } from "obsidian";
import { YaGptSettings, DEFAULT_SETTINGS, YaGptSettingTab } from "./settings";
import { GIGACHAT_MODEL_MIGRATION } from "./api/types";
import { ChatView, CHAT_VIEW_TYPE } from "./views/ChatView";
import { ChatListView, CHAT_LIST_VIEW_TYPE } from "./views/ChatListView";
import { createProjectMarker, PROJECT_MARKER } from "./projects/ChatStore";
import { getT } from "./i18n";

const YA_GPT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <circle cx="50" cy="50" r="45" fill="currentColor" opacity="0.15"/>
  <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" stroke-width="6"/>
  <path d="M25 38h50M25 50h35M25 62h42" stroke="currentColor" stroke-width="7" stroke-linecap="round"/>
</svg>`;

export default class YaGptPlugin extends Plugin {
  settings: YaGptSettings;
  activeChatPath: string | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();

    addIcon("ya-gpt", YA_GPT_ICON);
    this.registerView(CHAT_VIEW_TYPE, (leaf) => new ChatView(leaf, this));
    this.registerView(CHAT_LIST_VIEW_TYPE, (leaf) => new ChatListView(leaf, this));

    this.addRibbonIcon("bot", "Smart vault chat", async () => {
      await this.activateChatView();
    });

    // Right-click a folder in the file explorer -> create AI project marker
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file) => {
        if (!(file instanceof TFolder)) return;
        const t = getT();
        menu.addSeparator();
        menu.addItem((item) => item.setTitle(t.createProjectHere).setIcon("folder-plus")
          .onClick(async () => {
            const name = file.name;
            await createProjectMarker(this.app, file, name);
            new Notice(t.projectCreated(name));
            this.refreshChatList();
            await this.activateChatList();
          }));
      })
    );

    // Editor context menu (right-click on selection)
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu: Menu, editor: Editor, view: MarkdownView) => {
        const selection = editor.getSelection();
        if (!selection) return;
        const t = getT();
        menu.addSeparator();
        menu.addItem((item) => item.setTitle(t.ctxTranslate).setIcon("languages")
          .onClick(() => this.handleInlineAction(editor, selection, "translate")));
        menu.addItem((item) => item.setTitle(t.ctxShorten).setIcon("scissors")
          .onClick(() => this.handleInlineAction(editor, selection, "shorten")));
        menu.addItem((item) => item.setTitle(t.ctxImprove).setIcon("wand-2")
          .onClick(() => this.handleInlineAction(editor, selection, "improve")));
        menu.addItem((item) => item.setTitle(t.ctxExplain).setIcon("help-circle")
          .onClick(() => this.handleInlineAction(editor, selection, "explain")));
        menu.addItem((item) => item.setTitle(t.ctxAsk).setIcon("message-circle")
          .onClick(() => this.handleInlineAction(editor, selection, "ask")));
      })
    );

    // Commands
    this.addCommand({
      id: "open-chat",
      name: "Open chat",
      callback: async () => { await this.activateChatView(); },
    });

    this.addCommand({
      id: "open-projects",
      name: "Open AI projects panel",
      callback: async () => { await this.activateChatList(); },
    });

    this.addCommand({
      id: "summarize-note",
      name: "Summarize current note",
      editorCallback: async (editor) => {
        const text = editor.getSelection() || editor.getValue();
        await this.sendToChat(`Сделай краткое резюме следующего текста:\n\n${text.slice(0, 3000)}`);
      },
    });

    this.addCommand({
      id: "improve-writing",
      name: "Improve selected text",
      editorCallback: async (editor) => {
        const sel = editor.getSelection();
        if (!sel) return;
        await this.handleInlineAction(editor, sel, "improve");
      },
    });

    this.addCommand({
      id: "translate-selection",
      name: "Translate selection",
      editorCallback: async (editor) => {
        const sel = editor.getSelection();
        if (!sel) return;
        await this.handleInlineAction(editor, sel, "translate");
      },
    });

    this.addSettingTab(new YaGptSettingTab(this.app, this));
  }

  onunload(): void {
    // intentionally left empty
  }

  private async handleInlineAction(
    editor: Editor,
    selection: string,
    action: "translate" | "shorten" | "improve" | "explain" | "ask"
  ): Promise<void> {
    const t = getT();
    const prompts: Record<string, string> = {
      translate: t.promptTranslate(selection),
      shorten:   t.promptShorten(selection),
      improve:   t.promptImprove(selection),
      explain:   t.promptExplain(selection),
      ask: ``,
    };

    await this.activateChatView();

    // Small delay to let the view open
    await new Promise((r) => setTimeout(r, 300));

    const view = this.getChatView();
    if (!view) return;

    if (action === "ask") {
      view.inputEl.value = t.promptAsk(selection);
      view.inputEl.dispatchEvent(new Event("input"));
      view.inputEl.focus();
      // Position cursor at end
      view.inputEl.setSelectionRange(view.inputEl.value.length, view.inputEl.value.length);
      return;
    }

    // For other actions — send immediately and pass editor reference for replacement
    view.setInlineEditContext(editor, selection);
    view.inputEl.value = prompts[action];
    view.inputEl.dispatchEvent(new Event("input"));
    // Auto-send
    view.triggerSend();
  }

  async sendToChat(text: string): Promise<void> {
    await this.activateChatView();
    await new Promise((r) => setTimeout(r, 300));
    const view = this.getChatView();
    if (!view) return;
    view.inputEl.value = text;
    view.inputEl.dispatchEvent(new Event("input"));
    view.inputEl.focus();
  }

  getChatView(): ChatView | null {
    const leaves = this.app.workspace.getLeavesOfType(CHAT_VIEW_TYPE);
    if (leaves.length > 0 && leaves[0].view instanceof ChatView) {
      return leaves[0].view;
    }
    return null;
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    // копия массива, чтобы не мутировать DEFAULT_SETTINGS
    this.settings.provodEntries = [...(this.settings.provodEntries ?? [])];
    // старые модели GigaChat удалены из API — заменяем сохраненное значение на актуальное
    const migrated = GIGACHAT_MODEL_MIGRATION[this.settings.gigachatModel];
    if (migrated) this.settings.gigachatModel = migrated;
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.getChatView()?.refreshSettings();
  }

  async activateChatView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(CHAT_VIEW_TYPE);
    if (existing.length > 0) {
      void this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (leaf) {
      await leaf.setViewState({ type: CHAT_VIEW_TYPE, active: true });
      void this.app.workspace.revealLeaf(leaf);
    }
  }

  async activateChatList(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(CHAT_LIST_VIEW_TYPE);
    if (existing.length > 0) {
      void this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getLeftLeaf(false);
    if (leaf) {
      await leaf.setViewState({ type: CHAT_LIST_VIEW_TYPE, active: true });
      void this.app.workspace.revealLeaf(leaf);
    }
  }

  refreshChatList(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(CHAT_LIST_VIEW_TYPE)) {
      if (leaf.view instanceof ChatListView) leaf.view.render();
    }
  }

  async openChat(f: TFile): Promise<void> {
    this.activeChatPath = f.path;
    await this.activateChatView();
    const view = this.getChatView();
    if (view) await view.openChat(f);
    this.refreshChatList();
  }
}
