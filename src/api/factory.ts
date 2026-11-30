import { AIClient, PROVOD_BASE_URL, ProvodEntry } from "./types";
import { YandexAIClient } from "./YandexAI";
import { OpenAICompatClient } from "./OpenAICompatClient";
import { AnthropicClient } from "./AnthropicClient";
import { GigaChatClient } from "./GigaChatClient";
import type { YaGptSettings } from "../settings";

export function getActiveProvodEntry(settings: YaGptSettings): ProvodEntry | null {
  const entries = settings.provodEntries ?? [];
  return entries.find((e) => e.id === settings.provodActiveId) ?? null;
}

export function createAIClient(settings: YaGptSettings): AIClient {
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
