export default {
  // Header
  pluginName: "Smart Vault Chat",
  btnNewChat: "Новый чат",
  btnSettings: "Настройки",

  // Welcome
  welcomeSubtitle: "AI ассистент в Obsidian",
  suggestionImprove: "Улучши мою заметку",
  suggestionSummarize: "Сделай краткое резюме",
  suggestionKeyIdeas: "Найди ключевые идеи",
  suggestionTranslate: "Переведи на английский",

  // Input
  inputPlaceholder: "Спросите AI что-нибудь...",
  inputHint: "Enter — отправить · Shift+Enter — новая строка",
  btnSend: "Отправить",
  btnStop: "Остановить генерацию",
  btnAttach: "Прикрепить файл",
  attachPlaceholder: "Выбери файл для контекста (Esc — закрыть)",
  attachRemove: "Убрать файл",
  attachedFilesPrompt: "⚠️ Ниже файлы, которые пользователь явно прикрепил к этому сообщению. Используй их содержимое как контекст при ответе.",

  // Messages
  msgCopy: "Копировать",
  msgInsert: "Вставить в заметку",
  msgCopied: "✅ Скопировано",
  msgInserted: "✅ Вставлено в заметку",
  msgCopiedFallback: "📋 Скопировано в буфер (заметка не открыта)",

  // Replace bar
  replaceWillReplace: "Заменит:",
  replaceBtnConfirm: "Заменить в заметке",
  replaceBtnDismiss: "Не заменять",
  replaceSuccess: "✅ Текст заменён в заметке",

  // Vault
  vaultLoaded: (n: number) => `📂 Загружено заметок: ${n}`,
  vaultEmpty: "📂 Vault пуст",

  // Status
  statusSearching: "🔍 Ищу в заметках...",
  statusTokens: (i: number, o: number) => `🔢 Токены: ${i} вход · ${o} выход · ${i + o} итого`,

  // Errors
  errNoApiKey: "❌ Укажите API ключ в настройках плагина",
  errApi: (code: number, msg: string) => `Ошибка API (${code}): ${msg}`,
  errEmpty: "Пустой ответ от API",
  errNoFolderId: "Folder ID не указан. Откройте настройки плагина.",

  // Context menu
  ctxTranslate: "AI Chat: Перевести",
  ctxShorten: "AI Chat: Сократить",
  ctxImprove: "AI Chat: Улучшить текст",
  ctxExplain: "AI Chat: Объяснить",
  ctxAsk: "AI Chat: Спросить...",

  // Prompts
  promptTranslate: (text: string) =>
    `Переведи следующий текст на русский язык (если он на русском — переведи на английский). Верни только перевод:\n\n${text}`,
  promptShorten: (text: string) =>
    `Сократи следующий текст, сохрани главный смысл. Верни только сокращённый текст:\n\n${text}`,
  promptImprove: (text: string) =>
    `Улучши стиль и читабельность следующего текста, сохрани смысл и язык. Верни только улучшенный текст:\n\n${text}`,
  promptExplain: (text: string) => `Объясни простыми словами:\n\n${text}`,
  promptAsk: (text: string) => `Вопрос по тексту: "${text.slice(0, 200)}"\n\n`,
  promptSummarize: (text: string) => `Сделай краткое резюме следующего текста:\n\n${text}`,

  // Settings
  settingsTitle: "Smart Vault Chat — Настройки",
  settingsSubtitle: "Интеграция с AI прямо в Obsidian",
  sectionProvider: "🤖 AI Провайдер",
  sectionGeneration: "⚙️ Параметры генерации",
  sectionPrompt: "💬 Системный промпт",
  sectionVault: "🗄️ Поиск по Vault",
  sectionHistory: "🗂️ История чата",

  settingProvider: "Провайдер",
  settingProviderDesc: "Выберите AI сервис",
  settingTemperature: "Температура",
  settingTemperatureDesc: "Случайность ответов: 0 — точный, 1 — творческий",
  settingMaxTokens: "Максимум токенов",
  settingSystemPrompt: "Системный промпт",
  settingSystemPromptDesc: "Инструкция для AI — стиль и поведение",
  settingVaultSearch: "Поиск по всем заметкам",
  settingVaultSearchDesc: "Автоматически находить релевантные заметки и добавлять в контекст",
  settingVaultResults: "Количество заметок в контексте",
  settingHistory: "Сохранять историю",
  settingHistoryLength: "Длина истории",
  settingHistoryLengthDesc: "Сколько последних сообщений передавать в контекст",
  settingTokens: "Показывать токены",

  settingApiKey: "API ключ",
  settingFolderId: "Folder ID",
  settingFolderIdDesc: "ID каталога в Яндекс Облаке",
  settingModel: "Модель",
  settingBaseUrl: "Base URL",
  settingBaseUrlDesc: "Для совместимых API (LM Studio, Ollama и др.)",
  btnTest: "Проверить",
  btnTesting: "...",
  testSuccess: (name: string) => `✅ ${name} подключён!`,

  // Sections Yandex
  sectionYandex: "🔑 Яндекс AI Studio",
  yandexInfo: "Получите ключ на console.yandex.cloud → Сервисные аккаунты → API ключи. Folder ID — в URL вашего каталога.",

  // Sections Groq
  sectionGroq: "🔑 Groq — Бесплатный AI",
  groqInfo: "Groq предоставляет бесплатный доступ к мощным LLM моделям.",
  groqLink: "→ Получить бесплатный API ключ на console.groq.com",
  groqStep1: "Зайдите на console.groq.com",
  groqStep2: "Зарегистрируйтесь (бесплатно)",
  groqStep3: "API Keys → Create API Key",
  groqStep4: "Скопируйте ключ сюда",

  // Sections OpenAI
  sectionOpenAI: "🔑 OpenAI",
  openaiLink: "→ Получить API ключ на platform.openai.com",

  // Sections Anthropic
  sectionAnthropic: "🔑 Anthropic Claude",
  anthropicLink: "→ Получить API ключ на console.anthropic.com",

  // GigaChat
  sectionGigaChat: "🔑 GigaChat (Сбер)",
  gigachatInfo: "GigaChat — языковая модель от Сбера. Требует авторизационный ключ из личного кабинета.",
  gigachatLink: "→ Получить доступ на developers.sber.ru/portal/products/gigachat-api",
  gigachatStep1: "Зайдите на developers.sber.ru и авторизуйтесь через Сбер ID",
  gigachatStep2: "Создайте проект и подключите GigaChat API",
  gigachatStep3: "В разделе «Авторизационные данные» скопируйте Authorization Key",
  gigachatStep4: "Вставьте ключ сюда",
  gigachatAuthKeyLabel: "Authorization key",
  gigachatAuthKeyDesc: "Ключ из раздела авторизационных данных вашего проекта на developers.sber.ru",

  // Provod
  sectionProvod: "🧭 Provod API",
  provodInfo: "Provod.ai — единый доступ к разным моделям через OpenAI-совместимый API. Добавьте модель и её API-ключ; для каждой пары модель+ключ ведётся отдельная сессия чата. Кнопка «Проверить» подтверждает ключ и загружает список доступных моделей.",
  provodLink: "→ Создать API-ключ в кабинете app.provod.ai/api-keys",
  provodEmpty: "Список пуст — нажмите «Добавить модель».",
  provodActiveModel: "Активная модель",
  provodActiveModelDesc: "Используется в чате. История каждой модели хранится отдельно и переключается вместе с ней.",
  provodAddModel: "Добавить модель",
  provodDefaultName: "Модель",
  provodNamePlaceholder: "Название",
  provodModelPlaceholder: "ID модели",
  provodKeyPlaceholder: "API-ключ (sk_...)",
  provodKeyNotSet: "API-ключ не заполнен",
  provodDelete: "Удалить",
  provodModelsLoaded: (n: number) => `✅ Ключ работает, доступно моделей: ${n}`,
  provodKeyMask: (p: string) => `Ключ: ${p}…`,

  // Qwen (подписка)
  sectionQwen: "🌏 Qwen (подписка)",
  qwenInfo: "Работа по подписке Qwen через OAuth-вход аккаунта (как в Qwen Code CLI). Токен хранится только на этом устройстве. Модель выбирается из каталога подписки, списывается не деньгами, а лимитами подписки. На телефоне: при подключении откроется браузер — подтверди код в аккаунте Qwen.",
  qwenAccount: "Аккаунт Qwen",
  qwenNotConnected: "Аккаунт не подключен",
  qwenConnect: "Подключить аккаунт Qwen",
  qwenDisconnect: "Отключить",
  qwenRefreshModels: "Обновить модели",
  qwenModelsLoaded: (n: number) => `Загружено моделей: ${n}`,
  qwenModelsNone: "Список моделей не получен",
  qwenTokenUntil: (d: string) => `сессия до ${d}`,
  qwenWaitingCode: "Получение кода…",
  qwenOpenBrowser: "Открыть страницу входа",
  qwenCopyLink: "Скопировать ссылку",
  qwenCopyCode: "Копировать код",
  qwenStepsHint: "Открой ссылку ниже в браузере (кнопкой или вручную: скопировать → вставить), проверь код и нажми Разрешить — окно закроется само",
  qwenExpired: "Код истек — закрой и открой окно заново",
  qwenLoadingProfile: "Подключено! Загружаю профиль и модели…",
  qwenFail: "Не удалось подключить",
  qwenConnected: (who: string) => `✅ Qwen подключен${who ? `: ${who}` : ""}`,
  qwenModelDesc: "Модели берутся из каталога твоей подписки (кнопка «Обновить модели»).",

  // System prompt default
  defaultSystemPrompt: "Ты умный и полезный ассистент. Отвечай на русском языке, если не сказано иначе. Будь точным, структурированным и помогай пользователю эффективно работать с заметками.",

  // Vault context prompt
  vaultContextPrompt: "⚠️ ВАЖНО: Ниже предоставлены реальные заметки из Obsidian Vault пользователя. Ты ИМЕЕШЬ доступ к этим данным прямо сейчас. НИКОГДА не говори \"у меня нет доступа к вашим заметкам\". Каждая заметка содержит дату создания и изменения — используй их для ответов на вопросы типа \"что я писал 12 апреля\". Путь показывает папку/название. Заметки:",
  vaultDateMeta: (created: string, modified: string) => `Создана: ${created} · Изменена: ${modified}`,

  // Projects / multi-chat
  chatListTitle: "AI Projects",
  newProject: "Новый проект",
  createProjectHere: "Создать AI-проект",
  projectCreated: (n: string) => `Проект «${n}» создан`,
  projectName: "Название проекта",
  projectFolder: "Папка проекта",
  projectFolderDesc: "Выбери существующую папку или создай новую",
  createNewFolder: "— создать новую папку —",
  create: "Создать",
  save: "Сохранить",
  rename: "Переименовать",
  delete: "Удалить",
  newChat: "Новый чат",
  newChatTitle: "Новый чат",
  migratedChat: "Старый чат",
  noProject: "Без проекта",
  emptyChats: "Пока нет чатов",
  projectInstructionsPrompt: (f: string) => `Инструкции проекта «${f}» (файл _project.md):`,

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

  // Tool confirm modal / statuses
  toolConfirmTitle: (name: string) => `Подтвердите: ${name}`,
  toolConfirmApprove: "Разрешить",
  toolConfirmDeny: "Запретить",
  toolConfirmDeleteWarning: "Файл будет удалён (в корзину). Отменить автоматически нельзя.",
  toolDeniedResult: "Отклонено пользователем (denied by user). Не повторяйте этот вызов; предложите альтернативу или уточните у пользователя.",
  toolCancelledResult: "Отменено пользователем (cancelled).",
  toolStatusOk: "ok",
  toolStatusDenied: "отказ",
  toolStatusError: "ошибка",

  // Tool rendering
  toolCallsLine: (n: number) => `🔧 Вызов инструментов: ${n}`,
  toolArgsLabel: "Аргументы:",
  toolResultLabel: "Результат:",

  // Agent loop
  statusToolThinking: (n: number) => `🔧 Шаг ${n}: думаю…`,
  toolLoopLimit: (n: number) => `Достигнут лимит итераций инструментов (${n}). Остановлено. Уточните задачу или увеличьте лимит в настройках.`,
  toolsSystemPrompt: (scope: "project" | "attachments", root: string, paths: string[]) =>
    scope === "project"
      ? `У тебя есть инструменты для работы с файлами. Корень песочницы: «${root || "весь vault"}». Все пути — относительные, без '..'. Папка AI-chats и файл _project.md защищены (запись запрещена). Сначала читай файл, потом меняй через edit_file с точным old_string. Не выдумывай содержимое файлов. Если вызов отклонён пользователем — не повторяй его, предложи альтернативу. После завершения действий ответь кратко.`
      : `У тебя есть инструменты для работы с файлами. Доступны ТОЛЬКО прикреплённые файлы: ${paths.join(", ") || "(нет)"}. Создание новых файлов — только с подтверждения пользователя; создание папок запрещено. Не выдумывай содержимое файлов. Если вызов отклонён — не повторяй, предложи альтернативу. После завершения действий ответь кратко.`,
} as const;
