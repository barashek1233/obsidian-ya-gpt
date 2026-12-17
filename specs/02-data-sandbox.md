# ТЗ 02 — Данные, песочница, определения инструментов

Прочитай сначала `specs/00-overview.md`. Подзадача 2 из 6 (после 01). После выполнения: `npm run build` зелёный.

## Цель

Расширить модель сообщений для tool-ходов, создать реестр определений инструментов и модуль песочницы (ограничение видимости), добавить фильтр в VaultSearch. Чистая логика, без UI.

## Файлы

- `src/projects/ChatStore.ts` — расширить StoredMessage
- `src/tools/definitions.ts` — НОВЫЙ
- `src/tools/sandbox.ts` — НОВЫЙ
- `src/vault/VaultSearch.ts` — optional filter в searchVault

## 1. src/projects/ChatStore.ts

Текущий интерфейс (строки 23-29):

```ts
export interface StoredMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  error?: boolean;
  sources?: string[];
}
```

Заменить на:

```ts
export interface StoredToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface StoredMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  timestamp: number;
  error?: boolean;
  sources?: string[];
  // assistant-ход, запросивший инструменты:
  toolCalls?: StoredToolCall[];
  // ход-результат инструмента (role:"tool"):
  toolCallId?: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  toolStatus?: "ok" | "denied" | "error";
}
```

Остальное в файле не менять. Сериализация (`writeChat` — `JSON.stringify(messages)`, `readChat` — `JSON.parse`) generic, новые поля сохраняются/читаются автоматически. Старые чаты без полей загружаются как раньше.

Полезные существующие экспорты этого файла (пригодятся в sandbox/executor): `PROJECT_MARKER = "_project.md"`, `CHATS_SUBDIR = "AI-chats"`, `listProjects(app): ProjectInfo[]` (ProjectInfo = {name, folder, marker}), `ensureDir(app, dir)`.

## 2. src/tools/definitions.ts (НОВЫЙ)

Создать файл с таким содержимым (описания короткие — экономия токенов; все пути относительные корня песочницы):

```ts
import { ToolDef } from "../api/types";

const pathParam = (desc: string) => ({
  type: "string",
  description: desc + " Путь относительный, без '..' и без начального '/'.",
});

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "read_file",
    description: "Прочитать текстовый файл. Возвращает содержимое (обрезается до 8000 символов).",
    parameters: {
      type: "object",
      properties: { path: pathParam("Путь к файлу.") },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Создать новый файл или перезаписать существующий целиком. Для точечных правок используй edit_file.",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Путь к файлу."),
        content: { type: "string", description: "Новое содержимое файла целиком." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Заменить точный фрагмент old_string на new_string. old_string должен встречаться в файле ровно один раз (добавь контекст для однозначности).",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Путь к файлу."),
        old_string: { type: "string", description: "Точный фрагмент для замены (включая пробелы и переносы)." },
        new_string: { type: "string", description: "Новый фрагмент." },
      },
      required: ["path", "old_string", "new_string"],
    },
  },
  {
    name: "list_files",
    description: "Список файлов и папок. По умолчанию — корень песочницы, без рекурсии.",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Папка (необязательно, по умолчанию корень)."),
        recursive: { type: "boolean", description: "Рекурсивно (до 500 записей)." },
      },
    },
  },
  {
    name: "search",
    description: "Поиск по заметкам (имена и содержимое). Возвращает пути и короткие выдержки.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Поисковый запрос (ключевые слова)." },
        max_results: { type: "number", description: "Максимум результатов (1-10, по умолчанию 5)." },
      },
      required: ["query"],
    },
  },
  {
    name: "delete_file",
    description: "Удалить файл в корзину. Всегда требует подтверждения пользователя.",
    parameters: {
      type: "object",
      properties: { path: pathParam("Путь к файлу.") },
      required: ["path"],
    },
  },
  {
    name: "move_file",
    description: "Переместить/переименовать файл. Ссылки в других заметках обновляются автоматически.",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Текущий путь."),
        new_path: pathParam("Новый путь (не должен существовать)."),
      },
      required: ["path", "new_path"],
    },
  },
  {
    name: "create_folder",
    description: "Создать папку (включая родительские).",
    parameters: {
      type: "object",
      properties: { path: pathParam("Путь новой папки.") },
      required: ["path"],
    },
  },
];

export type ToolKind = "read" | "write" | "delete";

export function toolKind(name: string): ToolKind {
  if (name === "read_file" || name === "list_files" || name === "search") return "read";
  if (name === "delete_file") return "delete";
  return "write";
}
```

