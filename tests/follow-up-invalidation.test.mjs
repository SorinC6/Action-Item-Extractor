import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { getDatabase, listNotes, saveExtraction, setItemDone } from "../lib/db.ts";
import {
  claimFollowUp, completeFollowUp, enqueueFollowUp, failFollowUp, readFollowUp,
} from "../lib/follow-up-store.ts";

const directory = await mkdtemp(join(tmpdir(), "follow-up-changes-"));
process.env.DATABASE_PATH = join(directory, "test.sqlite");
after(async () => {
  getDatabase().close();
  await rm(directory, { recursive: true, force: true });
});

function checklist() {
  return saveExtraction("Example release", [
    { title: "Check sample export", owner: null, due: "Friday" },
    { title: "Review sample labels", owner: "Jo", due: null },
  ]);
}

test("completing an item stops a queued retry without affecting other notes", () => {
  const note = checklist();
  const other = checklist();
  const [first, second] = note.items;
  enqueueFollowUp(note.id);
  const claim = claimFollowUp();
  assert.equal(failFollowUp(claim, "Temporary error", true), true);
  const unrelated = enqueueFollowUp(other.id);

  setItemDone(first.id, false);
  assert.equal(readFollowUp(note.id).status, "queued", "a repeated save is a no-op");
  setItemDone(first.id, true);
  const stopped = readFollowUp(note.id);
  assert.equal(stopped.status, "failed");
  assert.match(stopped.error, /checklist changed/i);
  assert.deepEqual(readFollowUp(other.id), unrelated);
  const otherClaim = claimFollowUp();
  assert.equal(otherClaim.id, unrelated.id);
  failFollowUp(otherClaim, "End of example", false);
  assert.equal(claimFollowUp(Date.now() + 2_000), null, "no outdated retry after backoff");

  const fresh = enqueueFollowUp(note.id);
  assert.notEqual(fresh.id, claim.id);
  const replacement = claimFollowUp();
  assert.deepEqual(replacement.items.map(({ id }) => id), [second.id]);
  failFollowUp(replacement, "End of example", false);
});

test("reopening an item revokes the running job and preserves the previous draft", () => {
  const note = checklist();
  const [first] = note.items;
  setItemDone(first.id, true);
  enqueueFollowUp(note.id);
  const original = claimFollowUp();
  const draft = { subject: "Follow-up", introduction: "Open tasks", items: original.items, questions: [] };
  assert.equal(completeFollowUp(original, draft), true);

  enqueueFollowUp(note.id);
  const running = claimFollowUp();
  setItemDone(first.id, false);
  const job = getDatabase().prepare(`
    SELECT snapshot, lease_until, lease_token FROM follow_up_jobs WHERE note_id = ?
  `).get(note.id);
  assert.deepEqual(JSON.parse(job.snapshot), []);
  assert.equal(job.lease_until, null);
  assert.equal(job.lease_token, null);
  assert.equal(completeFollowUp(running, { ...draft, subject: "Stale result" }), false);
  assert.equal(failFollowUp(running, "Temporary error", true), false);
  const stopped = readFollowUp(note.id);
  assert.equal(stopped.status, "failed");
  assert.deepEqual(stopped.draft, draft);
});

test("a failed invalidation rolls back the completion change", () => {
  const note = checklist();
  const queued = enqueueFollowUp(note.id);
  const db = getDatabase();
  db.exec(`
    CREATE TEMP TRIGGER reject_job_update BEFORE UPDATE ON follow_up_jobs
    BEGIN SELECT RAISE(ABORT, 'example failure'); END;
  `);
  try {
    assert.throws(() => setItemDone(note.items[0].id, true), /example failure/);
    assert.deepEqual(listNotes().find(({ id }) => id === note.id), note);
    assert.deepEqual(readFollowUp(note.id), queued);
  } finally {
    db.exec("DROP TRIGGER reject_job_update");
    setItemDone(note.items[0].id, true);
  }
});
