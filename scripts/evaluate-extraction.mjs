import { readFile } from "node:fs/promises";
import { extractLocalItems } from "../lib/local-extraction.ts";

const cases = [
  {
    name: "Explicit assignments",
    text: [
      "Weekly release sync",
      "- Ana will investigate the export timeout by Friday.",
      "- Design team: review the billing page copy.",
      "- TODO: write the rollback checklist before next week.",
      "- Marko will confirm the staging release by Thursday.",
      "- Two customers reported an intermittent export failure.",
    ].join("\n"),
    labels: [
      [/investigate the export timeout/i, "ana", "by friday"],
      [/review the billing page copy/i, "design team", null],
      [/write the rollback checklist/i, null, "before next week"],
      [/confirm the staging release/i, "marko", "by thursday"],
    ],
  },
  {
    name: "Weekly sync transcript",
    fixture: "weekly-sync",
    labels: [
      [/retry|retries|timeout|connection pool/i, "ana", null],
      [/(?:read|review).*q3/i, "everyone", "before next week"],
      [/^(?!.*accounts?).*laptop/i, null, null],
      [/^(?!.*laptop).*accounts?/i, "tomaz", null],
      [/(?=.*copy)(?=.*(?:billing|marketing))/i, "marko", "by friday"],
      [/^(?!.*(?:skip|cancel)).*retro/i, null, null],
      [/(?:reset|refresh).*staging.*(?:db|database)/i, null, null],
    ],
  },
  {
    name: "Customer call transcript",
    fixture: "customer-call",
    labels: [
      [/(?=.*sso)(?=.*product)/i, null, null],
      [/(?=.*exports?)(?=.*(?:50\s*k|50,?000)\s+records)/i, "ana", null],
      [/(?=.*walk[ -]?through)(?=.*(?:ops|operations) lead)/i, null, null],
    ],
  },
  {
    name: "Billing handoff transcript",
    fixture: "billing-handoff",
    labels: [
      [/check the french copy/i, null, "by tomorrow"],
      [/send the revised guide/i, "maya", "before friday"],
      [/confirm the renewal steps/i, "support team", "by thursday"],
      [/book the customer walkthrough/i, "rafael", "by monday"],
      [/update the internal faq/i, "jordan", "2026-12-11"],
    ],
  },
];

for (const { name, text, fixture, labels } of cases) {
  const notes = text ?? await readFile(new URL(`../tests/fixtures/${fixture}.txt`, import.meta.url), "utf8");
  const items = extractLocalItems(notes);
  const remaining = [...items];
  for (const [title, owner, due] of labels) {
    const index = remaining.findIndex((item) =>
      title.test(item.title) &&
      (item.owner?.toLowerCase() ?? null) === owner &&
      (item.due?.toLowerCase() ?? null) === due,
    );
    if (index >= 0) remaining.splice(index, 1);
  }
  const exact = items.length - remaining.length;
  const samples = [];
  for (let iteration = 0; iteration < 1_000; iteration++) {
    const start = performance.now();
    extractLocalItems(notes);
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  console.log(`${name}  ${exact}/${labels.length} matched, ${remaining.length} unmatched candidates  (p95 ${samples[949].toFixed(3)} ms)`);
}
