# ТЗ 00 — Обзор: агентные файловые инструменты для obsidian-ya-gpt

Этот документ — общий контекст для всех подзадач 01–06. Каждое ТЗ самодостаточно (содержит нужные выдержки кода), но прочитать этот обзор первым делом обязательно.

## Что строим

AI-чат внутри Obsidian (плагин `obsidian-ya-gpt`, TypeScript) должен получить инструменты для работы с файлами vault: модель вызывает tools (read_file, write_file, edit_file, list_files, search, delete_file, move_file, create_folder), плагин исполняет их через Obsidian Vault API и возвращает результаты модели, пока она не выдаст финальный текстовый ответ. Это агентный цикл (OpenAI function calling).

Провайдеры в скоупе: **Qwen (подписка) и Provod**. Оба уже используют один класс `OpenAICompatClient` (`src/api/OpenAICompatClient.ts`) — нативный OpenAI-формат `/chat/completions` с `tools`. Остальные провайдеры (yandex, gigachat, anthropic, groq, openai) НЕ трогаем: у них tools не предлагаются.

Плагин работает на десктопе (Windows/Linux/macOS) и мобильном (Android/iOS). Весь новый код — только через Obsidian API (`app.vault`, `app.fileManager`, `requestUrl`, `Modal` и т.п.). **Никаких Node API (`fs`, `child_process`, `require`) в новом коде** — на мобильном их нет.

## Жёсткие ограничения

1. `manifest.json` → `minAppVersion: "1.4.0"`. ЗАПРЕЩЕНЫ API новее: `vault.process()` (1.7.2), `vault.getFolderByPath()` (1.5.7) и т.п. Использовать: `vault.getAbstractFileByPath`, `vault.read`, `vault.cachedRead`, `vault.modify`, `vault.create`, `vault.createFolder`, `vault.trash(file, true)`, `fileManager.renameFile`, `normalizePath` (экспорт из "obsidian").
2. `vault.createFolder(path)` бросает исключение, если папка существует → создавать посегментно с `.catch(() => {})` (образец: `ensureDir` в `src/projects/ChatStore.ts`).
3. `normalizePath` НЕ нейтрализует `..` — проверка сегментов пути делается ДО нормализации (см. ТЗ 02).
4. Мобильный UI: кнопки подтверждения ≥48px высотой, сворачиваемые блоки по умолчанию свёрнуты на мобильном. Не уменьшать существующие тач-таргеты.
5. i18n: `src/i18n/ru.ts` — источник формы (тип `Translations` в `src/i18n/index.ts` строится по нему). Каждый новый ключ добавлять **И в ru.ts, И в en.ts** (одинаковые имена и сигнатуры функций). Вставлять перед закрывающим `} as const;`.
6. Не ломать существующее поведение: при выключенном `toolsEnabled` (default false) чат работает байт-в-байт как сейчас. Тело запроса `complete()` не менять.
7. Токен-экономия: обрезка результатов инструментов (read_file ≤8000 символов модели, ≤4000 в историю чата; search ≤6000 суммарно), короткие описания tools, лимит итераций цикла (default 8).
8. Комментарии в коде — минимально, только неочевидные WHY. Не добавлять docstrings-простыни.

## Модель безопасности (подтверждено пользователем)

- **Чат проекта** (файл чата лежит в `<project>/AI-chats/`): все пути инструментов ограничены папкой проекта. Выход наружу (`..`, абсолютные пути) запрещён.
- **Чат без проекта** (корневой `AI-chats/`): инструменты видят ТОЛЬКО файлы, прикреплённые пользователем к сообщению (@-меншн / скрепка). Создание новых файлов — всегда с подтверждением. Поиск/листинг — только по прикреплённым. Создание папок запрещено.
- **Защищённые пути внутри проекта**: любой сегмент `AI-chats` (истории чатов) — полностью недоступен; файл `_project.md` — только чтение (запись запрещена); любые dot-сегменты (`.obsidian`, `.trash`, `.git`, скрытые файлы) — недоступны.
- **Корневой проект**: если `_project.md` лежит в корне vault (проект с folder=""), песочница = весь vault минус защищённые пути выше.
- **Подтверждения** (настройки, ТЗ 03): `toolsEnabled` (master, default false), `confirmReads` (default false — чтение/поиск/листинг авто), `confirmWrites` (default true — запись/правка/перемещение/создание через модалку). `delete_file` — подтверждение ВСЕГДА, независимо от тумблеров. В attachments-режиме создание нового файла/перемещение на новый путь — подтверждение ВСЕГДА.
- **Отказ пользователя** → модели возвращается результат «denied by user, не повторяйте вызов» (она должна адаптироваться, а не долбиться повторно).
- **Ошибки исполнения** (файл не найден, old_string не найден и т.п.) → возвращаются модели как результат инструмента со статусом error, НЕ бросаются как исключение цикла.

