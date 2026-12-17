# ТЗ 01 — API-слой: типы, completeTools, capability-gate

Прочитай сначала `specs/00-overview.md`. Подзадача 1 из 6. После выполнения: `npm run build` зелёный.

## Цель

Научить OpenAI-совместимый клиент нативному function calling (tools), не сломав существующие провайдеры. Qwen и Provod оба используют `OpenAICompatClient` — одна реализация покрывает оба.

## Файлы

- `src/api/types.ts` — изменить
- `src/api/OpenAICompatClient.ts` — изменить
- `src/api/factory.ts` — добавить одну функцию

Другие файлы НЕ трогать.

## 1. src/api/types.ts

Текущее начало файла:

```ts
export interface AIMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AIResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export interface AIClient {
  complete(messages: AIMessage[]): Promise<AIResponse>;
  completeStream(messages: AIMessage[]): AsyncGenerator<string>;
}
```

Замени эти три объявления на (остальное содержимое файла — модели провайдеров, константы — не трогай):

```ts
export interface AIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string; // для assistant-хода с tool_calls допускается ""
  // wire-формат OpenAI: заполняется только у assistant-хода с вызовами
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  // только для role:"tool"
  tool_call_id?: string;
}

export interface AIResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

// Вызов инструмента в разобранном виде (arguments — сырая JSON-строка от модели)
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema
}

export interface AIToolResponse extends AIResponse {
  toolCalls: ToolCall[]; // пустой массив = финальный текстовый ответ
}

export interface AIClient {
  complete(messages: AIMessage[]): Promise<AIResponse>;
  completeStream(messages: AIMessage[]): AsyncGenerator<string>;
  completeTools?(messages: AIMessage[], tools: ToolDef[], signal?: AbortSignal): Promise<AIToolResponse>;
}
```

Важно: `completeTools` — OPTIONAL. Остальные клиенты (GigaChatClient, YandexAI, AnthropicClient) не реализуют его и не меняются. Расширение role union на "tool" обратно совместимо: эти клиенты никогда не получают tool-сообщения.

## 2. src/api/OpenAICompatClient.ts

Текущий файл целиком (71 строка):

```ts
import { requestUrl } from "obsidian";
import { AIClient, AIMessage, AIResponse } from "./types";

export class OpenAICompatClient implements AIClient {
  private apiKey: string | (() => Promise<string>);
  private baseUrl: string;
  private model: string;
  private temperature: number;
  private maxTokens: number;

  constructor(opts: {
    apiKey: string | (() => Promise<string>);
    baseUrl: string;
    model: string;
    temperature: number;
    maxTokens: number;
  }) {
    this.apiKey = opts.apiKey;
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.model = opts.model;
    this.temperature = opts.temperature;
    this.maxTokens = opts.maxTokens;
  }

  async complete(messages: AIMessage[]): Promise<AIResponse> {
    const key = typeof this.apiKey === "function" ? await this.apiKey() : this.apiKey;
    const body = JSON.stringify({
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: this.temperature,
      max_tokens: this.maxTokens,
      stream: false,
    });
    let lastErr = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await requestUrl({
        url: `${this.baseUrl}/chat/completions`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${key}`,
        },
        body,
        throw: false,
      });
      const text = response.text || "";
      let data: any = null;
      try { data = JSON.parse(text); } catch { data = null; }
      if (response.status === 200 && data !== null) {
        return {
          text: data.choices[0].message.content,
          inputTokens: data.usage?.prompt_tokens || 0,
          outputTokens: data.usage?.completion_tokens || 0,
        };
      }
      const looksHtml = /^\s*</.test(text);
      lastErr = data?.error?.message || data?.message ||
        (looksHtml ? `шлюз вернул HTML (таймаут/WAF), статус ${response.status}` : text.slice(0, 200));
      if (response.status < 500) break; // no retry on 4xx
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error(`Ошибка API: ${lastErr}`);
  }

  async *completeStream(messages: AIMessage[]): AsyncGenerator<string> {
    // Obsidian requestUrl doesn't support streaming — fallback to full request
    const result = await this.complete(messages);
    yield result.text;
  }
}
```

Требуется:

a) Вынести тело запроса/ретраев в private-метод `postChat(body: string, signal?: AbortSignal): Promise<any>`, возвращающий распарсенный `data` при 200. Логика ретраев СОХРАНЯЕТСЯ точно: 2 попытки, retry только на 5xx, пауза 1500ms, HTML-gateway детект, текст ошибки из `data?.error?.message || data?.message`. К брошенной ошибке прикрепить HTTP-статус: `(err as Error & {status?: number}).status = lastStatus`. Проверка `signal?.aborted` — до запроса и после неудачи (бросать `new DOMException("Aborted", "AbortError")`).

b) `complete()` переписать через `postChat` — тело запроса (JSON) должно остаться ТАКIM ЖЕ как сейчас: `{model, messages: map({role, content}), temperature, max_tokens, stream:false}`. Единственное допустимое отличие ответа: `text: data.choices[0].message.content ?? ""` (нормализация null).

c) Добавить `completeTools(messages, tools, signal?)`.

Целевая реализация (можно брать как есть):

```ts
import { requestUrl } from "obsidian";
import { AIClient, AIMessage, AIResponse, AIToolResponse, ToolCall, ToolDef } from "./types";

