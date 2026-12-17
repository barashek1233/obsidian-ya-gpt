# ТЗ 04 — Исполнитель инструментов + модалка подтверждения

Прочитай сначала `specs/00-overview.md`. Подзадача 4 из 6 (после 03). После выполнения: `npm run build` зелёный.

## Цель

Модуль исполнения инструментов через Obsidian Vault API с песочницей и подтверждениями + модальное окно подтверждения. Никакого UI чата здесь нет (это ТЗ 05/06).

Зависимости (уже существуют после ТЗ 01–03): `ToolCall` из `src/api/types.ts`; `ToolSandbox, resolveSandboxPath, canAccessExisting, isWriteProtected` из `src/tools/sandbox.ts`; `toolKind` из `src/tools/definitions.ts`; `VaultSearch` из `src/vault/VaultSearch.ts` (с filter); поля `confirmReads/confirmWrites` в `YaGptSettings`.

## Файлы

- `src/tools/ToolConfirmModal.ts` — НОВЫЙ
- `src/tools/executor.ts` — НОВЫЙ
- `src/i18n/ru.ts`, `src/i18n/en.ts` — ключи ниже
- `styles.css` — стили модалки

## 1. src/tools/ToolConfirmModal.ts (НОВЫЙ)

Паттерн — существующий `QwenDeviceModal` (settings.ts:498): Promise резолвится один раз, закрытие без ответа = отказ. Целевой код:

```ts
import { App, Modal } from "obsidian";
import { getT } from "../i18n";

export interface ToolConfirmRequest {
  toolName: string;
  path: string;        // полный vault-путь
  preview?: string;    // превью содержимого/правки
  danger?: boolean;    // delete
}

export class ToolConfirmModal extends Modal {
  private resolved = false;
  private resolveFn: (v: boolean) => void = () => {};
  private req: ToolConfirmRequest;
  private signal?: AbortSignal;
  private onAbort = () => this.close();

  static confirm(app: App, req: ToolConfirmRequest, signal?: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const m = new ToolConfirmModal(app, req, signal);
      m.resolveFn = resolve;
      m.open();
    });
  }

  constructor(app: App, req: ToolConfirmRequest, signal?: AbortSignal) {
    super(app);
    this.req = req;
    this.signal = signal;
  }

  onOpen(): void {
    const t = getT();
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: t.toolConfirmTitle(this.req.toolName) });
    contentEl.createEl("code", { text: this.req.path, cls: "yagpt-tool-confirm-path" });
    if (this.req.danger) {
      contentEl.createEl("p", { text: t.toolConfirmDeleteWarning, cls: "yagpt-tool-danger-text" });
    }
    if (this.req.preview) {
      contentEl.createEl("pre", { text: this.req.preview.slice(0, 1500), cls: "yagpt-tool-preview" });
    }
    const approve = contentEl.createEl("button", { text: t.toolConfirmApprove, cls: "yagpt-tool-confirm-btn mod-cta" });
    const deny = contentEl.createEl("button", { text: t.toolConfirmDeny, cls: "yagpt-tool-confirm-btn" });
    approve.addEventListener("click", () => { this.resolved = true; this.resolveFn(true); this.close(); });
    deny.addEventListener("click", () => { this.resolved = true; this.resolveFn(false); this.close(); });
    if (this.signal) {
      if (this.signal.aborted) { this.close(); return; }
      this.signal.addEventListener("abort", this.onAbort);
    }
  }

  onClose(): void {
    this.signal?.removeEventListener("abort", this.onAbort);
    if (!this.resolved) { this.resolved = true; this.resolveFn(false); }
    this.contentEl.empty();
  }
}
```

Требования UI: кнопки на всю ширину, min-height 48px (мобильный тач-таргет), превью скроллится. Esc/клик мимо/abort = отказ.

## 2. src/tools/executor.ts (НОВЫЙ)

Сигнатуры:

```ts
import { App, TFile, TFolder } from "obsidian";
import { ToolCall } from "../api/types";
import { YaGptSettings } from "../settings";
import { ToolSandbox, resolveSandboxPath, canAccessExisting, isWriteProtected } from "./sandbox";
import { toolKind } from "./definitions";
import { ToolConfirmRequest } from "./ToolConfirmModal";
import { VaultSearch } from "../vault/VaultSearch";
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

export async function executeTool(call: ToolCall, ctx: ToolContext): Promise<ToolExecResult>;
```

