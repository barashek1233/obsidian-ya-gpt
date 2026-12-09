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
