import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { saveExtraction } from "../lib/db.ts";
import { generateFollowUp } from "../lib/follow-up-model.ts";
import { claimFollowUp, completeFollowUp, enqueueFollowUp, failFollowUp, readFollowUp } from "../lib/follow-up-store.ts";
import { evaluateFollowUps } from "../scripts/evaluate-follow-up.mjs";
import { completionBody, startProvider } from "./provider-fixture.mjs";
import { startApp } from "./production-app.mjs";

test("a complete checklist produces a draft without a provider", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("Complete checklists should not call a model"));
  const items = [{ id: "item-1", title: "Check exports", owner: "Ana", due: "Friday" }];
  const draft = await generateFollowUp(items);
  assert.equal(draft.source, "checklist");
  assert.deepEqual(draft.questions, []);
  assert.deepEqual(draft.items, items);
});

function sampleDraft(items) {
  const eligible = items.find(({ owner, due }) => owner === null || due === null);
  if (!eligible) return { source: "checklist", items, questions: [] };
  return { items, questions: [{ itemId: eligible.id, question: "Can we clarify this action?" }] };
}

test("the evaluation accepts partial item coverage but rejects an empty model draft for any case", async () => {
  const lines = [];
  const evaluate = (leaveMissingOwnerUnanswered) => evaluateFollowUps((items) => {
    const draft = sampleDraft(items);
    if (leaveMissingOwnerUnanswered && items.length === 1) draft.questions = [];
    return draft;
  }, (line) => lines.push(line));

  assert.equal(await evaluate(false), true);
  assert.ok(lines.includes("Eligible item coverage across all cases  3/5"));
  lines.length = 0;

  assert.equal(await evaluate(true), false);
  assert.ok(lines.includes("Accepted model drafts  3/3"));
  assert.ok(lines.includes("Model cases with a clarification question  2/3"));
});

test("the evaluation independently checks routing, recap fidelity and citations", async (t) => {
  const regressions = [
    ["complete checklist sent to model", (draft) => { delete draft.source; }],
    ["model case routed locally", (draft) => { draft.source = "checklist"; }],
    ["altered input and recap", (draft) => { draft.items[0].title = "synthetic canary"; }],
    ["missing recap item", (draft) => { draft.items = draft.items.slice(1); }],
    ["missing question list", (draft) => { delete draft.questions; }],
    ["duplicate citation", (draft) => {
      if (draft.questions.length) draft.questions.push(draft.questions[0]);
    }],
    ["unknown citation", (draft) => {
      if (draft.questions.length) draft.questions[0].itemId = "synthetic canary";
    }],
    ["complete item cited", (draft) => {
      const complete = draft.items.find(({ owner, due }) => owner && due);
      if (complete && draft.questions.length) draft.questions[0].itemId = complete.id;
    }],
  ];

  for (const [name, change] of regressions) {
    await t.test(name, async () => {
      const lines = [];
      const passed = await evaluateFollowUps((items) => {
        const draft = sampleDraft(items);
        change(draft);
        return draft;
      }, (line) => lines.push(line));
      assert.equal(passed, false);
      assert.ok(lines.some((line) => line.includes("rejected")));
      assert.doesNotMatch(lines.join("\n"), /synthetic canary/);
    });
  }
});

test("a valid citation without a usable question earns no coverage for the draft", async (t) => {
  const invalid = [
    ["missing text", undefined],
    ["blank text", "    "],
    ["punctuation only", "????"],
    ["statement", "Synthetic canary."],
    ["multiple lines", "Synthetic canary\nWhen is this due?"],
    ["too long", "a".repeat(200) + "?"],
  ];
  for (const [name, question] of invalid) {
    await t.test(name, async () => {
      const lines = [];
      const passed = await evaluateFollowUps((items) => {
        const draft = sampleDraft(items);
        if (items.length === 3) draft.questions.push({ itemId: items[1].id, question });
        return draft;
      }, (line) => lines.push(line.trim()));

      assert.equal(passed, false);
      assert.ok(lines.includes("Accepted model drafts  2/3"));
      assert.ok(lines.includes("Eligible item coverage across all cases  2/5"));
      assert.doesNotMatch(lines.join("\n"), /synthetic canary/i);
    });
  }
});

