export type FollowUpSource = {
  id: string;
  title: string;
  owner: string | null;
  due: string | null;
};

export type FollowUpDraft = {
  source?: "checklist";
  subject: string;
  introduction: string;
  questions: { itemId: string; question: string }[];
  items: FollowUpSource[];
};

export type FollowUpStatus = "queued" | "running" | "ready" | "failed";

export type FollowUp = {
  id: string;
  status: FollowUpStatus;
  attempts: number;
  updatedAt: number;
  error: string | null;
  draft: FollowUpDraft | null;
};
