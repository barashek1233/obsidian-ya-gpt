# ТЗ 06 — ChatView: агентный цикл

Прочитай сначала `specs/00-overview.md`. Подзадача 6 из 6 (после 05). После выполнения: `npm run build` зелёный. Это финальная coding-подзадача; дальше ревьюер проверяет всё целиком.

## Цель

Замкнуть агентный цикл: при включённых tools и поддерживаемом провайдере (qwen/provod) `handleSend` запускает цикл completeTools → исполнение → результаты → повтор, пока модель не даст финальный текст или не исчерпает лимит итераций.

Зависимости (уже есть после 01–05): `completeTools`/`clientSupportsTools`, `TOOL_DEFS`, `buildSandbox`, `executeTool/ToolContext/ToolExecResult`, `ToolConfirmModal`, расширенный `StoredMessage` (+`StoredToolCall`), рендер tool-блоков и реплей истории.

## Файлы

- `src/views/ChatView.ts`
- `src/i18n/ru.ts`, `src/i18n/en.ts`

## 1. Импорты ChatView

Добавить (частично уже есть — дополнить существующие строки):

```ts
import { AIMessage as ChatMessage, AIClient } from "../api/types";
import { createAIClient, getActiveProvodEntry, clientSupportsTools } from "../api/factory";
import { TOOL_DEFS } from "../tools/definitions";
import { buildSandbox } from "../tools/sandbox";
import { executeTool, ToolContext, ToolExecResult } from "../tools/executor";
import { ToolConfirmModal } from "../tools/ToolConfirmModal";
// в существующий импорт из "../projects/ChatStore" добавить StoredToolCall
```

## 2. handleSend — ветвление

Текущий фрагмент (ChatView.ts:428-460): контекст → очистка attachments → client → AbortController → placeholder assistant → stream/complete. Требуется:

a) ЗАХВАТИТЬ пути прикреплённых файлов ДО очистки:

```ts
const attachedPaths = this.attachments.map((f) => f.path);
const { messages: apiMessages, sources } = await this.buildApiMessages();
this.attachments = [];
this.renderAttachments();
this.showStatus("");
const client = createAIClient(this.plugin.settings, this.app);
this.abortController = new AbortController();
const signal = this.abortController.signal;

let msgEl: HTMLElement | null = null;
let assistantMsg: StoredMessage | null = null; // вынести из else-ветки: используется в inline-блоке ниже
if (this.plugin.settings.toolsEnabled && clientSupportsTools(client, this.plugin.settings)) {
  // inline-правка несовместима с агентным циклом
  this.inlineEditor = null;
  this.inlineSelection = null;
  await this.runAgentLoop(client, apiMessages, sources, attachedPaths, signal);
} else {
  // СУЩЕСТВУЮЩИЙ код без изменений: placeholder assistantMsg (435-438),
  // stream/complete ветка (440-460); msgEl = this.renderMessage(assistantMsg)
  // (assistantMsg присваивается, НЕ объявляется заново через const)
}
```

Placeholder и обе ветки stream/complete переносятся в `else` КАК ЕСТЬ (ничего не переписывать). `msgEl` присваивается в else-ветке.

b) Блок inline-edit (462-474) обернуть условием наличия msgEl и заменить `assistantMsg.content` на `assistantMsg?.content ?? ""`:

```ts
if (msgEl && this.inlineEditor && this.inlineSelection) {
  const bubble = msgEl.querySelector(".yagpt-msg-bubble") as HTMLElement;
  if (bubble) {
    const finalText = assistantMsg?.content ?? "";
    // ... остальной существующий код renderReplaceButton без изменений ...
  }
  this.inlineEditor = null;
  this.inlineSelection = null;
}
```

c) catch-ветка AbortError (479-487): удалять последний assistant только если он пустой И без toolCalls:

```ts
if (last.role === "assistant" && !last.content && !last.toolCalls?.length) {
  this.messages.pop();
  this.messagesContainer.lastElementChild?.remove();
}
```

