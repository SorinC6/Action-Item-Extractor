export const MAX_NOTE_LENGTH = 12_000;
export const MAX_TASKS = 40;
export const MAX_TASK_TITLE_LENGTH = 240;
export const MAX_TASK_FIELD_LENGTH = 120;

export type ExtractedItem = {
  title: string;
  owner: string | null;
  due: string | null;
};

export type SuggestedItem = ExtractedItem & {
  sourceQuote: string;
};

export type ActionItem = ExtractedItem & {
  id: string;
  done: boolean;
};

export type Note = {
  id: string;
  text: string;
  createdAt: string;
  items: ActionItem[];
};
