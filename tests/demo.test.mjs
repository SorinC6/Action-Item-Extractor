import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildDemoFollowUp } from "../dist/demo/demo/draft.js";
import { samples } from "../dist/demo/demo/samples.js";
import {
  MAX_TASK_FIELD_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  reviewFieldError,
} from "../dist/demo/lib/contracts.js";
import { previewLocalItems } from "../dist/demo/lib/local-extraction.js";

const bundle = fileURLToPath(new URL("../dist/demo", import.meta.url));
const expectedFiles = [
  ".nojekyll",
  "demo/browser.js",
  "demo/draft.js",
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
  assert.match(html, /<script\b[^>]*type="module"[^>]*src="\.\/demo\/browser\.js\?v=[0-9a-f]{12}"/);
  assert.match(html, /<link\b[^>]*rel="stylesheet"[^>]*href="\.\/styles\.css\?v=[0-9a-f]{12}"/);

  for (const file of files.filter((name) => name.endsWith(".js"))) {
    const source = readFileSync(join(bundle, file), "utf8");
    const imports = source.matchAll(/\bfrom\s+["']([^"'\s]+)["']/g);
    for (const [, path] of imports) {
      assert.match(path, /^\.{1,2}\//, `Module import in ${file} must be relative: ${path}`);
      assert.ok(files.includes(relative(bundle, resolve(bundle, dirname(file), path))),
        `Module import in ${file} must resolve to a published file: ${path}`);
    }
  }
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
  assert.ok(samples.length >= 2);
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