## 3. src/tools/sandbox.ts (НОВЫЙ)

Требования (порядок проверок важен):

```ts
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
```

Пояснения:
- Проверка `..` и dot-сегментов — ДО `normalizePath` (он может схлопнуть `..` незаметно). Containment после нормализации — повторная защита.
- В attachments-режиме `resolveSandboxPath` возвращает ok+isNew для неприкреплённых путей — это нужно для создания НОВЫХ файлов (исполнитель форсирует подтверждение). Для операций над существующими файлами исполнитель ОБЯЗАН проверить `canAccessExisting` и отказать, если файл не прикреплён.
- `isWriteProtected` блокирует запись в любой `_project.md` (включая прикреплённый из чужого проекта).

### Таблица проверок песочницы (проект root="Projects/Alpha")

| input | ожидание |
|---|---|
| `note.md` | ok, path `Projects/Alpha/note.md` |
| `sub/dir/note.md` | ok |
| `../Beta/note.md` | reject (..) |
| `../../Secret.md` | reject (..) |
| `/etc/passwd` | reject (абсолютный) |
| `C:\Windows\x` | reject (абсолютный) |
| `.obsidian/app.json` | reject (dot) |
| `AI-chats/chat.md` | reject (AI-chats) |
| `sub/AI-chats/x.md` | reject (AI-chats) |
| `_project.md` | ok для чтения; запись блокируется isWriteProtected |
|attachments-режим, прикреплён `A.md`: `A.md` | ok, isNew=false |
| attachments-режим: `B.md` (не прикреплён) | ok, isNew=true (чтение/правка существующего B.md исполнитель запретит через canAccessExisting; создание нового B.md — с подтверждением) |

## 4. src/vault/VaultSearch.ts

Текущая сигнатура и цикл (строки 34-52):

```ts
async searchVault(query: string, maxResults = 5, maxExcerptLen = 800): Promise<SearchResult[]> {
  const keywords = this.extractKeywords(query);
  if (keywords.length === 0) return [];
  const files = this.app.vault.getMarkdownFiles();
  const results: SearchResult[] = [];
  for (const file of files) {
    const content = await this.app.vault.cachedRead(file);
    ...
```

Добавить 4-й optional-параметр `filter?: (f: TFile) => boolean` и применять его ДО `cachedRead` (чтобы содержимое чужих файлов даже не читалось):

```ts
async searchVault(query: string, maxResults = 5, maxExcerptLen = 800, filter?: (f: TFile) => boolean): Promise<SearchResult[]> {
  ...
  for (const file of files) {
    if (filter && !filter(file)) continue;
    const content = await this.app.vault.cachedRead(file);
    ...
```

Остальное не менять. Существующие вызовы (если есть) совместимы.

## Критерии приёмки

- [ ] `npm run build` зелёный.
- [ ] StoredMessage расширен; старые чаты загружаются без ошибок (поля optional).
- [ ] TOOL_DEFS: 8 инструментов, валидные JSON Schema, required-поля указаны.
- [ ] Таблица проверок песочницы выше проходит (можно проверить временным скриптом/мысленно по коду; временные файлы удалить).
- [ ] buildSandbox: чат в `<project>/AI-chats` → kind project; корневой AI-chats без корневого _project.md → attachments; корневой _project.md существует → project root "".
- [ ] searchVault с filter не читает отфильтрованные файлы.
- [ ] Файлы вне списка не изменены.