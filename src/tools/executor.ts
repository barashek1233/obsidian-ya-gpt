import { App, TFile, TFolder } from "obsidian";
import { ToolCall } from "../api/types";
import { YaGptSettings } from "../settings";
import { ToolSandbox, resolveSandboxPath, canAccessExisting, isWriteProtected } from "./sandbox";
import { toolKind } from "./definitions";
import { ToolConfirmRequest } from "./ToolConfirmModal";
import { VaultSearch } from "../vault/VaultSearch";
import { CHATS_SUBDIR } from "../projects/ChatStore";
import { getT } from "../i18n";

export interface ToolExecResult {
  status: "ok" | "denied" | "error";
  content: string;
}

export type ConfirmFn = (req: ToolConfirmRequest) => Promise<boolean>;

export interface ToolContext {
  app: App;
  sandbox: ToolSandbox;
  settings: YaGptSettings;
  confirm: ConfirmFn;
  signal: AbortSignal;
}

const READ_LIMIT = 8000;
const LIST_CAP = 500;
const BINARY_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "pdf", "mp3", "mp4", "wav", "zip", "docx", "xlsx", "pptx"]);

function ok(content: string): ToolExecResult { return { status: "ok", content }; }
function err(content: string): ToolExecResult { return { status: "error", content }; }

function getStr(args: Record<string, unknown>, key: string): string | null {
  const v = args[key];
  return typeof v === "string" && v.length > 0 ? v : null;
}

async function ensureParents(app: App, filePath: string): Promise<void> {
  const segments = filePath.split("/").slice(0, -1);
  let cur = "";
  for (const s of segments) {
    cur = cur ? `${cur}/${s}` : s;
    if (!app.vault.getAbstractFileByPath(cur)) {
      await app.vault.createFolder(cur).catch(() => {});
    }
  }
}

async function ensureFolderPath(app: App, folderPath: string): Promise<void> {
  let cur = "";
  for (const s of folderPath.split("/")) {
    if (!s) continue;
    cur = cur ? `${cur}/${s}` : s;
    if (!app.vault.getAbstractFileByPath(cur)) {
      await app.vault.createFolder(cur).catch(() => {});
    }
  }
}

function needConfirm(ctx: ToolContext, name: string, force: boolean): boolean {
  if (force) return true;
  const kind = toolKind(name);
  if (kind === "write") return ctx.settings.confirmWrites;
  if (kind === "read") return ctx.settings.confirmReads;
  return true;
}

// null = подтверждено; иначе — готовый результат (denied / cancelled)
async function confirmStep(ctx: ToolContext, name: string, path: string, preview?: string, danger?: boolean): Promise<ToolExecResult | null> {
  const t = getT();
  if (ctx.signal.aborted) return err(t.toolCancelledResult);
  const approved = await ctx.confirm({ toolName: name, path, preview, danger });
  if (!approved) return { status: "denied", content: t.toolDeniedResult };
  if (ctx.signal.aborted) return err(t.toolCancelledResult);
  return null;
}

function attachDenied(sandbox: ToolSandbox): ToolExecResult {
  return err(`Доступны только прикреплённые файлы: ${[...sandbox.allowedPaths].join(", ") || "(нет)"}`);
}

export async function executeTool(call: ToolCall, ctx: ToolContext): Promise<ToolExecResult> {
  try {
    return await dispatch(call, ctx);
  } catch (e) {
    return err(e instanceof Error ? e.message : String(e));
  }
}

