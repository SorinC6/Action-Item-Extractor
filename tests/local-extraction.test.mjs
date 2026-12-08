import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { extractLocalItems, previewLocalItems } from "../lib/local-extraction.ts";

test("extracts explicit assignments and dates without supplying missing fields", () => {
  const text = [
    "# Planning",
    "- Ana Ionescu will send the revised invoice by November 20, 2026.",
    "2. @maria: Review the rollout notes before Friday.",
    "- [ ] Design team — Prepare the prototype — due: 2028-02-29.",
    "Action: Update the shared timeline",
    "Someone needs to book a room.",
    "I'll check the metrics by next week.",
    "Everyone: Read the release notes by tomorrow.",
  ].join("\r\n");

  assert.deepEqual(extractLocalItems(text), [
    { title: "Send the revised invoice", owner: "Ana Ionescu", due: "2026-11-20" },
    { title: "Review the rollout notes", owner: "@maria", due: "before Friday" },
    { title: "Prepare the prototype", owner: "Design team", due: "2028-02-29" },
    { title: "Update the shared timeline", owner: null, due: null },
    { title: "Book a room", owner: null, due: null },
    { title: "Check the metrics", owner: null, due: "by next week" },
    { title: "Read the release notes", owner: "Everyone", due: "by tomorrow" },
  ]);
});

test("leaves context, questions, conditional suggestions, quotes and done tasks alone", () => {
  const text = [
    "Decision: Approve the pilot.",
    "Ana said the systems were slow.",
    "Launch is Friday and the new starter begins in January.",
    "Could Dana send the slides by Friday?",
    "Dana will send the slides?",
    "Dana will not send the slides.",
    "If approved, Dana will send the slides.",
    "Send the slides, if approved.",
    '- Someone wrote "The word was final. Send the slides."',
    "> Dana will send the slides.",
    "- [x] Send the slides.",
    "~~~text",
    "Dana will send the slides.",
    "~~~",
  ].join("\n");

  assert.deepEqual(extractLocalItems(text), []);
});

test("keeps relative dates and treats an invalid absolute date as source text", () => {
  assert.deepEqual(extractLocalItems([
    "Send the quote by Feb 29.",
    "Send the quote by February 29, 2027.",
    "Read the files by batch.",
  ].join("\n")), [
    { title: "Send the quote", owner: null, due: "by Feb 29" },
    { title: "Send the quote by February 29, 2027", owner: null, due: null },
    { title: "Read the files by batch", owner: null, due: null },
  ]);
});

test("uses source order, deduplicates matching tasks and applies fixed limits", () => {
  const text = [
    "Ana: Draft the release notes by Friday.",
    "Ana will draft the release notes by friday.",
    "Ravi: Draft  the  release  notes by Friday.",
    "Ana: Draft the release notes before Friday.",
    `Write ${"a".repeat(235)}`,
    ...Array.from({ length: 60 }, (_, index) => `Send message ${index}`),
  ].join("\n");
  const result = extractLocalItems(text);

  assert.equal(result.length, 40);
  assert.deepEqual(result.slice(0, 3), [
    { title: "Draft the release notes", owner: "Ana", due: "by Friday" },
    { title: "Draft the release notes", owner: "Ravi", due: "by Friday" },
    { title: "Draft the release notes", owner: "Ana", due: "before Friday" },
  ]);
  assert.equal(result.at(-1).title, "Send message 36");
  assert.deepEqual(extractLocalItems(text), result);
  assert.equal(extractLocalItems(`Write ${"a".repeat(234)}`)[0].title.length, 240);
});

test("extracts follow-ups and preserves scoped owners and deadlines in rough notes", async () => {
  const [weeklySync, customerCall] = await Promise.all(
    ["weekly-sync.txt", "customer-call.txt"].map((file) =>
      readFile(new URL(`./fixtures/${file}`, import.meta.url), "utf8"),
    ),
  );
  assert.deepEqual(extractLocalItems(weeklySync), [
    { title: "Look at the retry logic", owner: "Ana", due: null },
    { title: "Read Q3 numbers", owner: "everyone", due: "before next week" },
    { title: "Sort the laptop", owner: null, due: null },
    { title: "Sort the accounts", owner: "Tomaz", due: null },
    { title: "Follow up on copy from marketing", owner: "Marko", due: "by Friday" },
    { title: "Hold the retro", owner: null, due: null },
  ]);
  assert.deepEqual(extractLocalItems(customerCall), [
    { title: "Check with product about SSO before I put that in writing anywhere", owner: null, due: null },
    { title: "Pull the numbers on how long exports actually take for accounts over 50k records", owner: "Ana", due: null },
  ]);
});

