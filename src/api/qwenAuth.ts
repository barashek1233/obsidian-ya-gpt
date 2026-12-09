import { App, requestUrl } from "obsidian";

// OAuth device flow + OpenAI-совместимый инференс подписки Qwen.
// Реализация повторяет packages/core/src/qwen/{oauth-config,subscription-oauth-client}.ts из QwenLM/qwen-code.
export const QWEN_OAUTH_BASE = "https://auth.qwen.ai/api/oauth";
export const QWEN_API_BASE = "https://api.qwen.ai/compatible-mode/v1";
export const QWEN_CLIENT_ID = "qwen-code-cli";

const LS_KEY = "ya-gpt-qwen-tokens";

export interface QwenTokens {
  access_token: string;
  refresh_token: string;
  expiry: number; // unix ms
  email?: string;
  name?: string;
  member_type?: string;
  models?: string[];
}

export interface QwenDevice {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
}

function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// qwen-code строит страницу подтверждения сам (oauth-config.ts: getQwenSubscriptionAuthorizationUrl),
// verification_uri из ответа API уводит в обычный чат.
export function qwenAuthorizeUrl(device: QwenDevice): string {
  const u = new URL("https://chat.qwen.ai/authorize");
  u.searchParams.set("user_code", device.user_code);
  u.searchParams.set("client", "cli");
  u.searchParams.set("entry", "qwen_code");
  u.searchParams.set("paywallScene", "cli");
  return u.toString();
}

function formHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
    "x-request-id": uuid(),
  };
}

export function qwenLoad(app: App): QwenTokens | null {
  try {
    const raw = app.loadLocalStorage(LS_KEY);
    return raw ? (JSON.parse(raw) as QwenTokens) : null;
  } catch {
    return null;
  }
}

export function qwenStore(app: App, t: QwenTokens): void {
  void app.saveLocalStorage(LS_KEY, JSON.stringify(t));
}

export function qwenLogout(app: App): void {
  void app.saveLocalStorage(LS_KEY, "");
}

export async function qwenDeviceStart(): Promise<QwenDevice> {
  const r = await requestUrl({
    url: `${QWEN_OAUTH_BASE}/device/code`,
    method: "POST",
    headers: formHeaders(),
    body: `client_id=${QWEN_CLIENT_ID}&scope=model%3Ainvoke%20profile%3Aread`,
    throw: false,
  });
  if (r.status !== 200) {
    throw new Error(`device/code ${r.status}: ${(r.text || "").slice(0, 150)}`);
  }
  return r.json as QwenDevice;
}

export type QwenExchangeResult =
  | { status: "pending" }
  | { status: "slow"; interval: number }
  | { status: "ok"; tokens: QwenTokens }
  | { status: "error"; code: string };

export async function qwenExchangeOnce(deviceCode: string): Promise<QwenExchangeResult> {
  const r = await requestUrl({
    url: `${QWEN_OAUTH_BASE}/token`,
    method: "POST",
    headers: formHeaders(),
    body:
      `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:device_code")}` +
      `&client_id=${QWEN_CLIENT_ID}&device_code=${encodeURIComponent(deviceCode)}`,
    throw: false,
  });
  if (r.status === 200 && r.json?.access_token) {
    const j = r.json;
    return {
      status: "ok",
      tokens: {
        access_token: j.access_token,
        refresh_token: j.refresh_token || "",
        expiry: Date.now() + (Number(j.expires_in) || 3600) * 1000,
      },
    };
  }
  let code = "";
  try { code = r.json?.error || ""; } catch { /* ignore */ }
  if (code === "authorization_pending") return { status: "pending" };
  if (code === "slow_down") return { status: "slow", interval: 10 };
  if (r.status === 429) return { status: "slow", interval: 10 };
  return { status: "error", code: code || `HTTP ${r.status}` };
}

export async function qwenFetchProfileAndModels(t: QwenTokens): Promise<QwenTokens> {
  const out = { ...t };
  try {
    const r = await requestUrl({
      url: `${QWEN_OAUTH_BASE}/userinfo`,
      headers: { Authorization: `Bearer ${out.access_token}`, Accept: "application/json" },
      throw: false,
    });
    if (r.status === 200 && r.json) {
      out.email = r.json.email;
      out.name = r.json.name;
      out.member_type = r.json.member_type;
    }
  } catch { /* best effort */ }
  const models = await qwenFetchModels(out.access_token);
  if (models.length) out.models = models;
  return out;
}

export async function qwenFetchModels(access: string): Promise<string[]> {
  try {
    const r = await requestUrl({
      url: `${QWEN_API_BASE}/models`,
      headers: { Authorization: `Bearer ${access}`, Accept: "application/json" },
      throw: false,
    });
    if (r.status !== 200) return [];
    return (r.json?.data ?? [])
      .map((m: { id?: string }) => m.id)
      .filter((id: unknown): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

async function qwenRefresh(t: QwenTokens): Promise<QwenTokens | null> {
  if (!t.refresh_token) return null;
  const r = await requestUrl({
    url: `${QWEN_OAUTH_BASE}/token`,
    method: "POST",
    headers: formHeaders(),
    body: `grant_type=refresh_token&client_id=${QWEN_CLIENT_ID}&refresh_token=${encodeURIComponent(t.refresh_token)}`,
    throw: false,
  });
  if (r.status !== 200 || !r.json?.access_token) return null;
  const j = r.json;
  return {
    ...t,
    access_token: j.access_token,
    refresh_token: j.refresh_token || t.refresh_token,
    expiry: Date.now() + (Number(j.expires_in) || 3600) * 1000,
  };
}

export async function qwenAccessToken(app: App): Promise<string> {
  const t = qwenLoad(app);
  if (!t) throw new Error("Qwen: аккаунт не подключён. Зайдите в настройки плагина.");
  if (t.expiry - Date.now() > 5 * 60_000) return t.access_token;
  const nt = await qwenRefresh(t);
  if (!nt) {
    qwenLogout(app);
    throw new Error("Qwen: сессия истекла — подключите аккаунт заново в настройках.");
  }
  qwenStore(app, nt);
  return nt.access_token;
}