// ... поля и конструктор без изменений ...

  private async postChat(body: string, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const key = typeof this.apiKey === "function" ? await this.apiKey() : this.apiKey;
    let lastErr = "";
    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await requestUrl({
        url: `${this.baseUrl}/chat/completions`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${key}`,
        },
        body,
        throw: false,
      });
      const text = response.text || "";
      let data: any = null;
      try { data = JSON.parse(text); } catch { data = null; }
      if (response.status === 200 && data !== null) return data;
      const looksHtml = /^\s*</.test(text);
      lastErr = data?.error?.message || data?.message ||
        (looksHtml ? `шлюз вернул HTML (таймаут/WAF), статус ${response.status}` : text.slice(0, 200));
      lastStatus = response.status;
      if (response.status < 500) break; // no retry on 4xx
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const err = new Error(`Ошибка API: ${lastErr}`) as Error & { status?: number };
    err.status = lastStatus;
    throw err;
  }

  async complete(messages: AIMessage[]): Promise<AIResponse> {
    const data = await this.postChat(JSON.stringify({
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: this.temperature,
      max_tokens: this.maxTokens,
      stream: false,
    }));
    return {
      text: data.choices[0].message.content ?? "",
      inputTokens: data.usage?.prompt_tokens || 0,
      outputTokens: data.usage?.completion_tokens || 0,
    };
  }

  async completeTools(messages: AIMessage[], tools: ToolDef[], signal?: AbortSignal): Promise<AIToolResponse> {
    let data: any;
    try {
      data = await this.postChat(JSON.stringify({
        model: this.model,
        messages: messages.map((m) => ({
          role: m.role,
          content: m.content ?? "",
          ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
          ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
        })),
        tools: tools.map((t) => ({ type: "function", function: t })),
        tool_choice: "auto",
        temperature: this.temperature,
        max_tokens: this.maxTokens,
        stream: false,
      }), signal);
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 400 && /tool|function/i.test((e as Error).message)) {
        throw new Error("Модель не поддерживает вызов инструментов (tools). Отключите «Инструменты агента» в настройках или выберите другую модель.");
      }
      throw e;
    }
    const msg = data.choices[0].message;
    return {
      text: msg.content ?? "",
      toolCalls: (msg.tool_calls ?? []).map((tc: any): ToolCall => ({
        id: tc.id,
        name: tc.function?.name ?? "",
        arguments: tc.function?.arguments ?? "{}",
      })),
      inputTokens: data.usage?.prompt_tokens || 0,
      outputTokens: data.usage?.completion_tokens || 0,
    };
  }

// completeStream без изменений
```

Замечания:
- `requestUrl` не умеет abort — signal проверяется только до/после запроса, этого достаточно.
- 400 на `tools` не ретраится (существующее правило «no retry on 4xx») — правильно.
- Не добавлять реальный SSE-стриминг — не требуется.

## 3. src/api/factory.ts

Добавить экспорт (импорт `AIClient` уже есть; `YaGptSettings` уже импортируется как type):

```ts
export function clientSupportsTools(client: AIClient, settings: YaGptSettings): boolean {
  return (settings.provider === "qwen" || settings.provider === "provod") &&
    typeof client.completeTools === "function";
}
```

ВАЖНО: gate именно по провайдеру — Groq/OpenAI тоже используют OpenAICompatClient, но для них tools пока не включаем. `createAIClient` не менять.

## Критерии приёмки

- [ ] `npm run build` зелёный (tsc + esbuild).
- [ ] `complete()` формирует то же тело запроса, что и раньше (сравнить JSON).
- [ ] `completeTools` есть у OpenAICompatClient, optional в интерфейсе; другие клиенты не изменились.
- [ ] Парсинг: ответ с `choices[0].message.tool_calls` → массив ToolCall; `content: null` → `""`; без tool_calls → `toolCalls: []`.
- [ ] 400 с текстом про tools/function → понятная русская ошибка; прочие ошибки пробрасываются как раньше.
- [ ] `clientSupportsTools` true только для qwen/provod.
- [ ] Файлы вне списка не изменены.