test("coverage excludes an entire draft if even one citation is invalid", async () => {
  const lines = [];
  const passed = await evaluateFollowUps((items) => {
    const draft = sampleDraft(items);
    if (items.length === 3) draft.questions.push({ itemId: "unknown", question: "Who owns this?" });
    return draft;
  }, (line) => lines.push(line.trim()));

  assert.equal(passed, false);
  assert.ok(lines.includes("Accepted drafts  3/4"));
  assert.ok(lines.includes("Eligible item coverage across all cases  2/5"));
});

test("a stale worker cannot overwrite the recovered job", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "follow-up-lease-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  process.env.DATABASE_PATH = join(temp, "lease.sqlite");
  const note = saveExtraction("Example", [{ title: "Check exports", owner: null, due: null }]);
  const start = Date.now() + 100;

  const queued = enqueueFollowUp(note.id);
  assert.equal(enqueueFollowUp(note.id).id, queued.id, "active enqueue should be idempotent");
  const first = claimFollowUp(start);
  assert.equal(first.id, queued.id);
  assert.equal(claimFollowUp(start + 10_000), null);

  const second = claimFollowUp(start + 31_000);
  assert.equal(second.id, first.id);
  assert.notEqual(second.token, first.token);
  assert.equal(second.attempts, 2);
  const draft = { subject: "Follow-up", introduction: "Here is the list.", questions: [], items: second.items };
  assert.equal(completeFollowUp(first, draft, start + 31_000), false);
  assert.equal(failFollowUp(second, "Temporary error", true, start + 31_000), true);
  assert.equal(readFollowUp(note.id).status, "queued");
  assert.equal(claimFollowUp(start + 32_000), null);

  const third = claimFollowUp(start + 33_000);
  assert.equal(third.attempts, 3);
  assert.equal(claimFollowUp(start + 64_000), null);
  assert.equal(readFollowUp(note.id).status, "failed");
  assert.equal(completeFollowUp(third, draft, start + 65_000), false);
  assert.notEqual(enqueueFollowUp(note.id).id, queued.id);
});

