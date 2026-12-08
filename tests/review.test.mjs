import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { startApp } from "./production-app.mjs";

test("production review workflow", { timeout: 45_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "action-item-review-"));
  const databasePath = join(directory, "test.sqlite");
  const environment = { LLM_API_KEY: "", LLM_BASE_URL: "http://127.0.0.1:1/v1" };
  let app;
  t.after(async () => {
    await app?.stop();
    await rm(directory, { recursive: true, force: true });
  });
  app = await startApp(databasePath, environment);

  async function send(path, method = "GET", payload) {
    const response = await fetch(`${app.url}${path}`, {
      method,
      headers: payload === undefined ? undefined : { "content-type": "application/json" },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return { status: response.status, body: await response.json() };
  }

  const text = "  Weekly review\r\n\r\n- Maya will send the private report by Friday.\r\n- Ben will remove the outdated task.  ";
  let reviewId;
  let reviewed;
  let saved;

  await t.test("previews exact source quotes locally without writing a note", async () => {
    assert.equal((await send("/notes/preview", "POST", { text: " " })).status, 400);
    assert.equal((await send("/notes/preview", "POST", { text, extras: true })).status, 400);
    const result = await send("/notes/preview", "POST", { text });
    assert.equal(result.status, 200);
    assert.match(result.body.reviewId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    reviewId = result.body.reviewId;
    const [first, second] = result.body.items;
    assert.equal(result.body.items.length, 2);
    assert.equal(first.title, "Send the private report");
    assert.match(first.sourceQuote, /Maya will send the private report by Friday\./u);
    assert.match(second.sourceQuote, /Ben will remove the outdated task\./u);
    assert.ok(result.body.items.every(({ sourceQuote }) => sourceQuote && text.includes(sourceQuote)));
    assert.deepEqual((await send("/api/notes")).body.notes, []);
  });

  await t.test("saves only the reviewed edits and deduplicates concurrent retries", async () => {
    reviewed = {
      reviewId,
      text,
      items: [
        { title: "Send the revised report", owner: "Ari", due: "Next Monday" },
        { title: "Write a release note", owner: null, due: null },
      ],
    };
    const results = await Promise.all([
      send("/api/notes", "POST", reviewed),
      send("/api/notes", "POST", reviewed),
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 201]);
    assert.deepEqual(results[0].body, results[1].body);
    saved = results[0].body.note;
    assert.equal(saved.id, reviewId);
    assert.equal(saved.text, text);
    assert.deepEqual(saved.items.map(({ title, owner, due, done }) => ({ title, owner, due, done })),
      reviewed.items.map((item) => ({ ...item, done: false })));
    assert.ok(saved.items.every((item) => !("sourceQuote" in item)));
    assert.deepEqual((await send("/api/notes")).body.notes, [saved]);
  });

  await t.test("checks retry contents without treating completion as a change", async () => {
    const [task] = saved.items;
    assert.equal((await send(`/api/items/${task.id}`, "PATCH", { done: true })).status, 200);
    const retry = await send("/api/notes", "POST", reviewed);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.note.items[0].done, true);
    for (const change of [{ text: `${text} Edited` }, { items: [...reviewed.items].reverse() }]) {
      assert.equal((await send("/api/notes", "POST", { ...reviewed, ...change })).status, 409);
    }
    await app.stop();
    app = await startApp(databasePath, environment);
    assert.deepEqual((await send("/api/notes")).body.notes, [retry.body.note]);
  });

  await t.test("accepts a reviewed empty checklist and rejects invalid reviews", async () => {
    const raw = "We discussed the branch budget during the meeting.";
    const preview = await send("/notes/preview", "POST", { text: raw });
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.body.items, []);
    const empty = { reviewId: preview.body.reviewId, text: raw, items: [] };
    const badItems = [
      { title: "   ", owner: null, due: null },
      { title: "a".repeat(241), owner: null, due: null },
      { title: "Send report", owner: "a".repeat(121), due: null },
      { title: "Send report", owner: null, due: "a".repeat(121) },
      { title: "Send report", owner: null, due: null, sourceQuote: "Source text" },
    ];
    for (const item of badItems) {
      assert.equal((await send("/api/notes", "POST", { ...empty, items: [item] })).status, 400);
    }
    assert.equal((await send("/api/notes", "POST", { ...empty, reviewId: "bad-id" })).status, 400);
    const repeatedItem = { title: "Send report", owner: null, due: null };
    assert.equal((await send("/api/notes", "POST", { ...empty, items: Array(41).fill(repeatedItem) })).status, 400);
    assert.equal((await send("/api/notes")).body.notes.length, 1);

    const result = await send("/api/notes", "POST", empty);
    assert.equal(result.status, 201);
    assert.deepEqual(result.body.note.items, []);
    assert.equal(result.body.note.text, raw);
    assert.equal((await send("/api/notes")).body.notes.length, 2);
  });

  await t.test("releases a review id for retry after rolling back a partial save", async () => {
    const preview = await send("/notes/preview", "POST", { text });
    assert.equal(preview.status, 200);
    const payload = { ...reviewed, reviewId: preview.body.reviewId };
    const db = new DatabaseSync(databasePath);
    try {
      db.exec(`
        CREATE TRIGGER reject_review_test_item BEFORE INSERT ON action_items
        WHEN NEW.title = 'Write a release note'
        BEGIN
          SELECT RAISE(ABORT, 'private review error');
        END;
      `);
      assert.equal((await send("/api/notes", "POST", payload)).status, 500);
      assert.equal((await send("/api/notes")).body.notes.some(({ id }) => id === payload.reviewId), false);
    } finally {
      db.exec("DROP TRIGGER IF EXISTS reject_review_test_item");
      db.close();
    }
    assert.equal((await send("/api/notes", "POST", payload)).status, 201);
  });
});
