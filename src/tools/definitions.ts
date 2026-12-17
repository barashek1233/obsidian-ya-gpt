import { ToolDef } from "../api/types";

const pathParam = (desc: string) => ({
  type: "string",
  description: desc + " Путь относительный, без '..' и без начального '/'.",
});

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "read_file",
    description: "Прочитать текстовый файл. Возвращает содержимое (обрезается до 8000 символов).",
    parameters: {
      type: "object",
      properties: { path: pathParam("Путь к файлу.") },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Создать новый файл или перезаписать существующий целиком. Для точечных правок используй edit_file.",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Путь к файлу."),
        content: { type: "string", description: "Новое содержимое файла целиком." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Заменить точный фрагмент old_string на new_string. old_string должен встречаться в файле ровно один раз (добавь контекст для однозначности).",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Путь к файлу."),
        old_string: { type: "string", description: "Точный фрагмент для замены (включая пробелы и переносы)." },
        new_string: { type: "string", description: "Новый фрагмент." },
      },
      required: ["path", "old_string", "new_string"],
    },
  },
  {
    name: "list_files",
    description: "Список файлов и папок. По умолчанию — корень песочницы, без рекурсии.",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Подпапка относительно корня (необязательно). Чтобы получить список самого корня — не передавай path."),
        recursive: { type: "boolean", description: "Рекурсивно (до 500 записей)." },
      },
    },
  },
  {
    name: "search",
    description: "Поиск по заметкам (имена и содержимое). Возвращает пути и короткие выдержки.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Поисковый запрос (ключевые слова)." },
        max_results: { type: "number", description: "Максимум результатов (1-10, по умолчанию 5)." },
      },
      required: ["query"],
    },
  },
  {
    name: "delete_file",
    description: "Удалить файл в корзину. Всегда требует подтверждения пользователя.",
    parameters: {
      type: "object",
      properties: { path: pathParam("Путь к файлу.") },
      required: ["path"],
    },
  },
  {
    name: "move_file",
    description: "Переместить/переименовать файл. Ссылки в других заметках обновляются автоматически.",
    parameters: {
      type: "object",
      properties: {
        path: pathParam("Текущий путь."),
        new_path: pathParam("Новый путь (не должен существовать)."),
      },
      required: ["path", "new_path"],
    },
  },
  {
    name: "create_folder",
    description: "Создать папку (включая родительские).",
    parameters: {
      type: "object",
      properties: { path: pathParam("Путь новой папки.") },
      required: ["path"],
    },
  },
];

export type ToolKind = "read" | "write" | "delete";

export function toolKind(name: string): ToolKind {
  if (name === "read_file" || name === "list_files" || name === "search") return "read";
  if (name === "delete_file") return "delete";
  return "write";
}
