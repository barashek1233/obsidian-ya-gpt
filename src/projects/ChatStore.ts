import { App, TFile, TFolder, normalizePath } from "obsidian";

export const PROJECT_MARKER = "_project.md";
export const PROJECT_TYPE = "ai-project";
export const CHAT_TYPE = "ai-chat";
export const CHATS_SUBDIR = ".ai-chats";

export interface ProjectInfo {
  name: string;
  folder: string; // "" = vault root (без проекта)
  marker: TFile | null;
}

export interface ChatMeta {
  title: string;
  project: string;
  provider: string;
  model: string;
  created: number;
  updated: number;
}

export interface StoredMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  error?: boolean;
  sources?: string[];
}

export interface ChatDoc {
  meta: ChatMeta;
  messages: StoredMessage[];
}

//_projects enumerates via the live metadata cache — no separate DB to keep in sync.
export function listProjects(app: App): ProjectInfo[] {
  const out: ProjectInfo[] = [];
  for (const f of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (fm && fm.type === PROJECT_TYPE) {
      const folder = f.parent ? f.parent.path : "";
      out.push({ name: String(fm.name || folder || "Project"), folder, marker: f });
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export function chatsDirFor(folder: string): string {
  return normalizePath(folder ? `${folder}/${CHATS_SUBDIR}` : CHATS_SUBDIR);
}

export async function ensureDir(app: App, dir: string): Promise<void> {
  const path = normalizePath(dir);
  if (!app.vault.getAbstractFileByPath(path)) {
    await app.vault.createFolder(path).catch(() => {});
  }
}

export async function createProjectMarker(app: App, folder: TFolder, name: string): Promise<TFile> {
  const dir = folder.path === "/" ? "" : folder.path;
  const path = normalizePath(dir ? `${dir}/${PROJECT_MARKER}` : PROJECT_MARKER);
  const existing = app.vault.getAbstractFileByPath(path);
  const body = `---\ntype: ${PROJECT_TYPE}\nname: ${JSON.stringify(name)}\ncreated: ${Date.now()}\n---\n\n# ${name}\n`;
  if (existing instanceof TFile) {
    await app.vault.modify(existing, body);
    return existing;
  }
  return app.vault.create(path, body);
}

export function listChats(app: App, dir: string): TFile[] {
  const folder = app.vault.getAbstractFileByPath(normalizePath(dir));
  if (!(folder instanceof TFolder)) return [];
  const files: TFile[] = [];
  for (const child of folder.children) {
    if (child instanceof TFile && child.extension === "md") {
      const fm = app.metadataCache.getFileCache(child)?.frontmatter;
      if (fm && fm.type === CHAT_TYPE) files.push(child);
    }
  }
  files.sort((a, b) => (chatMeta(app, b).updated - chatMeta(app, a).updated));
  return files;
}

export function chatMeta(app: App, f: TFile): ChatMeta {
  const fm = app.metadataCache.getFileCache(f)?.frontmatter || {};
  return {
    title: String(fm.title || f.basename),
    project: String(fm.project || ""),
    provider: String(fm.provider || ""),
    model: String(fm.model || ""),
    created: Number(fm.created || 0),
    updated: Number(fm.updated || 0),
  };
}

export async function readChat(app: App, f: TFile): Promise<ChatDoc> {
  const raw = await app.vault.read(f);
  const meta = chatMeta(app, f);
  const m = raw.match(/```json\s*\n([\s\S]*?)\n```/);
  let messages: StoredMessage[] = [];
  if (m) {
    try { messages = JSON.parse(m[1]); } catch { messages = []; }
  }
  return { meta, messages };
}

export async function writeChat(app: App, f: TFile, meta: ChatMeta, messages: StoredMessage[]): Promise<void> {
  const fm = [
    "---",
    `type: ${CHAT_TYPE}`,
    `title: ${JSON.stringify(meta.title)}`,
    `project: ${JSON.stringify(meta.project)}`,
    `provider: ${JSON.stringify(meta.provider)}`,
    `model: ${JSON.stringify(meta.model)}`,
    `created: ${meta.created}`,
    `updated: ${meta.updated}`,
    "---",
    "",
    "```json",
    JSON.stringify(messages, null, 1),
    "```",
    "",
  ].join("\n");
  await app.vault.modify(f, fm);
}

export async function createChat(app: App, dir: string, meta: ChatMeta): Promise<TFile> {
  await ensureDir(app, dir);
  const safe = meta.title.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 60) || "chat";
  let path = normalizePath(`${dir}/${safe}.md`);
  let i = 1;
  while (app.vault.getAbstractFileByPath(path)) {
    path = normalizePath(`${dir}/${safe}-${i++}.md`);
  }
  const f = await app.vault.create(path, "");
  await writeChat(app, f, meta, []);
  return f;
}

// Markdown files of a project (excluding chats + marker) used as AI context.
export function projectContextFiles(app: App, folder: string): TFile[] {
  if (!folder) return [];
  const root = app.vault.getAbstractFileByPath(normalizePath(folder));
  if (!(root instanceof TFolder)) return [];
  const out: TFile[] = [];
  const walk = (fold: TFolder) => {
    for (const child of fold.children) {
      if (child instanceof TFolder) {
        if (child.name === CHATS_SUBDIR) continue;
        walk(child);
      } else if (child instanceof TFile && child.extension === "md" && child.name !== PROJECT_MARKER) {
        out.push(child);
      }
    }
  };
  walk(root);
  return out;
}