## Агентный цикл (протокол)

1. Контекст собирается ОДИН раз (`buildApiMessages`), затем цикл: `completeTools(messages, TOOL_DEFS)` → если в ответе есть `tool_calls`: добавить в локальный массив wire-сообщение assistant с `tool_calls`, исполнить вызовы последовательно, на каждый добавить wire-сообщение `{role:"tool", tool_call_id, content}` → повтор. Если `tool_calls` пуст → финальный текст, цикл завершён.
2. Каждому `tool_calls[i].id` ОБЯЗАТЕЛЬНО должен соответствовать ответ `role:"tool"` — иначе следующий запрос даст 400. При отмене (abort) посреди последовательности всем оставшимся id добавить синтетический результат «cancelled».
3. Срез истории (`maxHistoryLength`) может разрезать пару assistant(tool_calls)→tool-результаты → обязательная санитизация (ТЗ 05).
4. `content: null` в ответах с tool_calls — нормализовать в `""`.
5. Отмена: `AbortController.signal` проверяется между итерациями и перед каждым инструментом. Сам `requestUrl` не abortable — это приемлемо.

## Хранение

Чат = markdown-файл: YAML frontmatter + один ```json-блок с `JSON.stringify(messages)` (`writeChat`, ChatStore.ts). Сериализация generic — новые поля `StoredMessage` переживают сохранение/загрузку бесплатно. Старые чаты без новых полей должны загружаться без изменений. Лимит хранения — последние 200 сообщений (`saveHistory`, ChatView.ts).

## Карта файлов

```
src/api/types.ts            — AIMessage/AIResponse/AIClient, модели провайдеров (ТЗ 01)
src/api/OpenAICompatClient.ts — OpenAI-совместимый клиент, stream:false, requestUrl (ТЗ 01)
src/api/factory.ts          — createAIClient(settings, app) (ТЗ 01: + clientSupportsTools)
src/projects/ChatStore.ts   — StoredMessage, listProjects, ensureDir, readChat/writeChat (ТЗ 02)
src/tools/definitions.ts    — НОВЫЙ: TOOL_DEFS, toolKind (ТЗ 02)
src/tools/sandbox.ts        — НОВЫЙ: ToolSandbox, buildSandbox, resolveSandboxPath (ТЗ 02)
src/vault/VaultSearch.ts    — searchVault (ТЗ 02: + optional filter)
src/settings.ts             — YaGptSettings, DEFAULT_SETTINGS, YaGptSettingTab (ТЗ 03)
src/tools/executor.ts       — НОВЫЙ: executeTool (ТЗ 04)
src/tools/ToolConfirmModal.ts — НОВЫЙ: модалка подтверждения (ТЗ 04)
src/views/ChatView.ts       — handleSend/buildApiMessages/renderMessage (ТЗ 05, 06)
src/i18n/ru.ts, en.ts       — локали (все ТЗ)
styles.css                  — стили (ТЗ 04: модалка; ТЗ 05: tool-блоки)
```

## Порядок выполнения и сборка

Подзадачи выполнять строго по номерам: 01 → 02 → 03 → 04 → 05 → 06. (Настройки идут раньше исполнителя, чтобы каждая подзадача компилировалась независимо.)

После КАЖДОЙ подзадачи:
```bash
npm run build        # = tsc -noEmit -skipLibCheck && esbuild production → main.js
```
Сборка должна быть зелёной. Не коммитить, не пушить, не менять версию/manifest — только код по ТЗ. Не трогать файлы вне списка своего ТЗ (кроме ru.ts/en.ts/styles.css, если ТЗ их указывает).

## Критерии приёмки всего проекта (проверяет ревьюер после 06)

- Сборка и tsc зелёные; поведение без tools не изменилось.
- Security-кейсы песочницы отрабатывают отказ (ТЗ 02, таблица).
- Матрица подтверждений соблюдена (ТЗ 04).
- Многошаговая задача выполняется, tool-блоки видны в чате, reopen рендерит историю, следующий send не даёт 400.
- Stop прерывает цикл, история остаётся валидной.
- Мобильный UI: кнопки ≥48px, блоки свёрнуты, клавиатурный фикс не сломан.