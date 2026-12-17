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

export type AIProvider = "yandex" | "groq" | "openai" | "anthropic" | "gigachat" | "provod" | "qwen";

export const PROVIDER_NAMES: Record<AIProvider, string> = {
  yandex: "Яндекс AI Studio",
  groq: "Groq (бесплатно)",
  openai: "OpenAI",
  anthropic: "Anthropic Claude",
  gigachat: "GigaChat (Сбер)",
  provod: "Provod API",
  qwen: "Qwen (подписка)",
};

export const PROVOD_BASE_URL = "https://api.provod.ai/v1";

// Одна запись = одна модель Provod + свой API-ключ; под каждую запись — своя сессия чата
export interface ProvodEntry {
  id: string;
  name: string;
  model: string;
  apiKey: string;
  modelsCache?: string[];
}

export const GIGACHAT_MODELS = [
  { id: "GigaChat-2", name: "GigaChat 2 (базовая)" },
  { id: "GigaChat-2-Pro", name: "GigaChat 2 Pro" },
  { id: "GigaChat-2-Max", name: "GigaChat 2 Max (мощная)" },
  { id: "GigaChat-3-Lightning", name: "GigaChat 3 Lightning (быстрая)" },
  { id: "GigaChat-3-Pro", name: "GigaChat 3 Pro" },
  { id: "GigaChat-3-Ultra", name: "GigaChat 3 Ultra (максимум)" },
];

// Старые названия моделей удалены из API (404 "No such model") — сопоставляем с актуальными
export const GIGACHAT_MODEL_MIGRATION: Record<string, string> = {
  "GigaChat": "GigaChat-2",
  "GigaChat-Plus": "GigaChat-2",
  "GigaChat-Pro": "GigaChat-2-Pro",
  "GigaChat-Max": "GigaChat-2-Max",
};

export const GROQ_MODELS = [
  { id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B (лучший)" },
  { id: "llama-3.1-8b-instant", name: "Llama 3.1 8B (быстрый)" },
  { id: "mixtral-8x7b-32768", name: "Mixtral 8x7B (длинный контекст)" },
  { id: "gemma2-9b-it", name: "Gemma 2 9B" },
  { id: "llama-guard-3-8b", name: "Llama Guard 3 8B" },
];

export const OPENAI_MODELS = [
  { id: "gpt-4o", name: "GPT-4o" },
  { id: "gpt-4o-mini", name: "GPT-4o mini (дешевле)" },
  { id: "gpt-4-turbo", name: "GPT-4 Turbo" },
  { id: "gpt-3.5-turbo", name: "GPT-3.5 Turbo" },
];

export const ANTHROPIC_MODELS = [
  { id: "claude-opus-4-6", name: "Claude Opus 4.6 (умнейший)" },
  { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6 (баланс)" },
  { id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5 (быстрый)" },
];
