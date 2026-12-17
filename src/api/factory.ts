import { AIClient, PROVOD_BASE_URL, ProvodEntry } from "./types";
import type { App } from "obsidian";
import { YandexAIClient } from "./YandexAI";
import { OpenAICompatClient } from "./OpenAICompatClient";
import { AnthropicClient } from "./AnthropicClient";
import { GigaChatClient } from "./GigaChatClient";
import { qwenAccessToken, QWEN_API_BASE } from "./qwenAuth";
import type { YaGptSettings } from "../settings";

export function getActiveProvodEntry(settings: YaGptSettings): ProvodEntry | null {
  const entries = settings.provodEntries ?? [];
  return entries.find((e) => e.id === settings.provodActiveId) ?? null;
}

export function clientSupportsTools(client: AIClient, settings: YaGptSettings): boolean {
  return (settings.provider === "qwen" || settings.provider === "provod") &&
    typeof client.completeTools === "function";
}

export function createAIClient(settings: YaGptSettings, app?: App): AIClient {
  switch (settings.provider) {
    case "groq":
      return new OpenAICompatClient({
        apiKey: settings.groqApiKey,
        baseUrl: "https://api.groq.com/openai/v1",
        model: settings.groqModel,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
      });

    case "openai":
      return new OpenAICompatClient({
        apiKey: settings.openaiApiKey,
        baseUrl: settings.openaiBaseUrl || "https://api.openai.com/v1",
        model: settings.openaiModel,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
      });

    case "anthropic":
      return new AnthropicClient({
        apiKey: settings.anthropicApiKey,
        model: settings.anthropicModel,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
      });

    case "gigachat":
      return new GigaChatClient({
        authKey: settings.gigachatAuthKey,
        model: settings.gigachatModel,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
      });

    case "provod": {
      const entry = getActiveProvodEntry(settings);
      if (!entry || !entry.apiKey || !entry.model) {
        throw new Error("Provod: выберите активную модель с API-ключом в настройках.");
      }
      return new OpenAICompatClient({
        apiKey: entry.apiKey,
        baseUrl: PROVOD_BASE_URL,
        model: entry.model,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
      });
    }

    case "qwen": {
      if (!app) throw new Error("Qwen: внутренняя ошибка (нет App).");
      return new OpenAICompatClient({
        apiKey: () => qwenAccessToken(app),
        baseUrl: QWEN_API_BASE,
        model: settings.qwenModel,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
      });
    }

    case "yandex":
    default:
      return new YandexAIClient({
        apiKey: settings.apiKey,
        folderId: settings.folderId,
        modelId: settings.modelId,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        systemPrompt: settings.systemPrompt,
        streamResponse: settings.streamResponse,
      });
  }
}
