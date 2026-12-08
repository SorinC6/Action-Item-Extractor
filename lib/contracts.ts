export const MAX_NOTE_LENGTH = 12_000;
export const MAX_TASKS = 40;
export const MAX_TASK_TITLE_LENGTH = 240;
export const MAX_TASK_FIELD_LENGTH = 120;

export type ExtractedItem = {
  title: string;
  owner: string | null;
  due: string | null;
};

export const REVIEW_FIELDS = ["title", "owner", "due"] as const;

export function reviewFieldError(field: keyof ExtractedItem, value: string | null): string {
  const length = value?.trim().length ?? 0;
  if (field === "title") {
    if (length === 0) return "Enter a task title.";
    return length > MAX_TASK_TITLE_LENGTH ? `Use ${MAX_TASK_TITLE_LENGTH} characters or fewer for the title.` : "";
  }
  if (length <= MAX_TASK_FIELD_LENGTH) return "";
  return field === "owner"
    ? `Use ${MAX_TASK_FIELD_LENGTH} characters or fewer for the owner.`
    : `Use ${MAX_TASK_FIELD_LENGTH} characters or fewer for the deadline.`;
}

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
