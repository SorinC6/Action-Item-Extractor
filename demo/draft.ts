import type { ExtractedItem } from "../lib/contracts.ts";
import { extractLocalItems } from "../lib/local-extraction.ts";
import type { DemoSample } from "./samples.ts";

export function buildDemoFollowUp(sample: DemoSample, reviewed: ExtractedItem[]) {
  const extracted = extractLocalItems(sample.text);
  const items = reviewed.map(({ title, owner, due }) => ({ title, owner, due }));
  const questions = sample.draft.questions.filter(({ title }) => {
    const original = extracted.filter((item) => item.title === title);
    const current = items.filter((item) => item.title === title);
    if (original.length !== 1 || current.length !== 1) return false;

    const [before] = original;
    const [after] = current;
    // The question belongs to the sample snapshot. An edit can answer it or change what it asks about.
    return (!before.owner || !before.due) && before.owner === after.owner && before.due === after.due;
  });

  return { ...sample.draft, items, questions };
}

export function formatDemoFollowUp(draft: ReturnType<typeof buildDemoFollowUp>) {
  const tasks = draft.items.map(({ title, owner, due }) =>
    `- ${title} (${owner ?? "Unassigned"}, ${due ?? "No due date"})`,
  );
  const questions = draft.questions.map(({ title, question }) => `- ${question} [${title}]`);
  return [
    `Subject: ${draft.subject}`,
    draft.introduction,
    ["Open action items", ...tasks].join("\n"),
    ...(questions.length ? [["Clarification questions", ...questions].join("\n")] : []),
  ].join("\n\n");
}