test("production app and worker handle retries, verified citations and private notes", { timeout: 35_000 }, async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "follow-up-api-"));
  const database = join(temp, "workflow.sqlite");
  const provider = await startProvider();
  let worker;
  let workerClosed;
  let app;
  t.after(async () => {
    worker?.kill("SIGTERM");
    await Promise.all([workerClosed, app?.stop(), provider.close()]);
    await rm(temp, { recursive: true, force: true });
  });

  async function request(path, status, options) {
    const response = await fetch(app.url + path, { ...options, signal: AbortSignal.timeout(5_000) });
    const text = await response.text();
    assert.equal(response.status, status, text);
    return JSON.parse(text);
  }

  async function eventually(path, ready) {
    const deadline = Date.now() + 6_000;
    while (Date.now() < deadline) {
      const { followUp } = await request(path, 200);
      if (ready(followUp)) return followUp;
      await delay(50);
    }
    assert.fail("Follow-up did not reach the expected status");
  }

  const modelEnv = { LLM_BASE_URL: provider.baseUrl, LLM_MODEL: "fixture-model", LLM_API_KEY: "fixture-key" };
  app = await startApp(database, modelEnv);
  const { note } = await request("/notes/extract", 201, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: [
      "Confidential discussion: ARR figures.",
      "- Ana will check exports.",
      "- Lee will review the budget by Thursday.",
      "- Ben will send the PDF by Friday.",
    ].join("\n") }),
  });
  assert.equal(provider.requests.length, 0);
  assert.equal(note.items.length, 3);
  const [open, assigned, closed] = note.items;
  await request(`/api/items/${closed.id}`, 200, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: '{"done":true}',
  });

  const path = `/api/notes/${note.id}/follow-up`;
  const queueOptions = { method: "POST", headers: { "x-follow-up-intent": "draft" } };
  await request(path, 403, { method: "POST" });
  assert.equal((await request(path, 200)).followUp, null);
  const { followUp: queued } = await request(path, 202, queueOptions);
  assert.equal(queued.status, "queued");
  assert.equal((await request(path, 202, queueOptions)).followUp.id, queued.id);
  assert.equal(provider.requests.length, 0);

  await app.stop();
  app = await startApp(database, modelEnv);
  assert.equal((await request(path, 200)).followUp.id, queued.id);
  provider.reply({ status: 503, body: "{}" });
  worker = spawn(process.execPath, ["scripts/follow-up-worker.mjs"], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, ...modelEnv, DATABASE_PATH: database },
    stdio: "ignore",
  });
  workerClosed = once(worker, "exit");

  await eventually(path, (job) => job.status === "queued" && job.attempts === 1);
  const good = {
    subject: "Meeting follow-up",
    introduction: "Here are the open items.",
    questions: [{ itemId: open.id, question: "When should the export check be done?" }],
  };
  provider.reply({ body: completionBody(JSON.stringify(good)) });
  const result = await eventually(path, (job) => job.status === "ready");
  const { id, title, owner, due } = open;
  const source = { id, title, owner, due };
  const assignedSource = { id: assigned.id, title: assigned.title, owner: assigned.owner, due: assigned.due };
  assert.equal(result.attempts, 2);
  assert.deepEqual(result.draft, { ...good, items: [source, assignedSource] });
  assert.equal(provider.requests.length, 2);
  for (const { body } of provider.requests) {
    assert.deepEqual(JSON.parse(body.messages.find(({ role }) => role === "user").content), [source]);
    assert.doesNotMatch(JSON.stringify(body), /Confidential discussion|review the budget|send the PDF/i);
  }

  const invalid = { ...good, questions: [{ itemId: assigned.id, question: "Can this be confirmed?" }] };
  provider.reply({ body: completionBody(JSON.stringify(invalid)) });
  const { followUp: regenerated } = await request(path, 202, queueOptions);
  assert.notEqual(regenerated.id, queued.id);
  const failed = await eventually(path, (job) => job.status === "failed");
  assert.equal(failed.attempts, 1);
  assert.match(failed.error, /cited an unknown, complete, or repeated action item/);
  assert.deepEqual(failed.draft, result.draft, "a failed refresh must preserve the previous draft");
  assert.equal(provider.requests.length, 3);

  provider.reply({ body: completionBody(JSON.stringify({ ...good, questions: [] })) });
  const { followUp: emptyRegeneration } = await request(path, 202, queueOptions);
  const emptyDraftFailure = await eventually(path, (job) => job.id === emptyRegeneration.id && job.status === "failed");
  assert.equal(emptyDraftFailure.attempts, 1);
  assert.match(emptyDraftFailure.error, /did not ask a question/);
  assert.deepEqual(emptyDraftFailure.draft, result.draft);
  assert.equal(provider.requests.length, 4);

  const punctuation = { ...good, questions: [{ itemId: open.id, question: "????" }] };
  provider.reply({ body: completionBody(JSON.stringify(punctuation)) });
  const { followUp: refresh } = await request(path, 202, queueOptions);
  const invalidText = await eventually(path, (job) =>
    job.id === refresh.id && (job.status === "ready" || job.status === "failed"));
  assert.equal(invalidText.status, "failed");
  assert.equal(invalidText.attempts, 1);
  assert.match(invalidText.error, /invalid follow-up draft/);
  assert.deepEqual(invalidText.draft, result.draft);
});