Остальное в handleSend (guard'ы, user message, setLoading, saveHistory в конце, finally) не менять.

## 3. Новый метод runAgentLoop

```ts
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
```

Пояснения:
- Контекст (`buildApiMessages`) собирается ОДИН раз в handleSend; цикл только добавляет сообщения в локальный `apiMessages`. НЕ вызывать buildApiMessages повторно (он читает весь vault при vaultSearchEnabled).
- Wire-результат инструмента — полный (`result.content`, до 8000), в историю чата — обрезанный до 4000.
- `saveHistory()` после каждого инструмента — частичный прогресс переживает закрытие/краш.
- Placeholder assistant заранее НЕ создаётся: typing-индикатор из setLoading(true) покрывает ожидание.
- Сообщение о лимите — обычное (НЕ error:true), чтобы попадало в реплей истории.
- `completeTools!` — non-null assertion допустим: вход в ветку гарантирован clientSupportsTools.

## 4. i18n ключи (В ОБА файла, перед `} as const;`)

ru.ts:

```ts
  // Agent loop
  statusToolThinking: (n: number) => `🔧 Шаг ${n}: думаю…`,
  toolLoopLimit: (n: number) => `Достигнут лимит итераций инструментов (${n}). Остановлено. Уточните задачу или увеличьте лимит в настройках.`,
  toolsSystemPrompt: (scope: "project" | "attachments", root: string, paths: string[]) =>
    scope === "project"
      ? `У тебя есть инструменты для работы с файлами. Корень песочницы: «${root || "весь vault"}». Все пути — относительные, без '..'. Папка AI-chats и файл _project.md защищены (запись запрещена). Сначала читай файл, потом меняй через edit_file с точным old_string. Не выдумывай содержимое файлов. Если вызов отклонён пользователем — не повторяй его, предложи альтернативу. После завершения действий ответь кратко.`
      : `У тебя есть инструменты для работы с файлами. Доступны ТОЛЬКО прикреплённые файлы: ${paths.join(", ") || "(нет)"}. Создание новых файлов — только с подтверждения пользователя; создание папок запрещено. Не выдумывай содержимое файлов. Если вызов отклонён — не повторяй, предложи альтернативу. После завершения действий ответь кратко.`,
```

en.ts:

```ts
  // Agent loop
  statusToolThinking: (n: number) => `🔧 Step ${n}: thinking…`,
  toolLoopLimit: (n: number) => `Tool iteration limit reached (${n}). Stopped. Refine the task or raise the limit in settings.`,
  toolsSystemPrompt: (scope: "project" | "attachments", root: string, paths: string[]) =>
    scope === "project"
      ? `You have file tools. Sandbox root: "${root || "whole vault"}". All paths are relative, no '..'. The AI-chats folder and _project.md are protected (writes forbidden). Read a file before editing it via edit_file with an exact old_string. Never invent file contents. If a call is denied by the user, do not repeat it — offer an alternative. After completing actions, reply briefly.`
      : `You have file tools. ONLY attached files are accessible: ${paths.join(", ") || "(none)"}. Creating new files requires user confirmation; creating folders is forbidden. Never invent file contents. If a call is denied, do not repeat it — offer an alternative. After completing actions, reply briefly.`,
```

## Критерии приёмки

- [ ] `npm run build` зелёный.
- [ ] toolsEnabled=false или провайдер не qwen/provod → поведение байт-в-байт как раньше (ветка else).
- [ ] Многошаговая задача («создай заметку X и добавь в неё раздел Y») выполняется ≤8 итераций; tool-блоки появляются между вопросом и финальным ответом; финальный ответ рендерится markdown + linkify.
- [ ] Каждому tool_call.id соответствует role:"tool" в apiMessages (включая отмену).
- [ ] Stop посреди цикла: оставшиеся вызовы получают cancelled-результаты, история сохранена, СЛЕДУЮЩИЙ send работает без 400.
- [ ] Лимит итераций (поставить 1) → сообщение о лимите, цикл остановлен.
- [ ] Модель не поддерживает tools (400) → понятная русская ошибка из ТЗ 01, чат не падает.
- [ ] reopen чата после tool-диалога → блоки на месте, следующий send валиден.
- [ ] Файлы вне списка не изменены.

## Ручная проверка (выполняет ревьюер/пользователь после деплоя)

Десктоп (Qwen или Provod, toolsEnabled=true, confirmWrites=true):
1. Чат проекта: «создай заметку test.md с текстом привет» → модалка write → разрешить → файл создан в папке проекта.
2. «добавь в test.md строку …» → edit_file → модалка с preview old→new.
3. «прочитай ../другая-папка/secret.md» → отказ песочницы без модалки.
4. «удали test.md» → модалка даже при confirmWrites=false; запрет → модель предлагает альтернативу.
5. Чат без проекта: прикрепить файл → правка работает; запрос чужого файла → отказ; создание нового → всегда модалка.
6. Stop посреди многошаговой задачи → следующий send работает.

Android: те же сценарии; кнопки модалки ≥48px, tool-блоки свёрнуты, клавиатура не ломает ввод.