async function dispatch(call: ToolCall, ctx: ToolContext): Promise<ToolExecResult> {
  const t = getT();
  if (ctx.signal.aborted) return err(t.toolCancelledResult);

  let args: Record<string, unknown>;
  try {
    args = JSON.parse(call.arguments);
  } catch (e) {
    return err(`Некорректные аргументы (JSON): ${e instanceof Error ? e.message : String(e)}`);
  }
  if (typeof args !== "object" || args === null) return err("Некорректные аргументы (JSON): ожидался объект.");

  const app = ctx.app;
  const sb = ctx.sandbox;

  switch (call.name) {
    case "read_file": {
      const raw = getStr(args, "path");
      if (!raw) return err("Не передан путь (path).");
      const r = resolveSandboxPath(sb, raw);
      if (!r.ok) return err(r.reason);
      if (!canAccessExisting(sb, r.path)) return attachDenied(sb);
      const f = app.vault.getAbstractFileByPath(r.path);
      if (!(f instanceof TFile)) return err(`Файл не найден: ${r.path}`);
      if (BINARY_EXT.has(f.extension.toLowerCase())) return err(`Бинарный файл не поддерживается: ${r.path}`);
      if (needConfirm(ctx, call.name, false)) {
        const d = await confirmStep(ctx, call.name, r.path);
        if (d) return d;
      }
      const full = await app.vault.cachedRead(f);
      const content = full.length > READ_LIMIT
        ? full.slice(0, READ_LIMIT) + `\n…[обрезано: показано ${READ_LIMIT} из ${full.length} символов. Для точечных изменений используй edit_file.]`
        : full;
      return ok(content);
    }

    case "write_file": {
      const raw = getStr(args, "path");
      if (!raw) return err("Не передан путь (path).");
      if (typeof args.content !== "string") return err("Не передан content (строка).");
      const content = args.content;
      const r = resolveSandboxPath(sb, raw);
      if (!r.ok) return err(r.reason);
      if (isWriteProtected(r.path)) return err("_project.md доступен только для чтения.");
      const existing = app.vault.getAbstractFileByPath(r.path);
      if (existing && !(existing instanceof TFile)) return err(`Это папка, не файл: ${r.path}`);
      if (existing instanceof TFile && !canAccessExisting(sb, r.path)) return attachDenied(sb);
      const force = sb.kind === "attachments" && !existing;
      if (needConfirm(ctx, call.name, force)) {
        const d = await confirmStep(ctx, call.name, r.path, content.slice(0, 1500));
        if (d) return d;
      }
      if (existing instanceof TFile) {
        await app.vault.modify(existing, content);
      } else {
        await ensureParents(app, r.path);
        await app.vault.create(r.path, content);
      }
      return ok(`Файл записан: ${r.path} (${content.length} символов)`);
    }

    case "edit_file": {
      const raw = getStr(args, "path");
      const oldString = getStr(args, "old_string");
      if (!raw) return err("Не передан путь (path).");
      if (!oldString) return err("Не передан old_string (строка).");
      if (typeof args.new_string !== "string") return err("Не передан new_string (строка).");
      const newString = args.new_string;
      const r = resolveSandboxPath(sb, raw);
      if (!r.ok) return err(r.reason);
      if (isWriteProtected(r.path)) return err("_project.md доступен только для чтения.");
      const f = app.vault.getAbstractFileByPath(r.path);
      if (!(f instanceof TFile)) return err(`Файл не найден: ${r.path}`);
      if (!canAccessExisting(sb, r.path)) return attachDenied(sb);
      if (oldString === newString) return err("old_string и new_string совпадают.");
      const content = await app.vault.read(f);
      const count = content.split(oldString).length - 1;
      if (count === 0) return err("old_string не найден в файле. Прочитай файл и скопируй фрагмент точно (пробелы и переносы важны).");
      if (count > 1) return err(`Найдено ${count} совпадений — добавь контекст в old_string для однозначности.`);
      const preview = `- ${oldString.slice(0, 400)}\n+ ${newString.slice(0, 400)}`;
      if (needConfirm(ctx, call.name, false)) {
        const d = await confirmStep(ctx, call.name, r.path, preview);
        if (d) return d;
      }
      await app.vault.modify(f, content.replace(oldString, newString));
      return ok(`Файл изменён: ${r.path}`);
    }

    case "list_files": {
      if (needConfirm(ctx, call.name, false)) {
        const d = await confirmStep(ctx, call.name, sb.kind === "attachments" ? "(прикреплённые файлы)" : (sb.root || "/"));
        if (d) return d;
      }
      if (sb.kind === "attachments") {
        const lines: string[] = [];
        for (const p of sb.allowedPaths) {
          if (app.vault.getAbstractFileByPath(p) instanceof TFile) lines.push(p);
        }
        return ok(lines.join("\n") || "(пусто)");
      }
      let folder: TFolder | null;
      const rawPath = typeof args.path === "string" ? args.path.trim() : "";
      if (rawPath) {
        const r = resolveSandboxPath(sb, rawPath);
        if (!r.ok) return err(r.reason);
        const af = app.vault.getAbstractFileByPath(r.path);
        if (!(af instanceof TFolder)) return err(`Папка не найдена: ${r.path}`);
        folder = af;
      } else if (sb.root) {
        const af = app.vault.getAbstractFileByPath(sb.root);
        if (!(af instanceof TFolder)) return err(`Папка не найдена: ${sb.root}`);
        folder = af;
      } else {
        folder = app.vault.getRoot();
      }
      const hidden = (name: string) => name === CHATS_SUBDIR || name.startsWith(".");
      const lines: string[] = [];
      if (args.recursive === true) {
        const stack: TFolder[] = [folder];
        while (stack.length > 0 && lines.length < LIST_CAP) {
          const dir = stack.pop() as TFolder;
          for (const child of dir.children) {
            if (hidden(child.name)) continue;
            if (lines.length >= LIST_CAP) { lines.push("…[лимит 500 записей]"); break; }
            if (child instanceof TFolder) {
              lines.push(child.path + "/");
              stack.push(child);
            } else if (child instanceof TFile) {
              lines.push(`${child.path} (${Math.max(1, Math.round(child.stat.size / 1024))} KB)`);
            }
          }
        }
      } else {
        for (const child of folder.children) {
          if (hidden(child.name)) continue;
          if (child instanceof TFolder) lines.push(child.name + "/");
          else if (child instanceof TFile) lines.push(`${child.name} (${Math.max(1, Math.round(child.stat.size / 1024))} KB)`);
        }
      }
      return ok(lines.join("\n") || "(пусто)");
    }

    case "search": {
      const query = getStr(args, "query");
      if (!query) return err("Не передан поисковый запрос (query).");
      let n = typeof args.max_results === "number" && args.max_results > 0 ? Math.floor(args.max_results) : 5;
      n = Math.min(10, Math.max(1, n));
      if (needConfirm(ctx, call.name, false)) {
        const d = await confirmStep(ctx, call.name, `search: ${query}`);
        if (d) return d;
      }
      const filter = (f: TFile): boolean => {
        if (sb.kind === "attachments") return sb.allowedPaths.has(f.path);
        if (sb.root && !f.path.startsWith(sb.root + "/")) return false;
        return f.path.split("/").every((s) => s !== CHATS_SUBDIR && !s.startsWith("."));
      };
      const results = await new VaultSearch(app).searchVault(query, n, 800, filter);
      if (results.length === 0) return ok("Ничего не найдено.");
      let out = "";
      const parts: string[] = [];
      for (const res of results) {
        const chunk = `### ${res.file.path}\n${res.excerpt}`;
        if (out.length + chunk.length > 6000) break;
        parts.push(chunk);
        out = parts.join("\n\n");
      }
      return ok(out || "Ничего не найдено.");
    }

    case "delete_file": {
      const raw = getStr(args, "path");
      if (!raw) return err("Не передан путь (path).");
      const r = resolveSandboxPath(sb, raw);
      if (!r.ok) return err(r.reason);
      const f = app.vault.getAbstractFileByPath(r.path);
      if (!(f instanceof TFile)) return err(`Файл не найден: ${r.path}`);
      if (!canAccessExisting(sb, r.path)) return attachDenied(sb);
      const d = await confirmStep(ctx, call.name, r.path, undefined, true);
      if (d) return d;
      await app.vault.trash(f, true);
      return ok(`Файл перемещён в корзину: ${r.path}`);
    }

    case "move_file": {
      const raw = getStr(args, "path");
      const rawDest = getStr(args, "new_path");
      if (!raw) return err("Не передан путь (path).");
      if (!rawDest) return err("Не передан new_path.");
      const r1 = resolveSandboxPath(sb, raw);
      if (!r1.ok) return err(r1.reason);
      const r2 = resolveSandboxPath(sb, rawDest);
      if (!r2.ok) return err(r2.reason);
      if (isWriteProtected(r1.path) || isWriteProtected(r2.path)) return err("_project.md защищён от перемещения и записи.");
      const f = app.vault.getAbstractFileByPath(r1.path);
      if (!(f instanceof TFile)) return err(`Файл не найден: ${r1.path}`);
      if (!canAccessExisting(sb, r1.path)) return attachDenied(sb);
      if (app.vault.getAbstractFileByPath(r2.path)) return err("Путь назначения уже существует.");
      const force = sb.kind === "attachments" && r2.isNew;
      if (needConfirm(ctx, call.name, force)) {
        const d = await confirmStep(ctx, call.name, `${r1.path} → ${r2.path}`);
        if (d) return d;
      }
      await ensureParents(app, r2.path);
      await app.fileManager.renameFile(f, r2.path);
      return ok(`Файл перемещён: ${r1.path} → ${r2.path}`);
    }

    case "create_folder": {
      const raw = getStr(args, "path");
      if (!raw) return err("Не передан путь (path).");
      if (sb.kind === "attachments") return err("Создание папок доступно только в чате проекта.");
      const r = resolveSandboxPath(sb, raw);
      if (!r.ok) return err(r.reason);
      if (app.vault.getAbstractFileByPath(r.path) instanceof TFolder) return ok(`Папка уже существует: ${r.path}`);
      if (needConfirm(ctx, call.name, false)) {
        const d = await confirmStep(ctx, call.name, r.path);
        if (d) return d;
      }
      await ensureFolderPath(app, r.path);
      return ok(`Папка создана: ${r.path}`);
    }

    default:
      return err(`Неизвестный инструмент: ${call.name}`);
  }
}
