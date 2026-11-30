import { Platform, requestUrl } from "obsidian";
import { AIClient, AIMessage, AIResponse, GIGACHAT_MODEL_MIGRATION } from "./types";

interface GigaChatToken {
  access_token: string;
  expires_at: number; // unix ms
}

interface HttpResult {
  status: number;
  text: string;
  json?: any;
}

// Корневой сертификат Russian Trusted Root CA (Минцифры РФ).
// Им подписаны ngw.devices.sberbank.ru и api.giga.chat, но в системных
// хранилищах Windows/Linux/Android его по умолчанию нет, поэтому requestUrl
// падает с ошибкой сертификата. На десктопе используем Node-https и
// добавляем этот CA к системным корневым сертификатам.
const RUSSIAN_TRUSTED_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIIFwjCCA6qgAwIBAgICEAAwDQYJKoZIhvcNAQELBQAwcDELMAkGA1UEBhMCUlUx
PzA9BgNVBAoMNlRoZSBNaW5pc3RyeSBvZiBEaWdpdGFsIERldmVsb3BtZW50IGFu
ZCBDb21tdW5pY2F0aW9uczEgMB4GA1UEAwwXUnVzc2lhbiBUcnVzdGVkIFJvb3Qg
Q0EwHhcNMjIwMzAxMjEwNDE1WhcNMzIwMjI3MjEwNDE1WjBwMQswCQYDVQQGEwJS
VTE/MD0GA1UECgw2VGhlIE1pbmlzdHJ5IG9mIERpZ2l0YWwgRGV2ZWxvcG1lbnQg
YW5kIENvbW11bmljYXRpb25zMSAwHgYDVQQDDBdSdXNzaWFuIFRydXN0ZWQgUm9v
dCBDQTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAMfFOZ8pUAL3+r2n
qqE0Zp52selXsKGFYoG0GM5bwz1bSFtCt+AZQMhkWQheI3poZAToYJu69pHLKS6Q
XBiwBC1cvzYmUYKMYZC7jE5YhEU2bSL0mX7NaMxMDmH2/NwuOVRj8OImVa5s1F4U
zn4Kv3PFlDBjjSjXKVY9kmjUBsXQrIHeaqmUIsPIlNWUnimXS0I0abExqkbdrXbX
YwCOXhOO2pDUx3ckmJlCMUGacUTnylyQW2VsJIyIGA8V0xzdaeUXg0VZ6ZmNUr5Y
Ber/EAOLPb8NYpsAhJe2mXjMB/J9HNsoFMBFJ0lLOT/+dQvjbdRZoOT8eqJpWnVD
U+QL/qEZnz57N88OWM3rabJkRNdU/Z7x5SFIM9FrqtN8xewsiBWBI0K6XFuOBOTD
4V08o4TzJ8+Ccq5XlCUW2L48pZNCYuBDfBh7FxkB7qDgGDiaftEkZZfApRg2E+M9
G8wkNKTPLDc4wH0FDTijhgxR3Y4PiS1HL2Zhw7bD3CbslmEGgfnnZojNkJtcLeBH
BLa52/dSwNU4WWLubaYSiAmA9IUMX1/RpfpxOxd4Ykmhz97oFbUaDJFipIggx5sX
ePAlkTdWnv+RWBxlJwMQ25oEHmRguNYf4Zr/Rxr9cS93Y+mdXIZaBEE0KS2iLRqa
OiWBki9IMQU4phqPOBAaG7A+eP8PAgMBAAGjZjBkMB0GA1UdDgQWBBTh0YHlzlpf
BKrS6badZrHF+qwshzAfBgNVHSMEGDAWgBTh0YHlzlpfBKrS6badZrHF+qwshzAS
BgNVHRMBAf8ECDAGAQH/AgEEMA4GA1UdDwEB/wQEAwIBhjANBgkqhkiG9w0BAQsF
AAOCAgEAALIY1wkilt/urfEVM5vKzr6utOeDWCUczmWX/RX4ljpRdgF+5fAIS4vH
tmXkqpSCOVeWUrJV9QvZn6L227ZwuE15cWi8DCDal3Ue90WgAJJZMfTshN4OI8cq
W9E4EG9wglbEtMnObHlms8F3CHmrw3k6KmUkWGoa+/ENmcVl68u/cMRl1JbW2bM+
/3A+SAg2c6iPDlehczKx2oa95QW0SkPPWGuNA/CE8CpyANIhu9XFrj3RQ3EqeRcS
AQQod1RNuHpfETLU/A2gMmvn/w/sx7TB3W5BPs6rprOA37tutPq9u6FTZOcG1Oqj
C/B7yTqgI7rbyvox7DEXoX7rIiEqyNNUguTk/u3SZ4VXE2kmxdmSh3TQvybfbnXV
4JbCZVaqiZraqc7oZMnRoWrXRG3ztbnbes/9qhRGI7PqXqeKJBztxRTEVj8ONs1d
WN5szTwaPIvhkhO3CO5ErU2rVdUr89wKpNXbBODFKRtgxUT70YpmJ46VVaqdAhOZ
D9EUUn4YaeLaS8AjSF/h7UkjOibNc4qVDiPP+rkehFWM66PVnP1Msh93tc+taIfC
EYVMxjh8zNbFuoc7fzvvrFILLe7ifvEIUqSVIC/AzplM/Jxw7buXFeGP1qVCBEHq
391d/9RAfaZ12zkwFsl+IKwE/OZxW8AHa9i1p4GO0YSNuczzEm4=
-----END CERTIFICATE-----`;

export class GigaChatClient implements AIClient {
  private authKey: string; // base64(client_id:secret) from Sber cabinet
  private model: string;
  private temperature: number;
  private maxTokens: number;
  private cachedToken: GigaChatToken | null = null;

  private static readonly AUTH_URL = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
  private static readonly API_URL = "https://api.giga.chat/v1/chat/completions";

  constructor(opts: {
    authKey: string;
    model: string;
    temperature: number;
    maxTokens: number;
  }) {
    this.authKey = opts.authKey;
    this.model = GIGACHAT_MODEL_MIGRATION[opts.model] ?? opts.model;
    this.temperature = opts.temperature;
    this.maxTokens = opts.maxTokens;
  }

  private generateUUID(): string {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  /**
   * На десктопе запрос через Node-https с добавленным CA Минцифры,
   * на мобильных — через requestUrl (единственный доступный транспорт).
   */
  private async httpRequest(
    url: string,
    method: "GET" | "POST",
    headers: Record<string, string>,
    body?: string
  ): Promise<HttpResult> {
    if (Platform.isDesktop) {
      return this.nodeRequest(url, method, headers, body);
    }
    const r = await requestUrl({ url, method, headers, body, throw: false });
    let json: any;
    try { json = r.json; } catch { json = undefined; }
    return { status: r.status, text: r.text, json };
  }

  private nodeRequest(
    url: string,
    method: string,
    headers: Record<string, string>,
    body?: string
  ): Promise<HttpResult> {
    return new Promise((resolve, reject) => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const https = require("https");
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const tls = require("tls");
        const parsed = new URL(url);
        const req = https.request(
          {
            hostname: parsed.hostname,
            port: parsed.port || 443,
            path: parsed.pathname + parsed.search,
            method,
            headers,
            ca: [...tls.rootCertificates, RUSSIAN_TRUSTED_ROOT_CA],
          },
          (res: any) => {
            let data = "";
            res.setEncoding("utf8");
            res.on("data", (chunk: string) => (data += chunk));
            res.on("end", () => {
              let json: any;
              try { json = JSON.parse(data); } catch { json = undefined; }
              resolve({ status: res.statusCode ?? 0, text: data, json });
            });
          }
        );
        req.on("error", reject);
        if (body) req.write(body);
        req.end();
      } catch (e) {
        reject(e);
      }
    });
  }

  private static normalizeExpiry(expires_at: number): number {
    // API возвращало expires_at и в секундах, и в миллисекундах
    return expires_at < 1e12 ? expires_at * 1000 : expires_at;
  }

  private async getToken(): Promise<string> {
    // Reuse token if still valid (5 min buffer)
    if (this.cachedToken && this.cachedToken.expires_at > Date.now() + 300_000) {
      return this.cachedToken.access_token;
    }

    const response = await this.httpRequest(
      GigaChatClient.AUTH_URL,
      "POST",
      {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        Authorization: `Basic ${this.authKey}`,
        RqUID: this.generateUUID(),
      },
      "scope=GIGACHAT_API_PERS"
    );

    if (response.status !== 200) {
      const msg = response.json?.message || response.text || String(response.status);
      throw new Error(`GigaChat auth error (${response.status}): ${msg}`);
    }

    const data = response.json;
    this.cachedToken = {
      access_token: String(data.access_token).trim(),
      expires_at: GigaChatClient.normalizeExpiry(Number(data.expires_at)),
    };
    return this.cachedToken.access_token;
  }

  async complete(messages: AIMessage[]): Promise<AIResponse> {
    if (!this.authKey) throw new Error("GigaChat: Authorization Key не задан.");

    let response: HttpResult;
    try {
      const token = await this.getToken();
      response = await this.httpRequest(
        GigaChatClient.API_URL,
        "POST",
        {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        JSON.stringify({
          model: this.model,
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          temperature: this.temperature,
          max_tokens: this.maxTokens,
          stream: false,
        })
      );
    } catch (e) {
      throw new Error(this.hintCertificateError(e));
    }

    if (response.status !== 200) {
      const msg = response.json?.message || response.text || String(response.status);
      throw new Error(`GigaChat API error (${response.status}): ${msg}`);
    }

    const data = response.json;
    return {
      text: data.choices[0].message.content,
      inputTokens: data.usage?.prompt_tokens || 0,
      outputTokens: data.usage?.completion_tokens || 0,
    };
  }

  async *completeStream(messages: AIMessage[]): AsyncGenerator<string> {
    const result = await this.complete(messages);
    yield result.text;
  }

  private hintCertificateError(e: any): string {
    const msg = e instanceof Error ? e.message : String(e);
    const isCertIssue = /ssl|cert|certificate|unreachable|trust/i.test(msg);
    if (isCertIssue && Platform.isMobile) {
      return (
        `${msg}\n\nВозможная причина: сертификаты GigaChat выпущены Минцифры (Russian Trusted Root CA) ` +
        `и не доверяются системой. Установите корневой сертификат Минцифры в хранилище доверенных ` +
        `сертификатов устройства (на Android приложения по умолчанию не используют пользовательские CA — ` +
        `может потребоваться системная установка).`
      );
    }
    return msg;
  }
}