### Общий алгоритм (порядок важен)

1. **Parse аргументов**: `JSON.parse(call.arguments)` в try/catch. Ошибка → `{status:"error", content:"Некорректные аргументы (JSON): ..."}`. Проверить обязательные строковые поля по инструменту (path/query/old_string/new_string/content/new_path) — пустые/не-строки → error-результат. НЕ бросать исключение наружу.
2. **Resolve путей** через `resolveSandboxPath(ctx.sandbox, arg)`. Reject → `{status:"error", content: reason}` (модалку НЕ показывать).
3. **Проверки доступа** (см. таблицу ниже). Отказ доступа → error-результат с причиной.
4. **Решение о подтверждении**:
   - `delete_file` → ВСЕГДА confirm, `{danger:true}`.
   - attachments-режим И операция создаёт новый файл/папку/путь назначения (write_file на несуществующий, move_file dest) → ВСЕГДА confirm.
   - `toolKind === "write"` → confirm если `settings.confirmWrites`.
   - `toolKind === "read"` → confirm если `settings.confirmReads`.
   - Модалка: `ctx.confirm({toolName, path, preview?, danger?})`. Отказ → `{status:"denied", content: t.toolDeniedResult}`.
5. **Abort**: `ctx.signal.aborted` → `{status:"error", content: t.toolCancelledResult}`.
6. **Исполнение** в try/catch: любое исключение → `{status:"error", content: e.message}`. Успех → `{status:"ok", content: строка-результат}`.

### Таблица операций

| tool | доступ/проверки | исполнение | результат ok |
|---|---|---|---|
| read_file | файл существует (TFile); attachments: canAccessExisting; не бинарный | `vault.cachedRead`; обрезка 8000 | содержимое (или с суффиксом обрезки) |
| write_file | isWriteProtected → блок; если существует: TFile + canAccessExisting; если нет: attachments → forced confirm | существует → `vault.modify`; нет → ensureParents + `vault.create` | `Файл записан: {path} ({N} символов)` |
| edit_file | существует TFile + canAccessExisting; isWriteProtected → блок | точная замена (см. ниже) | `Файл изменён: {path}` |
| list_files | project: папка существует (TFolder); attachments: только allowedPaths | children/DFS | список строк |
| search | filter по песочнице ДО чтения | VaultSearch.searchVault | выдержки |
| delete_file | существует TFile + canAccessExisting; ВСЕГДА confirm danger | `vault.trash(file, true)` | `Файл перемещён в корзину: {path}` |
| move_file | source существует + canAccessExisting; dest resolve ok + НЕ существует; isWriteProtected(dest) → блок; attachments dest → forced confirm | ensureParents(dest) + `app.fileManager.renameFile(file, dest)` | `Файл перемещён: {old} → {new}` |
| create_folder | attachments → error «Создание папок доступно только в чате проекта»; project: resolve ok | посегментное создание | `Папка создана: {path}` |

### Детали реализаций

**ensureParents** (родительские папки для файла; createFolder бросает на существующих — catch):

```ts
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
```

Для create_folder — тот же проход, но включая последний сегмент (или `ensureParents(app, path + "/dummy")`).

**read_file**: бинарные расширения отклонять: `png jpg jpeg gif webp svg bmp pdf mp3 mp4 wav zip docx xlsx pptx` → error «Бинарный файл не поддерживается: {path}». Обрезка:

```ts
const LIMIT = 8000;
if (content.length > LIMIT) {
  content = content.slice(0, LIMIT) + `\n…[обрезано: показано ${LIMIT} из ${fullLen} символов. Для точечных изменений используй edit_file.]`;
}
```

**edit_file**: `old_string === new_string` → error «old_string и new_string совпадают». Подсчёт вхождений: `const count = content.split(old_string).length - 1;`
- count === 0 → error «old_string не найден в файле. Прочитай файл и скопируй фрагмент точно (пробелы и переносы важны).»
- count > 1 → error «Найдено {count} совпадений — добавь контекст в old_string для однозначности.»
- иначе `vault.modify(file, content.replace(old_string, new_string))` (replace с строкой заменяет первое вхождение — оно единственное).
- Preview для модалки: `"- " + old_string.slice(0,400) + "\n+ " + new_string.slice(0,400)`.

**write_file**: preview для модалки = `content.slice(0, 1500)`.

