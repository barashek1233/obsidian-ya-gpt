import { App, normalizePath } from "obsidian";
import { CHATS_SUBDIR, PROJECT_MARKER, listProjects } from "../projects/ChatStore";

export interface ToolSandbox {
  kind: "project" | "attachments";
  root: string;              // папка проекта; "" = корень vault (корневой проект)
  allowedPaths: Set<string>; // attachments-режим: точные vault-пути прикреплённых файлов
}

export function buildSandbox(app: App, projectFolder: string, attachedPaths: string[]): ToolSandbox {
  const rootProject = projectFolder === "" && listProjects(app).some((p) => p.folder === "");
  if (projectFolder !== "" || rootProject) {
    return { kind: "project", root: projectFolder, allowedPaths: new Set() };
  }
  return {
    kind: "attachments",
    root: "",
    allowedPaths: new Set(attachedPaths.map((p) => normalizePath(p))),
  };
}

export type PathResolution =
  | { ok: true; path: string; isNew: boolean }
  | { ok: false; reason: string };

// Проверки сегментов идут ДО normalizePath — он может незаметно схлопнуть '..'
export function resolveSandboxPath(sb: ToolSandbox, input: string): PathResolution {
  const raw = (input ?? "").trim();
  if (!raw) return { ok: false, reason: "Пустой путь." };
  if (raw.startsWith("/") || raw.startsWith("\\") || /^[a-zA-Z]:/.test(raw)) {
    return { ok: false, reason: "Абсолютные пути запрещены. Используй путь относительно корня песочницы." };
  }
  const segments = raw.split(/[/\\]/);
  if (segments.some((s) => s === "..")) {
    return { ok: false, reason: "Переход '..' за пределы песочницы запрещён." };
  }
  if (segments.some((s) => s.startsWith("."))) {
    return { ok: false, reason: "Скрытые файлы и папки (начинающиеся с точки) недоступны." };
  }
  if (segments.some((s) => s === CHATS_SUBDIR)) {
    return { ok: false, reason: "Папка AI-chats (истории чатов) недоступна инструментам." };
  }
  const path = normalizePath(sb.root ? `${sb.root}/${raw}` : raw);
  if (sb.root && !(path === sb.root || path.startsWith(sb.root + "/"))) {
    return { ok: false, reason: "Путь вне папки проекта." };
  }
  if (sb.kind === "attachments") {
    // не прикреплённый путь помечается isNew: исполнитель решит, допустима ли операция
    return { ok: true, path, isNew: !sb.allowedPaths.has(path) };
  }
  return { ok: true, path, isNew: false };
}

// Доступ к СУЩЕСТВУЮЩЕМУ файлу/папке (read/edit/delete/list/move-source)
export function canAccessExisting(sb: ToolSandbox, path: string): boolean {
  if (sb.kind === "project") return true; // containment уже проверен в resolveSandboxPath
  return sb.allowedPaths.has(path);
}

// _project.md защищён от записи в любом режиме (любой файл с таким именем)
export function isWriteProtected(path: string): boolean {
  return path.split("/").pop() === PROJECT_MARKER;
}
