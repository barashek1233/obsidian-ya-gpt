import { App, Modal, Notice, Platform, PluginSettingTab, Setting, requestUrl } from "obsidian";
import type YaGptPlugin from "./main";
import { YANDEX_MODELS } from "./api/YandexAI";
import { GROQ_MODELS, OPENAI_MODELS, ANTHROPIC_MODELS, GIGACHAT_MODELS, AIProvider, PROVIDER_NAMES, PROVOD_BASE_URL, ProvodEntry } from "./api/types";
import { createAIClient } from "./api/factory";
import { qwenDeviceStart, qwenExchangeOnce, qwenFetchProfileAndModels, qwenFetchModels, qwenLoad, qwenLogout, qwenStore, qwenAuthorizeUrl, QwenDevice } from "./api/qwenAuth";
import { getT } from "./i18n";

export interface YaGptSettings {
  // Provider selection
  provider: AIProvider;
  // Yandex
  apiKey: string;
  folderId: string;
  modelId: string;
  // Groq
  groqApiKey: string;
  groqModel: string;
  // OpenAI
  openaiApiKey: string;
  openaiModel: string;
  openaiBaseUrl: string;
  // Anthropic
  anthropicApiKey: string;
  anthropicModel: string;
  // GigaChat
  gigachatAuthKey: string;
  gigachatModel: string;
  // Provod
  provodEntries: ProvodEntry[];
  provodActiveId: string;
  // Qwen (подписка)
  qwenModel: string;
  // Common
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  streamResponse: boolean;
  // Vault
  vaultSearchEnabled: boolean;
  vaultSearchResults: number;
  // Agent tools
  toolsEnabled: boolean;
  confirmReads: boolean;
  confirmWrites: boolean;
  maxToolIterations: number;
  // History
  saveHistory: boolean;
  maxHistoryLength: number;
  showTokenCount: boolean;
}

export const DEFAULT_SETTINGS: YaGptSettings = {
  provider: "yandex",
  apiKey: "",
  folderId: "",
  modelId: "yandexgpt",
  groqApiKey: "",
  groqModel: "llama-3.3-70b-versatile",
  openaiApiKey: "",
  openaiModel: "gpt-4o-mini",
  openaiBaseUrl: "https://api.openai.com/v1",
  anthropicApiKey: "",
  anthropicModel: "claude-sonnet-4-6",
  gigachatAuthKey: "",
  gigachatModel: "GigaChat-2",
  provodEntries: [],
  provodActiveId: "",
  qwenModel: "qwen3.8-max",
  temperature: 0.6,
  maxTokens: 2000,
  systemPrompt: "Ты умный и полезный ассистент. Отвечай на русском языке, если не сказано иначе. Будь точным, структурированным и помогай пользователю эффективно работать с заметками.",
  streamResponse: false,
  vaultSearchEnabled: false,
  vaultSearchResults: 5,
  toolsEnabled: false,
  confirmReads: false,
  confirmWrites: true,
  maxToolIterations: 8,
  saveHistory: true,
  maxHistoryLength: 20,
  showTokenCount: true,
};

export class YaGptSettingTab extends PluginSettingTab {
  plugin: YaGptPlugin;