**list_files**:
- project: путь по умолчанию = корень песочницы (`sb.root`; "" → `vault.getRoot()`). `getAbstractFileByPath` → должен быть TFolder (для "" использовать getRoot). Нерекурсивно: `folder.children` → TFolder: `name/`, TFile: `name ({Math.max(1, Math.round(stat.size/1024))} KB)`. Пропускать детей с именем `AI-chats` и начинающимся с ".". Рекурсивно: DFS с теми же пропусками, кап 500 записей (добавить пометку «…[лимит 500 записей]» при достижении).
- attachments: игнорировать аргумент path; вернуть список `allowedPaths` (только существующие файлы), по строке на файл.
- Пусто → «(пусто)».

**search**:
- `max_results` clamp 1..10, default 5.
- filter для project: `f.path` внутри root (root "" → все) И ни один сегмент не `AI-chats` и не начинается с ".". Для attachments: `sb.allowedPaths.has(f.path)`.
- `new VaultSearch(ctx.app).searchVault(query, n, 800, filter)`.
- Формат: `### {file.path}\n{excerpt}`, join "\n\n", суммарная обрезка 6000 символов. Пусто → «Ничего не найдено.»

**delete_file**: `vault.trash(file, true)` — system trash с авто-fallback в локальный `.trash` (работает на мобильном). НЕ использовать vault.delete.

**move_file**: использовать `app.fileManager.renameFile` (обновляет ссылки), НЕ vault.rename.

Все строки-результаты и ошибки — на русском (модель работает с русским пользователем). Тексты ошибок из таблицы — использовать дословно.

## 3. i18n ключи (В ОБА файла, перед `} as const;`)

ru.ts:

```ts
  // Tool confirm modal / statuses
  toolConfirmTitle: (name: string) => `Подтвердите: ${name}`,
  toolConfirmApprove: "Разрешить",
  toolConfirmDeny: "Запретить",
  toolConfirmDeleteWarning: "Файл будет удалён (в корзину). Отменить автоматически нельзя.",
  toolDeniedResult: "Отклонено пользователем (denied by user). Не повторяйте этот вызов; предложите альтернативу или уточните у пользователя.",
  toolCancelledResult: "Отменено пользователем (cancelled).",
  toolStatusOk: "ok",
  toolStatusDenied: "отказ",
  toolStatusError: "ошибка",
```

en.ts:

```ts
  // Tool confirm modal / statuses
  toolConfirmTitle: (name: string) => `Confirm: ${name}`,
  toolConfirmApprove: "Approve",
  toolConfirmDeny: "Deny",
  toolConfirmDeleteWarning: "The file will be deleted (to trash). Cannot be undone automatically.",
  toolDeniedResult: "Denied by user. Do not repeat this call; offer an alternative or ask the user.",
  toolCancelledResult: "Cancelled by user.",
  toolStatusOk: "ok",
  toolStatusDenied: "denied",
  toolStatusError: "error",
```

## 4. styles.css — добавить секцию в конец файла

```css
/* ================================================================
   TOOL CONFIRM MODAL
   ================================================================ */
.yagpt-tool-confirm-path {
  display: block;
  margin: 8px 0;
  word-break: break-all;
}

.yagpt-tool-danger-text {
  color: var(--text-error);
}

.yagpt-tool-preview {
  max-height: 200px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-monospace);
  font-size: 12px;
  background: var(--background-secondary);
  padding: 8px;
  border-radius: 6px;
}

.yagpt-tool-confirm-btn {
  display: block;
  width: 100%;
  min-height: 48px;
  margin-top: 8px;
}
```

## Критерии приёмки

- [ ] `npm run build` зелёный.
- [ ] Матрица подтверждений: delete всегда; write по confirmWrites; read по confirmReads; attachments+новый путь всегда; отказ → denied-результат (не исключение).
- [ ] Все ошибки (нет файла, бинарный, old_string не найден/неоднозначен, песочница, JSON аргументов) возвращаются как `{status:"error"}`, цикл не падает.
- [ ] Модалка: Esc/закрытие = отказ; abort закрывает; кнопки ≥48px; превью скроллится.
- [ ] `_project.md` запись блокируется; AI-chats/dot/.. недоступны (через sandbox).
- [ ] Использованы только API ≤1.4.0 (нет vault.process/getFolderByPath); move через fileManager.renameFile; delete через trash(file,true).
- [ ] Файлы вне списка не изменены.