test("uses speaker labels and nearby references without carrying them across bullets", () => {
  const text = [
    "[09:30] Cora: I’ll review the order form by Friday. Please send the measurements.",
    "- Mina reviewed the support guide. She’ll publish it before Tuesday.",
    "- He’ll update the changelog.",
    "- The updated diagrams are in the shared drive, Ravi, please attach them by Wednesday.",
    "- The draft is in the folder, and the spec is in the drive, Malik please read it.",
    "- The invoices are in the folder.",
    "- Dana: Forward them by Monday.",
    "- Ana: The customer file is in the shared drive. Send it by Friday.",
    "- [09:32] Cora: Log the incident ID.",
    "- Peta confirmed they'd submit the forms.",
  ].join("\n");
  assert.deepEqual(extractLocalItems(text), [
    { title: "Review the order form", owner: "Cora", due: "by Friday" },
    { title: "Send the measurements", owner: null, due: null },
    { title: "Publish the support guide", owner: "Mina", due: "before Tuesday" },
    { title: "Update the changelog", owner: null, due: null },
    { title: "Attach updated diagrams", owner: "Ravi", due: "by Wednesday" },
    { title: "Read it", owner: "Malik", due: null },
    { title: "Forward them", owner: "Dana", due: "by Monday" },
    { title: "Send customer file", owner: null, due: "by Friday" },
    { title: "Log the incident ID", owner: null, due: null },
    { title: "Submit the forms", owner: null, due: null },
  ]);
});

test("preserves the original task when an owner takes on a different action", () => {
  const text = "Someone needs to send the invoice and the receipt, Paul said he'd review the receipt but not the invoice.";
  assert.deepEqual(extractLocalItems(text), [
    { title: "Send the invoice and the receipt", owner: null, due: null },
    { title: "Review the receipt", owner: "Paul", due: null },
  ]);
});

test("keeps conditionals and passive observations out of the checklist", () => {
  const text = [
    "- Nina said she'd send the figures if Legal approves.",
    "- Nina said she'd review the invoices but not the mockups if Legal approves.",
    "- If Finance approves, Dana will publish the update after lunch.",
    "- Current status is pending; if QA approves, Dana will publish the update.",
    "- Dana will compile the figures once approved.",
    "- The warehouse database hasn't been updated since June. No owner on this yet.",
    "- The incoming coordinator will want a tour.",
    "- We skipped the sync again. Let's not skip testing.",
    "- Mina said Ravi would answer. She’ll update the notes.",
    'Verify if the "what happens if checkout fails" guide is visible.',
  ].join("\n");
  assert.deepEqual(extractLocalItems(text), [
    { title: "Update the notes", owner: null, due: null },
    { title: 'Verify if the "what happens if checkout fails" guide is visible', owner: null, due: null },
  ]);
});

test("previews exact source blocks with wrapped lines and the context for an inferred owner", () => {
  const first = "-   Ana will send  the proposal\r\n     by Friday.";
  const second = "- Mina reviewed the support guide. She’ll publish it before Tuesday.";
  const text = ["# Billing handoff", first, second, "- The release is complete."].join("\r\n");
  const suggestions = previewLocalItems(text);

  assert.deepEqual(suggestions, [
    { title: "Send the proposal", owner: "Ana", due: "by Friday", sourceQuote: first },
    { title: "Publish the support guide", owner: "Mina", due: "before Tuesday", sourceQuote: second },
  ]);
  assert.deepEqual(suggestions.map(({ title, owner, due }) => ({ title, owner, due })), extractLocalItems(text));
});

test("quote selection follows extraction order when tasks repeat", () => {
  const first = "- [ ] Maya:  Review the renewal pricing.";
  const duplicate = "2. Maya will review the renewal pricing.";
  const text = ["- [x] Maya will review the renewal pricing.", first, duplicate].join("\n");

  assert.deepEqual(previewLocalItems(text), [
    { title: "Review the renewal pricing", owner: "Maya", due: null, sourceQuote: first },
  ]);
});

test("long blocks retain precise verbatim ranges and only the context they need", () => {
  const filler = "The team discussed  current schedules and customer feedback. ".repeat(12);
  const withContext = "Mina reviewed the support guide.\r\n  She’ll publish it before Tuesday.";
  const standalone = "Kai will log the meeting ID.";
  const text = `- [ ] ${filler}${withContext}  ${filler}${standalone}  ${filler}`;

  assert.deepEqual(previewLocalItems(text), [
    { title: "Publish the support guide", owner: "Mina", due: "before Tuesday", sourceQuote: withContext },
    { title: "Log the meeting ID", owner: "Kai", due: null, sourceQuote: standalone },
  ]);
});
