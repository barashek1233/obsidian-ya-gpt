# ТЗ 03 — Настройки инструментов

Прочитай сначала `specs/00-overview.md`. Подзадача 3 из 6 (после 02). После выполнения: `npm run build` зелёный.

## Цель

Добавить настройки агентных инструментов: master-тумблер, подтверждения чтения/записи, лимит итераций. Секция вкладки настроек + i18n. Настройки идут ДО исполнителя (ТЗ 04), чтобы тот ссылался на уже существующие поля.

## Файлы

- `src/settings.ts`
- `src/i18n/ru.ts`, `src/i18n/en.ts`

## 1. src/settings.ts — поля

В интерфейс `YaGptSettings` (после блока `// Vault`, перед `// History`) добавить:

```ts
  // Agent tools
  toolsEnabled: boolean;
  confirmReads: boolean;
  confirmWrites: boolean;
  maxToolIterations: number;
```

В `DEFAULT_SETTINGS` добавить:

```ts
  toolsEnabled: false,
  confirmReads: false,
  confirmWrites: true,
  maxToolIterations: 8,
```

Миграция не нужна: `loadSettings` в main.ts делает `Object.assign({}, DEFAULT_SETTINGS, await this.loadData())` — новые поля подтянутся сами.

## 2. src/settings.ts — секция UI

В `display()` сейчас порядок секций: Provider → Generation → Prompt → Vault → History. Блок Vault заканчивается slider'ом `settingVaultResults`, сразу за ним идёт `this.addSection(containerEl, t.sectionHistory);`.

Вставить МЕЖДУ ними новую секцию:

```ts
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
```

Паттерны скопированы с существующих тумблеров/slider'ов секции Vault — стиль не изобретать. Класс `yagpt-settings-info` уже существует (styles.css:795, используется как `containerEl.createDiv("yagpt-settings-info").createEl("p", ...)` по всему settings.ts) — новые стили не нужны.

Примечание: секция видна всегда; hint про провайдера показывается только когда provider не qwen/provod. При смене провайдера `display()` перерисовывается (существующее поведение dropdown'а) — hint обновится сам.

## 3. i18n — ключи (В ОБА файла, перед `} as const;`)

ru.ts:

```ts
  // Agent tools
  sectionTools: "Инструменты агента",
  toolsInfo: "AI получает инструменты для работы с файлами (чтение, запись, правка, поиск, удаление). В чате проекта доступ ограничен папкой проекта; в чате без проекта — только прикреплёнными файлами. Совет: при больших записях увеличьте «Макс. токенов» в разделе Генерация, иначе JSON вызова может обрезаться.",
  toolsProviderHint: "Инструменты пока работают только с провайдерами Qwen (подписка) и Provod.",
  settingToolsEnabled: "Включить инструменты",
  settingToolsEnabledDesc: "Разрешить AI вызывать инструменты для работы с файлами vault",
  settingConfirmReads: "Подтверждать чтение",
  settingConfirmReadsDesc: "Спрашивать перед каждым чтением/поиском/листингом (внутри песочницы)",
  settingConfirmWrites: "Подтверждать запись",
  settingConfirmWritesDesc: "Спрашивать перед записью, правкой, перемещением и созданием файлов. Удаление подтверждается всегда",
  settingMaxToolIterations: "Макс. итераций инструментов",
  settingMaxToolIterationsDesc: "Лимит шагов агентного цикла на одно сообщение (защита от зацикливания и расхода токенов)",
```

en.ts (те же ключи и сигнатуры):

```ts
  // Agent tools
  sectionTools: "Agent tools",
  toolsInfo: "The AI gets file tools (read, write, edit, search, delete). In a project chat access is limited to the project folder; in a non-project chat — to attached files only. Tip: raise “Max tokens” in Generation for large writes, otherwise the tool-call JSON may be cut off.",
  toolsProviderHint: "Tools currently work only with Qwen (subscription) and Provod providers.",
  settingToolsEnabled: "Enable tools",
  settingToolsEnabledDesc: "Allow the AI to call tools to work with vault files",
  settingConfirmReads: "Confirm reads",
  settingConfirmReadsDesc: "Ask before every read/search/list (inside the sandbox)",
  settingConfirmWrites: "Confirm writes",
  settingConfirmWritesDesc: "Ask before writing, editing, moving and creating files. Deletion always asks",
  settingMaxToolIterations: "Max tool iterations",
  settingMaxToolIterationsDesc: "Agent loop step limit per message (protects from loops and token spend)",
```

## Критерии приёмки

- [ ] `npm run build` зелёный (тип Translations требует совпадения ключей ru/en — если en забыт, будут undefined-строки в UI; проверить оба).
- [ ] Секция «Инструменты агента» видна между Vault и History; 3 тумблера + slider 1-20.
- [ ] Значения сохраняются в data.json и читаются после перезагрузки (saveSettings вызывается в onChange).
- [ ] Дефолты: toolsEnabled=false, confirmReads=false, confirmWrites=true, maxToolIterations=8.
- [ ] Hint про провайдера виден только при provider ≠ qwen/provod.
- [ ] Файлы вне списка не изменены.