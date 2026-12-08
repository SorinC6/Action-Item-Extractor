import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { extractLocalItems } from "../lib/local-extraction.ts";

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

test("extracts a conservative subset from the original rough notes", async () => {
  const [weeklySync, customerCall] = await Promise.all(
    ["weekly-sync.txt", "customer-call.txt"].map((file) =>
      readFile(new URL(`./fixtures/${file}`, import.meta.url), "utf8"),
    ),
  );
  assert.deepEqual(extractLocalItems(weeklySync), [
    { title: "Look at the retry logic", owner: "Ana", due: null },
    { title: "Sort the laptop and the accounts", owner: null, due: null },
  ]);
  assert.deepEqual(extractLocalItems(customerCall), [{
    title: "Pull the numbers on how long exports actually take for accounts over 50k records so we know if this is a real problem or a perception one",
    owner: null,
    due: null,
  }]);
});
