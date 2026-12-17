export default {
  // Header
  pluginName: "Smart Vault Chat",
  btnNewChat: "New chat",
  btnSettings: "Settings",

  // Welcome
  welcomeSubtitle: "AI assistant in Obsidian",
  suggestionImprove: "Improve my note",
  suggestionSummarize: "Make a brief summary",
  suggestionKeyIdeas: "Find key ideas",
  suggestionTranslate: "Translate to Russian",

  // Input
  inputPlaceholder: "Ask AI something...",
  inputHint: "Enter — send · Shift+Enter — new line",
  btnSend: "Send",
  btnStop: "Stop generation",
  btnAttach: "Attach file",
  attachPlaceholder: "Choose a file for context (Esc to close)",
  attachRemove: "Remove file",
  attachedFilesPrompt: "⚠️ Below are files the user explicitly attached to this message. Use their content as context in your answer.",

  // Messages
  msgCopy: "Copy",
  msgInsert: "Insert into note",
  msgCopied: "✅ Copied",
  msgInserted: "✅ Inserted into note",
  msgCopiedFallback: "📋 Copied to clipboard (no note open)",

  // Replace bar
  replaceWillReplace: "Will replace:",
  replaceBtnConfirm: "Replace in note",
  replaceBtnDismiss: "Dismiss",
  replaceSuccess: "✅ Text replaced in note",

  // Vault
  vaultLoaded: (n: number) => `📂 Notes loaded: ${n}`,
  vaultEmpty: "📂 Vault is empty",

  // Status
  statusSearching: "🔍 Searching notes...",
  statusTokens: (i: number, o: number) => `🔢 Tokens: ${i} in · ${o} out · ${i + o} total`,

  // Errors
  errNoApiKey: "❌ Please set an API key in plugin settings",
  errApi: (code: number, msg: string) => `API error (${code}): ${msg}`,
  errEmpty: "Empty response from API",
  errNoFolderId: "Folder ID is not set. Open plugin settings.",

  // Context menu
  ctxTranslate: "AI Chat: Translate",
  ctxShorten: "AI Chat: Shorten",
  ctxImprove: "AI Chat: Improve text",
  ctxExplain: "AI Chat: Explain",
  ctxAsk: "AI Chat: Ask...",

  // Prompts
  promptTranslate: (text: string) =>
    `Translate the following text to English (if it's already in English, translate to Russian). Return only the translation:\n\n${text}`,
  promptShorten: (text: string) =>
    `Shorten the following text, preserve the main meaning. Return only the shortened text:\n\n${text}`,
  promptImprove: (text: string) =>
    `Improve the style and readability of the following text, preserve meaning and language. Return only the improved text:\n\n${text}`,
  promptExplain: (text: string) => `Explain in simple terms:\n\n${text}`,
  promptAsk: (text: string) => `Question about this text: "${text.slice(0, 200)}"\n\n`,
  promptSummarize: (text: string) => `Please make a brief summary of the following text:\n\n${text}`,

  // Settings
  settingsTitle: "Smart Vault Chat — Settings",
  settingsSubtitle: "AI integration right in Obsidian",
  sectionProvider: "🤖 AI Provider",
  sectionGeneration: "⚙️ Generation parameters",
  sectionPrompt: "💬 System prompt",
  sectionVault: "🗄️ Vault search",
  sectionHistory: "🗂️ Chat history",

  settingProvider: "Provider",
  settingProviderDesc: "Select AI service",
  settingTemperature: "Temperature",
  settingTemperatureDesc: "Response randomness: 0 — precise, 1 — creative",
  settingMaxTokens: "Max tokens",
  settingSystemPrompt: "System prompt",
  settingSystemPromptDesc: "Instructions for AI — style and behavior",
  settingVaultSearch: "Search all notes",
  settingVaultSearchDesc: "Automatically find relevant notes and add them to context",
  settingVaultResults: "Notes in context",
  settingHistory: "Save history",
  settingHistoryLength: "History length",
  settingHistoryLengthDesc: "How many recent messages to send as context",
  settingTokens: "Show token count",

  settingApiKey: "API key",
  settingFolderId: "Folder ID",
  settingFolderIdDesc: "Yandex Cloud folder ID",
  settingModel: "Model",
  settingBaseUrl: "Base URL",
  settingBaseUrlDesc: "For compatible APIs (LM Studio, Ollama, etc.)",
  btnTest: "Test",
  btnTesting: "...",
  testSuccess: (name: string) => `✅ ${name} connected!`,

  // Sections Yandex
  sectionYandex: "🔑 Yandex AI Studio",
  yandexInfo: "Get your key at console.yandex.cloud → Service Accounts → API Keys. Folder ID is in your catalog URL.",

  // Sections Groq
  sectionGroq: "🔑 Groq — Free AI",
  groqInfo: "Groq provides free access to powerful LLM models with high speed.",
  groqLink: "→ Get a free API key at console.groq.com",
  groqStep1: "Go to console.groq.com",
  groqStep2: "Sign up (free, no card needed)",
  groqStep3: "API Keys → Create API Key",
  groqStep4: "Paste the key here",

  // Sections OpenAI
  sectionOpenAI: "🔑 OpenAI",
  openaiLink: "→ Get API key at platform.openai.com",

  // Sections Anthropic
  sectionAnthropic: "🔑 Anthropic Claude",
  anthropicLink: "→ Get API key at console.anthropic.com",

  // GigaChat
  sectionGigaChat: "🔑 GigaChat (Sber)",
  gigachatInfo: "GigaChat is a language model by Sber (Russia). Requires an authorization key from the developer portal.",
  gigachatLink: "→ Get access at developers.sber.ru/portal/products/gigachat-api",
  gigachatStep1: "Go to developers.sber.ru and sign in with Sber ID",
  gigachatStep2: "Create a project and connect GigaChat API",
  gigachatStep3: "In the Authorization Data section, copy the Authorization Key",
  gigachatStep4: "Paste the key here",
  gigachatAuthKeyLabel: "Authorization key",
  gigachatAuthKeyDesc: "Key from the authorization data section of your project at developers.sber.ru",

  // Provod
  sectionProvod: "🧭 Provod API",
  provodInfo: "Provod.ai — unified access to multiple models via an OpenAI-compatible API. Add a model with its own API key; each model+key pair gets its own chat session. The Test button validates the key and loads the list of available models.",
  provodLink: "→ Create an API key at app.provod.ai/api-keys",
  provodEmpty: "The list is empty — click “Add model”.",
  provodActiveModel: "Active model",
  provodActiveModelDesc: "Used in chat. Each model's history is stored separately and switches along with it.",
  provodAddModel: "Add model",
  provodDefaultName: "Model",
  provodNamePlaceholder: "Name",
  provodModelPlaceholder: "Model ID",
  provodKeyPlaceholder: "API key (sk_...)",
  provodKeyNotSet: "API key is not set",
  provodDelete: "Delete",
  provodModelsLoaded: (n: number) => `✅ Key works, models available: ${n}`,
  provodKeyMask: (p: string) => `Key: ${p}…`,

  // Qwen (subscription)
  sectionQwen: "🌏 Qwen (subscription)",
  qwenInfo: "Works with a Qwen subscription via account OAuth login (same flow as Qwen Code CLI). The token is stored on this device only. The model is picked from your subscription catalog and consumed by plan limits, not per-token money. On phones: the browser opens during connect — approve the code in your Qwen account.",
  qwenAccount: "Qwen account",
  qwenNotConnected: "Account not connected",
  qwenConnect: "Connect Qwen account",
  qwenDisconnect: "Disconnect",
  qwenRefreshModels: "Refresh models",
  qwenModelsLoaded: (n: number) => `Models loaded: ${n}`,
  qwenModelsNone: "Could not fetch model list",
  qwenTokenUntil: (d: string) => `session until ${d}`,
  qwenWaitingCode: "Getting code…",
  qwenOpenBrowser: "Open sign-in page",
  qwenCopyLink: "Copy link",
  qwenCopyCode: "Copy code",
  qwenStepsHint: "Open the link below in your browser (button or manually: copy → paste), check the code and press Allow — this dialog closes on its own",
  qwenExpired: "Code expired — close and reopen the dialog",
  qwenLoadingProfile: "Connected! Loading profile and models…",
  qwenFail: "Connect failed",
  qwenConnected: (who: string) => `✅ Qwen connected${who ? `: ${who}` : ""}`,
  qwenModelDesc: "Models come from your subscription catalog (“Refresh models”).",

  // System prompt default
  defaultSystemPrompt: "You are a smart and helpful assistant. Answer in English by default. Be precise, structured, and help the user work effectively with their notes.",

  // Vault context prompt
  vaultContextPrompt: "⚠️ IMPORTANT: Below are real notes from the user's Obsidian Vault. You HAVE access to this data right now — it is already here in this message. NEVER say you don't have access to the notes. Each note includes creation and modification dates — use them to answer questions like \"what did I write on April 12th\". The path shows folder/name. Notes:",
  vaultDateMeta: (created: string, modified: string) => `Created: ${created} · Modified: ${modified}`,

  // Projects / multi-chat
  chatListTitle: "AI Projects",
  newProject: "New project",
  createProjectHere: "Create AI project",
  projectCreated: (n: string) => `Project “${n}” created`,
  projectName: "Project name",
  projectFolder: "Project folder",
  projectFolderDesc: "Pick an existing folder or create a new one",
  createNewFolder: "— create new folder —",
  create: "Create",
  save: "Save",
  rename: "Rename",
  delete: "Delete",
  newChat: "New chat",
  newChatTitle: "New chat",
  migratedChat: "Legacy chat",
  noProject: "No project",
  emptyChats: "No chats yet",
  projectInstructionsPrompt: (f: string) => `Project “${f}” instructions (_project.md):`,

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

  // Tool confirm modal / statuses
  toolConfirmTitle: (name: string) => `Confirm: ${name}`,
  toolConfirmApprove: "Approve",
  toolConfirmDeny: "Deny",
  toolConfirmDeleteWarning: "The file will be deleted (to trash). Cannot be undone automatically.",
  toolDeniedResult: "Denied by user. Do not repeat this call; offer an alternative or ask the user.",
  toolCancelledResult: "Cancelled by user.",
  toolStatusOk: "ok",
  toolStatusDenied: "denied",
  toolStatusError: "error",

  // Tool rendering
  toolCallsLine: (n: number) => `🔧 Tool calls: ${n}`,
  toolArgsLabel: "Arguments:",
  toolResultLabel: "Result:",

  // Agent loop
  statusToolThinking: (n: number) => `🔧 Step ${n}: thinking…`,
  toolLoopLimit: (n: number) => `Tool iteration limit reached (${n}). Stopped. Refine the task or raise the limit in settings.`,
  toolsSystemPrompt: (scope: "project" | "attachments", root: string, paths: string[]) =>
    scope === "project"
      ? `You have file tools. Sandbox root: "${root || "whole vault"}". All paths are relative, no '..'. The AI-chats folder and _project.md are protected (writes forbidden). Read a file before editing it via edit_file with an exact old_string. Never invent file contents. If a call is denied by the user, do not repeat it — offer an alternative. After completing actions, reply briefly.`
      : `You have file tools. ONLY attached files are accessible: ${paths.join(", ") || "(none)"}. Creating new files requires user confirmation; creating folders is forbidden. Never invent file contents. If a call is denied, do not repeat it — offer an alternative. After completing actions, reply briefly.`,
} as const;
