import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { startApp } from "./production-app.mjs";

async function requestJson(app, path, expectedStatus, { method = "GET", payload, rawBody, contentType } = {}) {
  const body = rawBody ?? JSON.stringify(payload);
  const response = await fetch(`${app.url}${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": contentType ?? "application/json" },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  const result = await response.text();
  assert.equal(response.status, expectedStatus, `${method} ${path} returned ${result}`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return JSON.parse(result);
}

function extractionAudits(output) {
  return output
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.event === "note_extraction");
}

test("production notes API", { timeout: 45_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "action-item-extractor-"));
  const databasePath = join(directory, "test.sqlite");
  // Leftover provider settings must be irrelevant to the local route.
  const environment = { LLM_API_KEY: "", LLM_BASE_URL: "http://127.0.0.1:1/v1" };
  let app;
  t.after(async () => {
    await app?.stop();
    await rm(directory, { recursive: true, force: true });
  });
  app = await startApp(databasePath, environment);
  const expectedOutcomes = [];
  let firstServerOutput;
  let savedNote;

  async function extract(expectedStatus, outcome, options) {
    const result = await requestJson(app, "/notes/extract", expectedStatus, {
      method: "POST",
      ...options,
    });
    expectedOutcomes.push(outcome);
    return result;
  }

  async function listNotes() {
    const { notes } = await requestJson(app, "/api/notes", 200);
    return notes;
  }

  await t.test("rejects malformed, oversized and invalid notes before saving", async () => {
    await extract(400, "invalid_request", { rawBody: '{"text":' });
    await extract(415, "invalid_request", { rawBody: "notes", contentType: "text/plain" });
    await extract(413, "invalid_request", { rawBody: "a".repeat(74_000) });
    for (const payload of [{ text: " \n\t " }, { text: 42 }, { text: "a".repeat(12_001) }, { text: "Send notes", extra: true }]) {
      await extract(400, "invalid_request", { payload });
    }
    assert.deepEqual(await listNotes(), []);
  });

  await t.test("extracts locally, preserves the original note and stores its items", async () => {
    const text = "  Alex will send the private invoice by November 20, 2026.\nUpdate the shared timeline.  ";
    const { note } = await extract(201, "saved", { payload: { text } });
    savedNote = note;
    assert.match(note.id, /\S/);
    assert.equal(note.text, text);
    assert.ok(Number.isFinite(Date.parse(note.createdAt)));
    assert.equal(new Set(note.items.map(({ id }) => id)).size, 2);
    assert.ok(note.items.every(({ id }) => typeof id === "string" && id.length));
    assert.deepEqual(note.items.map(({ title, owner, due, done }) => ({ title, owner, due, done })), [
      { title: "Send the private invoice", owner: "Alex", due: "2026-11-20", done: false },
      { title: "Update the shared timeline", owner: null, due: null, done: false },
    ]);
    assert.deepEqual(await listNotes(), [note]);
  });

  await t.test("only updates completion and keeps it across a restart", async () => {
    const [original, other] = savedNote.items;
    const itemPath = `/api/items/${encodeURIComponent(original.id)}`;
    await requestJson(app, itemPath, 400, { method: "PATCH", payload: { done: true, title: "Changed title" } });
    await requestJson(app, itemPath, 400, { method: "PATCH", payload: { done: "true" } });
    await requestJson(app, "/api/items/nonexistent-id", 404, { method: "PATCH", payload: { done: true } });
    assert.deepEqual(await listNotes(), [savedNote]);

    const { item } = await requestJson(app, itemPath, 200, { method: "PATCH", payload: { done: true } });
    assert.deepEqual(item, { ...original, done: true });
    firstServerOutput = await app.stop();
    app = await startApp(databasePath, environment);
    assert.deepEqual(await listNotes(), [{ ...savedNote, items: [item, other] }]);

    const reopened = await requestJson(app, itemPath, 200, { method: "PATCH", payload: { done: false } });
    assert.deepEqual(reopened.item, original);
    assert.deepEqual(await listNotes(), [savedNote]);
  });

  await t.test("saves a note even when it contains no explicit action", async () => {
    const text = "We discussed the branch budget during the meeting.";
    const { note } = await extract(201, "saved", { payload: { text } });
    assert.equal(note.text, text);
    assert.deepEqual(note.items, []);
    assert.deepEqual((await listNotes()).find(({ id }) => id === note.id), note);
  });

  await t.test("rolls back the note and earlier items when a later item insert fails", async () => {
    const before = await listNotes();
    const db = new DatabaseSync(databasePath);
    try {
      db.exec(`
        CREATE TRIGGER reject_test_item BEFORE INSERT ON action_items
        WHEN NEW.title = 'Remove this item'
        BEGIN
          SELECT RAISE(ABORT, 'private trigger detail');
        END;
      `);
      const { error } = await extract(500, "storage_error", {
        payload: { text: "Write this item first.\nRemove this item." },
      });
      assert.equal(error, "The extraction could not be saved. Try again.");
      assert.deepEqual(await listNotes(), before);
    } finally {
      db.exec("DROP TRIGGER IF EXISTS reject_test_item");
      db.close();
    }
  });

  await t.test("logs only extraction metrics and identifiers", async () => {
    const output = `${firstServerOutput}\n${await app.stop()}`;
    assert.doesNotMatch(output, /private invoice|branch budget|private trigger detail|Write this item first/i);
    const entries = extractionAudits(output);
    assert.deepEqual(entries.map(({ outcome }) => outcome), expectedOutcomes);
    assert.equal(new Set(entries.map(({ requestId }) => requestId)).size, entries.length);
    for (const entry of entries) {
      assert.ok(entry.requestId && Number.isFinite(Date.parse(entry.at)));
      assert.ok(Number.isFinite(entry.elapsedMs) && entry.elapsedMs >= 0);
      assert.deepEqual(Object.keys(entry).sort(), (
        entry.outcome === "saved"
          ? ["at", "elapsedMs", "event", "itemCount", "noteId", "outcome", "requestId"]
          : ["at", "elapsedMs", "event", "outcome", "requestId"]
      ));
    }
  });
});
