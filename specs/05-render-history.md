# ТЗ 05 — ChatView: рендер tool-ходов и реплей истории

Прочитай сначала `specs/00-overview.md`. Подзадача 5 из 6 (после 04). После выполнения: `npm run build` зелёный.

## Цель

Научить ChatView рендерить tool-ходы (сворачиваемые блоки) и корректно воспроизводить их в API-истории следующих отправок. Агентный цикл НЕ входит в эту подзадачу (ТЗ 06) — после 05 поведение чата без tools не меняется.

## Файлы

- `src/views/ChatView.ts`
- `src/i18n/ru.ts`, `src/i18n/en.ts`
- `styles.css`

## Контекст: текущий код

`renderMessage` (ChatView.ts:614-661):

```ts
private renderMessage(msg: StoredMessage): HTMLElement {
  const wrapper = this.messagesContainer.createDiv(`yagpt-msg-wrapper yagpt-msg-${msg.role}`);
  if (msg.role === "assistant") {
    const avatar = this.messagesContainer /* ... */; // аватар "Я"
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
  if (msg.role === "assistant") {
    const actions = bubble.createDiv("yagpt-msg-actions");
    // copy / insert кнопки + время + sources
  }
  return wrapper;
}
```

(Точный код смотри в файле — аватар создаётся через `wrapper.createDiv("yagpt-avatar")`.)

Сворачиваемый образец — `renderSources` (692-712): label кликом переключает класс `is-open` на контейнере.

Хвост `buildApiMessages` (596-609):

```ts
msgs.push({ role: "system", content: systemText });
const maxHistory = this.plugin.settings.maxHistoryLength;
const history = this.messages.slice(-(maxHistory + 1), -1);
for (const m of history) {
  if (!m.error) {
    msgs.push({ role: m.role, content: m.content });
  }
}
if (userQuery) {
  msgs.push({ role: "user", content: userQuery });
}
return { messages: msgs, sources };
```

Импорт типов в ChatView: `import { AIMessage as ChatMessage } from "../api/types";` — после ТЗ 01 у AIMessage есть optional tool-поля, этого достаточно.

## 1. renderMessage — обработка tool-ходов

В НАЧАЛО метода добавить:

```ts
if (msg.role === "tool") return this.renderToolBlock(msg);
```

Для assistant-хода с `toolCalls`:
- класс wrapper дополнить: `yagpt-msg-toolcall` (если `msg.toolCalls?.length`);
- контент рендерить как обычно (может быть пустым);
- после контента, если `msg.toolCalls?.length`, добавить строку:

```ts
bubble.createDiv("yagpt-toolcalls-line").setText(this.t.toolCallsLine(msg.toolCalls.length));
```

- блок действий (copy/insert/время/sources) НЕ создавать, если `!msg.content && msg.toolCalls?.length` (пустой технический ход). Условие существующего `if (msg.role === "assistant")` для actions заменить на `if (msg.role === "assistant" && (msg.content || !msg.toolCalls?.length))`.

## 2. Новый метод renderToolBlock

```ts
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
```

Блок свёрнут по умолчанию (и на десктопе, и на мобильном), клик по header раскрывает. Ключи `toolStatusOk/Denied/Error` уже добавлены в ТЗ 04.

## 3. buildApiMessages — реплей + санитизация истории

Заменить цикл истории (код выше) на:

```ts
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
```

Смысл: assistant-ход с tool_calls попадает в запрос только если ВСЕ его результаты есть в срезе; tool-результат — только если его assistant сохранён. Осиротевшие ходы выбрасываются. Остальная часть buildApiMessages (system prompt, project instructions, vault search, attachments, userQuery) НЕ меняется.

## 4. i18n ключи (В ОБА файла, перед `} as const;`)

ru.ts:

```ts
  // Tool rendering
  toolCallsLine: (n: number) => `🔧 Вызов инструментов: ${n}`,
  toolArgsLabel: "Аргументы:",
  toolResultLabel: "Результат:",
```

en.ts:

```ts
  // Tool rendering
  toolCallsLine: (n: number) => `🔧 Tool calls: ${n}`,
  toolArgsLabel: "Arguments:",
  toolResultLabel: "Result:",
```

## 5. styles.css — добавить в конец

```css
/* ================================================================
   TOOL BLOCKS
   ================================================================ */
.yagpt-tool-block {
  margin: 4px 0;
  padding: 6px 12px;
  background: var(--background-primary);
  border: 1px solid var(--background-modifier-border);
  border-left: 3px solid var(--text-success);
  border-radius: var(--yagpt-radius-sm);
}

.yagpt-tool-denied {
  border-left-color: var(--text-muted);
}

.yagpt-tool-error {
  border-left-color: var(--text-error);
}

.yagpt-tool-header {
  min-height: 44px;
  display: flex;
  align-items: center;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.yagpt-tool-details {
  display: none;
}

.yagpt-tool-block.is-open .yagpt-tool-details {
  display: block;
}

.yagpt-tool-details pre {
  max-height: 240px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 11px;
  background: var(--background-secondary);
  padding: 6px;
  border-radius: 4px;
}

.yagpt-toolcalls-line {
  font-size: 12px;
  color: var(--text-faint);
  margin-top: 4px;
}

.is-mobile .yagpt-tool-header::after {
  content: " ▸";
}

.is-mobile .yagpt-tool-block.is-open .yagpt-tool-header::after {
  content: " ▾";
}
```

Переменная `--yagpt-radius-sm` уже используется в styles.css (секция SOURCES) — проверить наличие, если нет использовать `6px`.

## Критерии приёмки

- [ ] `npm run build` зелёный.
- [ ] Поведение без tools не изменилось (обычные сообщения рендерятся как раньше).
- [ ] Сообщения role:"tool" рендерятся сворачиваемым блоком с цветом по статусу; клик раскрывает аргументы/результат.
- [ ] assistant с toolCalls и пустым content — без кнопок copy/insert, со строкой «Вызов инструментов: N».
- [ ] Реплей: после tool-диалога следующий send формирует валидную последовательность (каждому tool_calls.id соответствует role:"tool").
- [ ] Санитизация: при maxHistoryLength=2 срез не начинается с tool/assistant-toolCalls; осиротевшие ходы выброшены (проверить мысленно по коду или временным логом, лог удалить).
- [ ] Файлы вне списка не изменены.