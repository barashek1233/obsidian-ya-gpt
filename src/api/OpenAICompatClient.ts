import { requestUrl } from "obsidian";
import { AIClient, AIMessage, AIResponse, AIToolResponse, ToolCall, ToolDef } from "./types";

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

  async *completeStream(messages: AIMessage[]): AsyncGenerator<string> {
    // Obsidian requestUrl doesn't support streaming — fallback to full request
    const result = await this.complete(messages);
    yield result.text;
  }
}
