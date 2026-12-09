import { App, ItemView, WorkspaceLeaf, Menu, Modal, Notice, Setting, TFile, TFolder, setIcon } from "obsidian";
import type YaGptPlugin from "../main";
import { getT } from "../i18n";
import {
  listProjects, listChats, chatsDirFor, chatMeta, createProjectMarker,
  createChat, readChat, writeChat, ProjectInfo,
} from "../projects/ChatStore";

export const CHAT_LIST_VIEW_TYPE = "ya-gpt-chats";

export class ChatListView extends ItemView {
  plugin: YaGptPlugin;
  private body: HTMLElement;
  private expanded = new Set<string>();

  constructor(leaf: WorkspaceLeaf, plugin: YaGptPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string { return CHAT_LIST_VIEW_TYPE; }
  getDisplayText(): string { return getT().chatListTitle; }
  getIcon(): string { return "folders"; }

  onOpen(): Promise<void> {
    this.buildUI();
    this.render();
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.render()));
    this.registerEvent(this.app.vault.on("create", () => this.render()));
    this.registerEvent(this.app.vault.on("delete", () => this.render()));
    this.registerEvent(this.app.vault.on("rename", () => this.render()));
    return Promise.resolve();
  }

  private buildUI(): void {
    const root = this.containerEl.children[1] as HTMLElement;
    root.empty();
    root.addClass("yagpt-chatlist-root");
    const header = root.createDiv("yagpt-chatlist-header");
    header.createEl("span", { text: getT().chatListTitle, cls: "yagpt-chatlist-title" });
    const addBtn = header.createEl("button", { cls: "yagpt-icon-btn", attr: { title: getT().newProject } });
    setIcon(addBtn, "folder-plus");
    addBtn.onclick = () => new ProjectModal(this.app, this.plugin, () => this.render()).open();
    this.body = root.createDiv("yagpt-chatlist-body");
  }

  render(): void {
    if (!this.body) return;
    const t = getT();
    this.body.empty();
    const projects = listProjects(this.app);
    const groups: Array<{ label: string; folder: string }> = [
      ...projects.map((p) => ({ label: p.name, folder: p.folder })),
      { label: t.noProject, folder: "" },
    ];
    for (const g of groups) {
      this.renderGroup(g.label, g.folder);
    }
  }

  private renderGroup(label: string, folder: string): void {
    const t = getT();
    const dir = chatsDirFor(folder);
    const chats = listChats(this.app, dir);
    const wrap = this.body.createDiv("yagpt-chatlist-group");
    const head = wrap.createDiv("yagpt-chatlist-group-head");
    const open = this.expanded.has(folder);
    const caret = head.createEl("span", { cls: "yagpt-chatlist-caret" });
    setIcon(caret, open ? "chevron-down" : "chevron-right");
    head.createEl("span", { text: label, cls: "yagpt-chatlist-group-name" });
    head.createEl("span", { text: String(chats.length), cls: "yagpt-chatlist-count" });
    const newChat = head.createEl("button", { cls: "yagpt-icon-btn", attr: { title: t.newChat } });
    setIcon(newChat, "plus");
    newChat.onclick = (e) => { e.stopPropagation(); void this.newChat(folder); };
    head.onclick = () => {
      if (this.expanded.has(folder)) this.expanded.delete(folder); else this.expanded.add(folder);
      this.render();
    };
    if (!open) return;
    const list = wrap.createDiv("yagpt-chatlist-items");
    if (chats.length === 0) list.createEl("div", { text: t.emptyChats, cls: "yagpt-chatlist-empty" });
    for (const f of chats) {
      const meta = chatMeta(this.app, f);
      const row = list.createDiv("yagpt-chatlist-item");
      if (this.plugin.activeChatPath === f.path) row.addClass("is-active");
      row.createEl("span", { text: meta.title, cls: "yagpt-chatlist-item-title" });
      row.onclick = () => void this.plugin.openChat(f);
      row.oncontextmenu = (e) => {
        e.preventDefault();
        const menu = new Menu();
        menu.addItem((i) => i.setTitle(t.rename).setIcon("pencil").onClick(() => this.renameChat(f)));
        menu.addItem((i) => i.setTitle(t.delete).setIcon("trash").onClick(() => this.deleteChat(f)));
        menu.showAtMouseEvent(e);
      };
    }
  }

  private async newChat(folder: string): Promise<void> {
    try {
      const t = getT();
      const s = this.plugin.settings;
      const now = Date.now();
      const f = await createChat(this.app, chatsDirFor(folder), {
        title: t.newChatTitle, project: folder, provider: s.provider, model: "", created: now, updated: now,
      });
      this.expanded.add(folder);
      await this.plugin.openChat(f);
      this.render();
    } catch (e) {
      console.error("ya-gpt list newChat", e);
      new Notice(`❌ ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private renameChat(f: TFile): void {
    const t = getT();
    new TextModal(this.app, t.rename, chatMeta(this.app, f).title, async (val) => {
      if (!val) return;
      const doc = await readChat(this.app, f);
      doc.meta.title = val; doc.meta.updated = Date.now();
      await writeChat(this.app, f, doc.meta, doc.messages);
      const safe = val.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 60);
      if (safe && safe !== f.basename) {
        await this.app.fileManager.renameFile(f, `${f.parent?.path ?? ""}/${safe}.md`).catch(() => {});
      }
      this.render();
    }).open();
  }

  private async deleteChat(f: TFile): Promise<void> {
    await this.app.vault.delete(f);
    if (this.plugin.activeChatPath === f.path) this.plugin.activeChatPath = null;
    this.render();
  }
}

class ProjectModal extends Modal {
  plugin: YaGptPlugin;
  onDone: () => void;
  constructor(app: App, plugin: YaGptPlugin, onDone: () => void) {
    super(app); this.plugin = plugin; this.onDone = onDone;
  }
  onOpen(): void {
    const t = getT();
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: t.newProject });
    let name = "";
    let folder = "";
    new Setting(contentEl).setName(t.projectName).addText((tx) => tx.onChange((v) => { name = v; }));
    const folders = this.allFolders();
    new Setting(contentEl).setName(t.projectFolder).setDesc(t.projectFolderDesc)
      .addDropdown((d) => {
        d.addOption("", t.createNewFolder);
        for (const f of folders) d.addOption(f, f);
        d.onChange((v) => { folder = v; });
      });
    new Setting(contentEl).addButton((b) => b.setButtonText(t.create).setCta().onClick(async () => {
      if (!name.trim()) { new Notice(t.projectName); return; }
      let target: TFolder;
      if (folder) {
        target = this.app.vault.getAbstractFileByPath(folder) as TFolder;
      } else {
        const path = name.trim().replace(/[\\/:*?"<>|]/g, "");
        await this.app.vault.createFolder(path).catch(() => {});
        target = this.app.vault.getAbstractFileByPath(path) as TFolder;
      }
      if (!(target instanceof TFolder)) { new Notice(t.projectFolder); return; }
      await createProjectMarker(this.app, target, name.trim());
      this.close(); this.onDone();
    }));
  }
  private allFolders(): string[] {
    const out: string[] = [];
    const walk = (f: TFolder) => {
      for (const c of f.children) if (c instanceof TFolder) { out.push(c.path); walk(c); }
    };
    walk(this.app.vault.getRoot());
    return out.sort();
  }
  onClose(): void { this.contentEl.empty(); }
}

class TextModal extends Modal {
  private title: string; private initial: string; private cb: (v: string) => void;
  constructor(app: App, title: string, initial: string, cb: (v: string) => void) {
    super(app); this.title = title; this.initial = initial; this.cb = cb;
  }
  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: this.title });
    let val = this.initial;
    new Setting(contentEl).addText((tx) => { tx.setValue(this.initial).onChange((v) => { val = v; }); });
    new Setting(contentEl).addButton((b) => b.setButtonText(getT().save).setCta().onClick(() => { this.close(); this.cb(val); }));
  }
  onClose(): void { this.contentEl.empty(); }
}
