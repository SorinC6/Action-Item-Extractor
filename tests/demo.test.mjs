import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { noteError } from "../dist/demo/demo/editor.js";
import { buildDemoFollowUp, formatDemoFollowUp } from "../dist/demo/demo/draft.js";
import { samples } from "../dist/demo/demo/samples.js";
import {
  MAX_NOTE_LENGTH,
  MAX_TASK_FIELD_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  reviewFieldError,
} from "../dist/demo/lib/contracts.js";
import { previewLocalItems, previewWithOffsets } from "../dist/demo/lib/local-extraction.js";

const bundle = fileURLToPath(new URL("../dist/demo", import.meta.url));
const expectedFiles = [
  ".nojekyll",
  "demo/browser.js",
  "demo/draft.js",
  "demo/editor.js",
  "demo/samples.js",
  "favicon.svg",
  "fonts/bricolage-license.txt",
  "fonts/bricolage.woff2",
  "fonts/dm-sans-license.txt",
  "fonts/dm-sans.woff2",
  "index.html",
  "lib/contracts.js",
  "lib/local-extraction.js",
  "styles.css",
];

function checklist(sample) {
  return previewLocalItems(sample.text).map(({ title, owner, due }) => ({ title, owner, due }));
}

test("the public bundle contains portable assets and no app backend files", () => {
  const entries = readdirSync(bundle, { recursive: true, withFileTypes: true });
  assert.ok(entries.every((entry) => entry.isFile() || entry.isDirectory()));
  const files = entries.filter((entry) => entry.isFile())
    .map((entry) => relative(bundle, join(entry.parentPath, entry.name))).sort();
  assert.deepEqual(files, expectedFiles);

  const html = readFileSync(join(bundle, "index.html"), "utf8");
  const entry = html.match(/<script\b[^>]*type="module"[^>]*src="\.\/demo\/browser\.js(\?v=[0-9a-f]{12})"/);
  assert.ok(entry, "The browser entry point must be versioned");
  assert.match(html, /<link\b[^>]*rel="stylesheet"[^>]*href="\.\/styles\.css\?v=[0-9a-f]{12}"/);

  const modules = files.filter((name) => name.endsWith(".js"));
  const referenced = new Set(["demo/browser.js"]);
  for (const file of modules) {
    const source = readFileSync(join(bundle, file), "utf8");
    const imports = source.matchAll(/^import\s+(?:[^;"']+\sfrom\s+)?["']([^"'\s]+)["']/gm);
    for (const [, path] of imports) {
      assert.match(path, /^\.{1,2}\//, `Module import in ${file} must be relative: ${path}`);
      assert.ok(path.endsWith(entry[1]), `Module import in ${file} must use the entry version: ${path}`);
      const target = relative(bundle, resolve(bundle, dirname(file), path.slice(0, -entry[1].length)));
      assert.ok(modules.includes(target),
        `Module import in ${file} must resolve to a published file: ${path}`);
      referenced.add(target);
    }
  }
  assert.deepEqual([...referenced].sort(), modules);
});

test("the public illustration and fonts ship locally with playback controls", () => {
  const page = readFileSync(join(bundle, "index.html"), "utf8");
  assert.match(page, /<svg class="notebook"/);
  assert.match(page, /id="motion"[^>]+aria-label="Pause animation"/);
  assert.match(page, /font-src 'self'/);
  const css = readFileSync(join(bundle, "styles.css"), "utf8");
  assert.match(css, /prefers-reduced-motion/);
  for (const font of ["bricolage", "dm-sans"]) {
    const file = `fonts/${font}.woff2`;
    assert.ok(css.includes(file) && page.includes(file));
    assert.equal(readFileSync(join(bundle, file)).toString("ascii", 0, 4), "wOF2");
  }
});

test("review rejects blank titles and respects both saved field limits", () => {
  assert.equal(reviewFieldError("title", "   \n "), "Enter a task title.");
  assert.equal(reviewFieldError("title", ` ${"x".repeat(MAX_TASK_TITLE_LENGTH)} `), "");
  assert.match(reviewFieldError("title", "x".repeat(MAX_TASK_TITLE_LENGTH + 1)), /240 characters/);
  for (const field of ["owner", "due"]) {
    assert.equal(reviewFieldError(field, null), "");
    assert.equal(reviewFieldError(field, "  "), "");
    assert.equal(reviewFieldError(field, "x".repeat(MAX_TASK_FIELD_LENGTH)), "");
    assert.match(reviewFieldError(field, "x".repeat(MAX_TASK_FIELD_LENGTH + 1)), /120 characters/);
  }
});

test("sample notes yield sourced tasks and their captured questions point to incomplete items", () => {
  assert.ok(samples.length >= 6);
  assert.equal(new Set(samples.map(({ id }) => id)).size, samples.length);

  for (const sample of samples) {
    const preview = previewLocalItems(sample.text);
    assert.ok(preview.length >= 2, sample.name);
    for (const { sourceQuote } of preview) {
      assert.ok(sourceQuote.length > 0 && sample.text.includes(sourceQuote), sample.name);
    }

    const reviewed = checklist(sample);
    const draft = buildDemoFollowUp(sample, reviewed);
    assert.deepEqual(draft.items, reviewed);
    assert.equal(draft.subject, sample.draft.subject);
    assert.equal(draft.introduction, sample.draft.introduction);
    assert.deepEqual(draft.questions, sample.draft.questions);
    assert.ok(draft.questions.length > 0, sample.name);
    for (const { title, question } of draft.questions) {
      const item = reviewed.find((entry) => entry.title === title);
      assert.ok(item, `${sample.name}: ${title}`);
      assert.ok(!item.owner || !item.due, `${sample.name}: ${title}`);
      assert.ok(question.endsWith("?"), sample.name);
    }
  }
});

test("the reviewed recap drops recorded questions for changed, completed and removed tasks", () => {
  const [sample] = samples;
  const [question] = sample.draft.questions;
  const reviewed = checklist(sample);
  const title = question.title;
  const edits = [
    reviewed.map((item) => item.title === title ? { ...item, title: "Rewritten task" } : item),
    reviewed.map((item) => item.title === title ? { ...item, owner: "Reviewer", due: "Friday" } : item),
    reviewed.filter((item) => item.title !== title),
  ];

  for (const items of edits) {
    const draft = buildDemoFollowUp(sample, items);
    assert.deepEqual(draft.items, items);
    assert.equal(draft.questions.some((entry) => entry.title === title), false);
  }

  const manualTask = { title: "Add the follow-up to the notes", owner: null, due: null };
  const draft = buildDemoFollowUp(sample, [...reviewed, manualTask]);
  assert.deepEqual(draft.items.at(-1), manualTask);
  assert.equal(draft.questions.some((entry) => entry.title === manualTask.title), false);
});

test("the public editor keeps notes in the browser and rejects oversized input without truncation", () => {
  const page = readFileSync(join(bundle, "index.html"), "utf8");
  assert.match(page, /connect-src 'none'/);
  assert.match(page, /form-action 'none'/);
  assert.match(page, /<textarea id="own-notes"[^>]+spellcheck="false" autocomplete="off"/);
  assert.match(noteError("  \n "), /Write a note/);
  assert.equal(noteError("x".repeat(MAX_NOTE_LENGTH)), "");
  assert.match(noteError("x".repeat(MAX_NOTE_LENGTH + 1)), /1 character to/);
  assert.match(noteError("x".repeat(MAX_NOTE_LENGTH + 100)), /100 characters to/);
  const lines = [...page.matchAll(/data-line="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(lines.length, 3);
  assert.deepEqual(previewLocalItems(lines.join("\n")).map(({ sourceQuote }) => sourceQuote), lines);
});

test("source offsets point to the correct copy and allow one line to describe multiple tasks", () => {
  const shared = "Ana will send the agenda. Ravi will review it by Friday.";
  const text = `> ${shared}\r\n\r\n${shared}`;
  const items = previewWithOffsets(text);
  assert.equal(items.length, 2);
  for (const { sourceQuote, sourceStart } of items) {
    assert.equal(sourceStart, text.lastIndexOf(shared));
    assert.equal(sourceQuote, shared);
  }
  const action = "Maya will send the proposal by Friday.";
  const longText = "- [ ] " + "We discussed this. ".repeat(24) + action;
  const [last] = previewWithOffsets(longText);
  assert.equal(last.sourceStart, longText.lastIndexOf(action));
  assert.equal(last.sourceQuote, action);
});

test("the personal recap uses reviewed fields only and asks about exactly the outstanding details", () => {
  const source = { id: "custom", name: "My notes", draftSource: "local", text: "Internal aside, omit this." };
  const reviewed = [
    { title: "Test a change", owner: "Ana", due: "Friday", sourceQuote: "Private detail" },
    { title: "Review copy", owner: null, due: "by Monday" },
    { title: "Email the team", owner: "Jules", due: null },
    { title: "Discuss scope", owner: null, due: null },
  ];
  const draft = buildDemoFollowUp(source, reviewed);
  assert.deepEqual(draft.questions.map(({ title }) => title), reviewed.slice(1).map(({ title }) => title));
  assert.match(draft.questions[0].question, /Who/);
  assert.match(draft.questions[1].question, /When/);
  assert.match(draft.questions[2].question, /Who.*when/);
  assert.doesNotMatch(JSON.stringify(draft), /Private detail|Internal aside|sourceQuote/);
  assert.match(formatDemoFollowUp(draft), /Test a change \(Ana, Friday\)/);
  assert.doesNotMatch(formatDemoFollowUp(buildDemoFollowUp(source, reviewed.slice(0, 1))), /Clarification/);
});