  constructor(app: App, plugin: YaGptPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    const t = getT();
    containerEl.empty();
    containerEl.addClass("yagpt-settings-container");

    const header = containerEl.createDiv("yagpt-settings-header");
    new Setting(header).setName(t.settingsTitle).setHeading();
    header.createEl("p", { text: t.settingsSubtitle, cls: "yagpt-settings-subtitle" });

    this.addSection(containerEl, t.sectionProvider);

    new Setting(containerEl)
      .setName(t.settingProvider)
      .setDesc(t.settingProviderDesc)
      .addDropdown((drop) => {
        for (const [id, name] of Object.entries(PROVIDER_NAMES)) {
          drop.addOption(id, name);
        }
        drop.setValue(this.plugin.settings.provider);
        drop.onChange(async (value) => {
          this.plugin.settings.provider = value as AIProvider;
          await this.plugin.saveSettings();
          this.display();
        });
      });

    // Render provider-specific settings
    switch (this.plugin.settings.provider) {
      case "yandex":    this.renderYandexSettings(containerEl); break;
      case "groq":      this.renderGroqSettings(containerEl); break;
      case "openai":    this.renderOpenAISettings(containerEl); break;
      case "anthropic": this.renderAnthropicSettings(containerEl); break;
      case "gigachat":  this.renderGigaChatSettings(containerEl); break;
      case "provod":    this.renderProvodSettings(containerEl); break;
      case "qwen":      this.renderQwenSettings(containerEl); break;
    }

    // Common settings
    this.addSection(containerEl, t.sectionGeneration);
    new Setting(containerEl).setName(t.settingTemperature).setDesc(t.settingTemperatureDesc)
      .addSlider((s) => s.setLimits(0, 1, 0.05).setValue(this.plugin.settings.temperature).setDynamicTooltip()
        .onChange(async (v) => { this.plugin.settings.temperature = v; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingMaxTokens)
      .addSlider((s) => s.setLimits(100, 8000, 100).setValue(this.plugin.settings.maxTokens).setDynamicTooltip()
        .onChange(async (v) => { this.plugin.settings.maxTokens = v; await this.plugin.saveSettings(); }));

    this.addSection(containerEl, t.sectionPrompt);
    new Setting(containerEl).setName(t.settingSystemPrompt).setDesc(t.settingSystemPromptDesc)
      .addTextArea((text) => {
        text.setValue(this.plugin.settings.systemPrompt)
          .onChange(async (v) => { this.plugin.settings.systemPrompt = v; await this.plugin.saveSettings(); });
        text.inputEl.rows = 5;
        text.inputEl.setCssProps({ width: "100%", resize: "vertical" });
      });

    this.addSection(containerEl, t.sectionVault);
    new Setting(containerEl).setName(t.settingVaultSearch).setDesc(t.settingVaultSearchDesc)
      .addToggle((tg) => tg.setValue(this.plugin.settings.vaultSearchEnabled)
        .onChange(async (v) => { this.plugin.settings.vaultSearchEnabled = v; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingVaultResults)
      .addSlider((s) => s.setLimits(1, 20, 1).setValue(this.plugin.settings.vaultSearchResults).setDynamicTooltip()
        .onChange(async (v) => { this.plugin.settings.vaultSearchResults = v; await this.plugin.saveSettings(); }));

    this.addSection(containerEl, t.sectionTools);
    containerEl.createDiv("yagpt-settings-info").createEl("p", { text: t.toolsInfo });
    if (this.plugin.settings.provider !== "qwen" && this.plugin.settings.provider !== "provod") {
      containerEl.createDiv("yagpt-settings-info").createEl("p", { text: t.toolsProviderHint });
    }
    new Setting(containerEl).setName(t.settingToolsEnabled).setDesc(t.settingToolsEnabledDesc)
      .addToggle((tg) => tg.setValue(this.plugin.settings.toolsEnabled)
        .onChange(async (v) => { this.plugin.settings.toolsEnabled = v; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingConfirmReads).setDesc(t.settingConfirmReadsDesc)
      .addToggle((tg) => tg.setValue(this.plugin.settings.confirmReads)
        .onChange(async (v) => { this.plugin.settings.confirmReads = v; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingConfirmWrites).setDesc(t.settingConfirmWritesDesc)
      .addToggle((tg) => tg.setValue(this.plugin.settings.confirmWrites)
        .onChange(async (v) => { this.plugin.settings.confirmWrites = v; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingMaxToolIterations).setDesc(t.settingMaxToolIterationsDesc)
      .addSlider((s) => s.setLimits(1, 20, 1).setValue(this.plugin.settings.maxToolIterations).setDynamicTooltip()
        .onChange(async (v) => { this.plugin.settings.maxToolIterations = v; await this.plugin.saveSettings(); }));

    this.addSection(containerEl, t.sectionHistory);
    new Setting(containerEl).setName(t.settingHistory)
      .addToggle((tg) => tg.setValue(this.plugin.settings.saveHistory)
        .onChange(async (v) => { this.plugin.settings.saveHistory = v; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingHistoryLength).setDesc(t.settingHistoryLengthDesc)
      .addSlider((s) => s.setLimits(2, 50, 2).setValue(this.plugin.settings.maxHistoryLength).setDynamicTooltip()
        .onChange(async (v) => { this.plugin.settings.maxHistoryLength = v; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingTokens)
      .addToggle((tg) => tg.setValue(this.plugin.settings.showTokenCount)
        .onChange(async (v) => { this.plugin.settings.showTokenCount = v; await this.plugin.saveSettings(); }));
  }

  private renderYandexSettings(containerEl: HTMLElement): void {
    const t = getT();
    this.addSection(containerEl, t.sectionYandex);
    containerEl.createDiv("yagpt-settings-info").createEl("p", { text: t.yandexInfo });
    new Setting(containerEl).setName(t.settingApiKey).addText((tx) => {
      tx.setPlaceholder("").setValue(this.plugin.settings.apiKey)
        .onChange(async (v) => { this.plugin.settings.apiKey = v.trim(); await this.plugin.saveSettings(); });
      tx.inputEl.type = "password";
    }).addButton((b) => b.setButtonText(t.btnTest).onClick(async () => {
      b.setButtonText(t.btnTesting); b.setDisabled(true);
      try {
        await createAIClient(this.plugin.settings, this.app).complete([{ role: "user", content: "Hi" }]);
        new Notice(t.testSuccess("Yandex"));
      } catch (e) { new Notice(`❌ ${e.message}`); }
      finally { b.setButtonText(t.btnTest); b.setDisabled(false); }
    }));
    new Setting(containerEl).setName(t.settingFolderId).setDesc(t.settingFolderIdDesc)
      .addText((tx) => tx.setPlaceholder("").setValue(this.plugin.settings.folderId)
        .onChange(async (v) => { this.plugin.settings.folderId = v.trim(); await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName(t.settingModel).addDropdown((d) => {
      for (const m of YANDEX_MODELS) d.addOption(m.id, m.name);
      d.setValue(this.plugin.settings.modelId)
        .onChange(async (v) => { this.plugin.settings.modelId = v; await this.plugin.saveSettings(); });
    });
  }

  private renderGroqSettings(containerEl: HTMLElement): void {
    const t = getT();
    this.addSection(containerEl, t.sectionGroq);
    const info = containerEl.createDiv("yagpt-settings-info");
    info.createEl("p", { text: t.groqInfo });
    info.createEl("p").createEl("a", { text: t.groqLink, href: "https://console.groq.com", attr: { target: "_blank" } });
    const steps = info.createEl("ol", { cls: "yagpt-settings-steps" });
    [t.groqStep1, t.groqStep2, t.groqStep3, t.groqStep4].forEach((s) => steps.createEl("li", { text: s }));
    new Setting(containerEl).setName(t.settingApiKey).addText((tx) => {
      tx.setPlaceholder("").setValue(this.plugin.settings.groqApiKey)
        .onChange(async (v) => { this.plugin.settings.groqApiKey = v.trim(); await this.plugin.saveSettings(); });
      tx.inputEl.type = "password";
    }).addButton((b) => b.setButtonText(t.btnTest).onClick(async () => {
      b.setButtonText(t.btnTesting); b.setDisabled(true);
      try {
        await createAIClient(this.plugin.settings, this.app).complete([{ role: "user", content: "Hi" }]);
        new Notice(t.testSuccess("Groq"));
      } catch (e) { new Notice(`❌ ${e.message}`); }
      finally { b.setButtonText(t.btnTest); b.setDisabled(false); }
    }));
    new Setting(containerEl).setName(t.settingModel).addDropdown((d) => {
      for (const m of GROQ_MODELS) d.addOption(m.id, m.name);
      d.setValue(this.plugin.settings.groqModel)
        .onChange(async (v) => { this.plugin.settings.groqModel = v; await this.plugin.saveSettings(); });
    });
  }

  private renderOpenAISettings(containerEl: HTMLElement): void {
    const t = getT();
    this.addSection(containerEl, t.sectionOpenAI);
    containerEl.createDiv("yagpt-settings-info").createEl("p")
      .createEl("a", { text: t.openaiLink, href: "https://platform.openai.com/api-keys", attr: { target: "_blank" } });
    new Setting(containerEl).setName(t.settingApiKey).addText((tx) => {
      tx.setPlaceholder("").setValue(this.plugin.settings.openaiApiKey)
        .onChange(async (v) => { this.plugin.settings.openaiApiKey = v.trim(); await this.plugin.saveSettings(); });
      tx.inputEl.type = "password";
    }).addButton((b) => b.setButtonText(t.btnTest).onClick(async () => {
      b.setButtonText(t.btnTesting); b.setDisabled(true);
      try {
        await createAIClient(this.plugin.settings, this.app).complete([{ role: "user", content: "Hi" }]);
        new Notice(t.testSuccess("OpenAI"));
      } catch (e) { new Notice(`❌ ${e.message}`); }
      finally { b.setButtonText(t.btnTest); b.setDisabled(false); }
    }));
    new Setting(containerEl).setName(t.settingModel).addDropdown((d) => {
      for (const m of OPENAI_MODELS) d.addOption(m.id, m.name);
      d.setValue(this.plugin.settings.openaiModel)
        .onChange(async (v) => { this.plugin.settings.openaiModel = v; await this.plugin.saveSettings(); });
    });
    new Setting(containerEl).setName(t.settingBaseUrl).setDesc(t.settingBaseUrlDesc)
      .addText((tx) => tx.setValue(this.plugin.settings.openaiBaseUrl)
        .onChange(async (v) => { this.plugin.settings.openaiBaseUrl = v.trim(); await this.plugin.saveSettings(); }));
  }

  private renderAnthropicSettings(containerEl: HTMLElement): void {
    const t = getT();
    this.addSection(containerEl, t.sectionAnthropic);
    containerEl.createDiv("yagpt-settings-info").createEl("p")
      .createEl("a", { text: t.anthropicLink, href: "https://console.anthropic.com", attr: { target: "_blank" } });
    new Setting(containerEl).setName(t.settingApiKey).addText((tx) => {
      tx.setPlaceholder("").setValue(this.plugin.settings.anthropicApiKey)
        .onChange(async (v) => { this.plugin.settings.anthropicApiKey = v.trim(); await this.plugin.saveSettings(); });
      tx.inputEl.type = "password";
    }).addButton((b) => b.setButtonText(t.btnTest).onClick(async () => {
      b.setButtonText(t.btnTesting); b.setDisabled(true);
      try {
        await createAIClient(this.plugin.settings, this.app).complete([{ role: "user", content: "Hi" }]);
        new Notice(t.testSuccess("Anthropic"));
      } catch (e) { new Notice(`❌ ${e.message}`); }
      finally { b.setButtonText(t.btnTest); b.setDisabled(false); }
    }));
    new Setting(containerEl).setName(t.settingModel).addDropdown((d) => {
      for (const m of ANTHROPIC_MODELS) d.addOption(m.id, m.name);
      d.setValue(this.plugin.settings.anthropicModel)
        .onChange(async (v) => { this.plugin.settings.anthropicModel = v; await this.plugin.saveSettings(); });
    });
  }

  private renderGigaChatSettings(containerEl: HTMLElement): void {
    const t = getT();
    this.addSection(containerEl, t.sectionGigaChat);
    const info = containerEl.createDiv("yagpt-settings-info");
    info.createEl("p", { text: t.gigachatInfo });
    info.createEl("p").createEl("a", {
      text: t.gigachatLink,
      href: "https://developers.sber.ru/portal/products/gigachat-api",
      attr: { target: "_blank" },
    });
    const steps = info.createEl("ol", { cls: "yagpt-settings-steps" });
    [t.gigachatStep1, t.gigachatStep2, t.gigachatStep3, t.gigachatStep4].forEach((s) =>
      steps.createEl("li", { text: s })
    );

    new Setting(containerEl).setName(t.gigachatAuthKeyLabel).setDesc(t.gigachatAuthKeyDesc)
      .addText((tx) => {
        tx.setPlaceholder("").setValue(this.plugin.settings.gigachatAuthKey)
          .onChange(async (v) => { this.plugin.settings.gigachatAuthKey = v.trim(); await this.plugin.saveSettings(); });
        tx.inputEl.type = "password";
      }).addButton((b) => b.setButtonText(t.btnTest).onClick(async () => {
        b.setButtonText(t.btnTesting); b.setDisabled(true);
        try {
          await createAIClient(this.plugin.settings, this.app).complete([{ role: "user", content: "Привет" }]);
          new Notice(t.testSuccess("GigaChat"));
        } catch (e) { new Notice(`❌ ${e.message}`); }
        finally { b.setButtonText(t.btnTest); b.setDisabled(false); }
      }));

    new Setting(containerEl).setName(t.settingModel).addDropdown((d) => {
      for (const m of GIGACHAT_MODELS) d.addOption(m.id, m.name);
      d.setValue(this.plugin.settings.gigachatModel)
        .onChange(async (v) => { this.plugin.settings.gigachatModel = v; await this.plugin.saveSettings(); });
    });
  }

  private renderProvodSettings(containerEl: HTMLElement): void {
    const t = getT();
    this.addSection(containerEl, t.sectionProvod);
    const info = containerEl.createDiv("yagpt-settings-info");
    info.createEl("p", { text: t.provodInfo });
    info.createEl("p").createEl("a", {
      text: t.provodLink,
      href: "https://app.provod.ai/api-keys",
      attr: { target: "_blank" },
    });

    const entries = this.plugin.settings.provodEntries;

    if (entries.length > 0) {
      new Setting(containerEl).setName(t.provodActiveModel).setDesc(t.provodActiveModelDesc)
        .addDropdown((d) => {
          for (const e of entries) d.addOption(e.id, this.provodEntryLabel(e));
          let active = this.plugin.settings.provodActiveId;
          if (!entries.some((e) => e.id === active)) active = entries[0].id;
          if (active !== this.plugin.settings.provodActiveId) {
            this.plugin.settings.provodActiveId = active;
            void this.plugin.saveSettings();
          }
          d.setValue(active);
          d.onChange(async (v) => {
            this.plugin.settings.provodActiveId = v;
            await this.plugin.saveSettings();
          });
        });
    } else {
      containerEl.createDiv("yagpt-settings-info").createEl("p", { text: t.provodEmpty });
    }

    for (const entry of entries) {
      const s = new Setting(containerEl)
        .setName(this.provodEntryLabel(entry))
        .setDesc(entry.apiKey ? t.provodKeyMask(entry.apiKey.slice(0, 7)) : "");

      s.addText((tx) => {
        tx.setPlaceholder(t.provodNamePlaceholder).setValue(entry.name)
          .onChange(async (v) => { entry.name = v.trim(); await this.plugin.saveSettings(); });
        tx.inputEl.setCssProps({ width: "90px" });
      });

      const cache = entry.modelsCache ?? [];
      if (cache.length > 0) {
        s.addDropdown((d) => {
          for (const id of cache) d.addOption(id, id);
          if (entry.model && !cache.includes(entry.model)) d.addOption(entry.model, entry.model);
          d.setValue(entry.model);
          d.onChange(async (v) => { entry.model = v; await this.plugin.saveSettings(); });
        });
      } else {
        s.addText((tx) => {
          tx.setPlaceholder(t.provodModelPlaceholder).setValue(entry.model)
            .onChange(async (v) => { entry.model = v.trim(); await this.plugin.saveSettings(); });
          tx.inputEl.setCssProps({ width: "150px" });
        });
      }

      s.addText((tx) => {
        tx.setPlaceholder(t.provodKeyPlaceholder).setValue(entry.apiKey)
          .onChange(async (v) => { entry.apiKey = v.trim(); await this.plugin.saveSettings(); });
        tx.inputEl.type = "password";
        tx.inputEl.setCssProps({ width: "130px" });
      });

      s.addButton((b) => b.setButtonText(t.btnTest).onClick(async () => {
        if (!entry.apiKey) { new Notice(`❌ ${t.provodKeyNotSet}`); return; }
        b.setButtonText(t.btnTesting); b.setDisabled(true);
        try {
          const r = await requestUrl({
            url: `${PROVOD_BASE_URL}/models`,
            method: "GET",
            headers: { Authorization: `Bearer ${entry.apiKey}`, Accept: "application/json" },
            throw: false,
          });
          if (r.status !== 200) {
            throw new Error(`${r.status}: ${r.json?.message || r.json?.error?.message || r.text}`);
          }
          const ids: string[] = (r.json?.data ?? [])
            .map((m: { id?: string }) => m.id)
            .filter((id): id is string => Boolean(id));
          entry.modelsCache = ids;
          if (!entry.model && ids.length > 0) entry.model = ids[0];
          await this.plugin.saveSettings();
          new Notice(t.provodModelsLoaded(ids.length));
          this.display();
        } catch (e) {
          new Notice(`❌ ${e.message}`);
        } finally {
          b.setButtonText(t.btnTest); b.setDisabled(false);
        }
      }));

      s.addButton((b) => {
        b.setIcon("trash").setTooltip(t.provodDelete).onClick(async () => {
          this.plugin.settings.provodEntries = entries.filter((x) => x.id !== entry.id);
          if (this.plugin.settings.provodActiveId === entry.id) {
            this.plugin.settings.provodActiveId = this.plugin.settings.provodEntries[0]?.id ?? "";
          }
          await this.plugin.saveSettings();
          this.display();
        });
      });
    }

    new Setting(containerEl).addButton((b) =>
      b.setButtonText(t.provodAddModel).setCta().onClick(async () => {
        const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        entries.push({ id, name: `${t.provodDefaultName} ${entries.length + 1}`, model: "", apiKey: "" });
        if (!this.plugin.settings.provodActiveId) this.plugin.settings.provodActiveId = id;
        await this.plugin.saveSettings();
        this.display();
      }));
  }

  private provodEntryLabel(e: ProvodEntry): string {
    return [e.name, e.model].filter(Boolean).join(" · ") || "Provod";
  }

  private renderQwenSettings(containerEl: HTMLElement): void {
    const t = getT();
    this.addSection(containerEl, t.sectionQwen);
    const info = containerEl.createDiv("yagpt-settings-info");
    info.createEl("p", { text: t.qwenInfo });

    const tokens = qwenLoad(this.app);

    if (!tokens) {
      new Setting(containerEl)
        .setName(t.qwenAccount)
        .setDesc(t.qwenNotConnected)
        .addButton((b) => b.setButtonText(t.qwenConnect).setCta().onClick(() => {
          new QwenDeviceModal(this.app, async (tk) => {
            qwenStore(this.app, tk);
            new Notice(t.qwenConnected(tk.email || tk.name || ""));
            if (this.plugin.settings.provider !== "qwen") {
              this.plugin.settings.provider = "qwen";
            }
            if (!tk.models?.length || !tk.models.includes(this.plugin.settings.qwenModel)) {
              if (tk.models?.length) this.plugin.settings.qwenModel = tk.models[0];
            }
            await this.plugin.saveSettings();
            this.display();
          }).open();
        }));
      return;
    }

    const exp = new Date(tokens.expiry).toLocaleString();
    new Setting(containerEl)
      .setName(t.qwenAccount)
      .setDesc(`${tokens.email || tokens.name || "Qwen"}${tokens.member_type ? ` · ${tokens.member_type}` : ""} · ${t.qwenTokenUntil(exp)}`)
      .addButton((b) => b.setButtonText(t.qwenRefreshModels).onClick(async () => {
        b.setButtonText("…");
        try {
          const models = await qwenFetchModels(tokens.access_token);
          if (models.length) {
            qwenStore(this.app, { ...tokens, models });
            new Notice(t.qwenModelsLoaded(models.length));
            this.display();
          } else new Notice(t.qwenModelsNone);
        } finally { b.setButtonText(t.qwenRefreshModels); }
      }))
      .addButton((b) => b.setButtonText(t.qwenDisconnect).onClick(() => {
        qwenLogout(this.app);
        this.display();
      }));

    const modelOptions = tokens.models?.length ? tokens.models : [this.plugin.settings.qwenModel];
    new Setting(containerEl).setName(t.settingModel)
      .setDesc(t.qwenModelDesc)
      .addDropdown((d) => {
        for (const m of modelOptions) d.addOption(m, m);
        if (!modelOptions.includes(this.plugin.settings.qwenModel)) {
          d.addOption(this.plugin.settings.qwenModel, this.plugin.settings.qwenModel);
        }
        d.setValue(this.plugin.settings.qwenModel)
          .onChange(async (v) => { this.plugin.settings.qwenModel = v; await this.plugin.saveSettings(); });
      });

    new Setting(containerEl).setName(t.btnTest)
      .addButton((b) => b.setButtonText(t.btnTest).onClick(async () => {
        b.setButtonText(t.btnTesting); b.setDisabled(true);
        try {
          await createAIClient(this.plugin.settings, this.app).complete([{ role: "user", content: "Привет" }]);
          new Notice(t.testSuccess("Qwen"));
        } catch (e) { new Notice(`❌ ${e.message}`); }
        finally { b.setButtonText(t.btnTest); b.setDisabled(false); }
      }));
  }

  private addSection(container: HTMLElement, title: string): void {
    new Setting(container).setName(title).setHeading();
  }
}

class QwenDeviceModal extends Modal {
  private onDone: (tk: ReturnType<typeof qwenLoad> & object) => void;
  private cancelled = false;
  private timer: number | null = null;

  constructor(app: App, onDone: (tk: NonNullable<ReturnType<typeof qwenLoad>>) => void) {
    super(app);
    this.onDone = onDone as any;
  }

  onOpen(): void {
    const t = getT();
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: t.qwenConnect });
    const codeEl = contentEl.createEl("div", { text: t.qwenWaitingCode, cls: "yagpt-qwen-code" });
    const statusEl = contentEl.createEl("p", { text: "…" });
    const openBtn = contentEl.createEl("button", { text: t.qwenOpenBrowser, cls: "mod-cta" });
    openBtn.style.marginRight = "8px";
    const copyBtn = contentEl.createEl("button", { text: t.qwenCopyCode });
    let device: QwenDevice | null = null;

    void (async () => {
      try {
        device = await qwenDeviceStart();
        if (this.cancelled) return;
        codeEl.setText(device.user_code);
        const link = qwenAuthorizeUrl(device);
        openBtn.onclick = () => {
          if (Platform.isDesktop) {
            try {
              // eslint-disable-next-line @typescript-eslint/no-var-requires
              const { shell } = require("electron") as { shell: { openExternal: (u: string) => void } };
              shell.openExternal(link);
              return;
            } catch { /* падаем в window.open */ }
          }
          window.open(link);
        };
        const urlInput = contentEl.createEl("input", { type: "text", cls: "yagpt-qwen-url" });
        urlInput.value = link;
        urlInput.style.width = "100%";
        urlInput.style.margin = "6px 0";
        urlInput.onclick = () => urlInput.select();
        const copyUrlBtn = contentEl.createEl("button", { text: t.qwenCopyLink });
        copyUrlBtn.onclick = async () => {
          await navigator.clipboard.writeText(urlInput.value);
          copyUrlBtn.setText(t.msgCopied);
          setTimeout(() => copyUrlBtn.setText(t.qwenCopyLink), 1500);
        };
        copyBtn.onclick = () => void navigator.clipboard.writeText(device!.user_code);
        statusEl.setText(t.qwenStepsHint);
        let intervalMs = Math.max(2, device.interval || 5) * 1000;
        const deadline = Date.now() + (device.expires_in || 600) * 1000;
        const poll = async (): Promise<void> => {
          if (this.cancelled || !device) return;
          if (Date.now() > deadline) { statusEl.setText(t.qwenExpired); return; }
          const res = await qwenExchangeOnce(device.device_code);
          if (this.cancelled) return;
          if (res.status === "ok") {
            statusEl.setText(t.qwenLoadingProfile);
            const tk = await qwenFetchProfileAndModels(res.tokens);
            if (!this.cancelled) { this.close(); this.onDone(tk); }
            return;
          }
          if (res.status === "slow") intervalMs = res.interval * 1000;
          if (res.status === "error") { statusEl.setText(`${t.qwenFail}: ${res.code}`); return; }
          this.timer = window.setTimeout(poll, intervalMs);
        };
        this.timer = window.setTimeout(poll, intervalMs);
      } catch (e) {
        if (!this.cancelled) statusEl.setText(`${t.qwenFail}: ${e.message}`);
      }
    })();
  }

  onClose(): void {
    this.cancelled = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
  }
}
