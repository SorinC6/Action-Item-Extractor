import { randomUUID } from "node:crypto";
import { getDatabase } from "./db.ts";
import type { FollowUp, FollowUpDraft, FollowUpSource, FollowUpStatus } from "./follow-up-contracts.ts";

const MAX_ATTEMPTS = 3;
const LEASE_MS = 30_000;

type JobRow = {
  id: string;
  status: FollowUpStatus;
  attempts: number;
  updated_at: number;
  error: string | null;
  result: string | null;
};

type ClaimedRow = { id: string; attempts: number; snapshot: string };
export type FollowUpClaim = { id: string; token: string; attempts: number; items: FollowUpSource[] };

function toFollowUp(row: JobRow): FollowUp {
  return {
    id: row.id,
    status: row.status,
    attempts: row.attempts,
    updatedAt: row.updated_at,
    error: row.error,
    draft: row.result ? JSON.parse(row.result) as FollowUpDraft : null,
  };
}

export function readFollowUp(noteId: string): FollowUp | null | undefined {
  const db = getDatabase();
  if (!db.prepare("SELECT 1 FROM notes WHERE id = ?").get(noteId)) return undefined;
  const row = db.prepare("SELECT * FROM follow_up_jobs WHERE note_id = ?").get(noteId) as JobRow | undefined;
  return row ? toFollowUp(row) : null;
}

export function enqueueFollowUp(noteId: string): FollowUp | "empty" | undefined {
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = readFollowUp(noteId);
    if (existing === undefined || existing?.status === "queued" || existing?.status === "running") return existing;

    const items = db.prepare(`
      SELECT id, title, owner, due
      FROM action_items
      WHERE note_id = ? AND done = 0
      ORDER BY position
    `).all(noteId) as FollowUpSource[];
    if (items.length === 0) return "empty";
    const now = Date.now();
    const row = db.prepare(`
      INSERT INTO follow_up_jobs (note_id, id, status, snapshot, updated_at, available_at)
      VALUES (?, ?, 'queued', ?, ?, ?)
      ON CONFLICT(note_id) DO UPDATE SET
        id = excluded.id, status = 'queued', snapshot = excluded.snapshot,
        updated_at = excluded.updated_at, available_at = excluded.available_at,
        attempts = 0, lease_until = NULL, lease_token = NULL, error = NULL
      RETURNING *
    `).get(noteId, randomUUID(), JSON.stringify(items), now, now) as JobRow;
    db.exec("COMMIT");
    return toFollowUp(row);
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
  }
}

export function claimFollowUp(now = Date.now()): FollowUpClaim | null {
  const db = getDatabase();
  const token = randomUUID();
  db.prepare(`
    UPDATE follow_up_jobs
    SET status = 'failed', updated_at = ?, lease_until = NULL, lease_token = NULL, error = ?
    WHERE status = 'running' AND lease_until <= ? AND attempts >= ?
  `).run(now, "The worker stopped before the final attempt finished.", now, MAX_ATTEMPTS);
  const row = db.prepare(`
    UPDATE follow_up_jobs
    SET status = 'running', attempts = attempts + 1, updated_at = ?,
        lease_until = ?, lease_token = ?, error = NULL
    WHERE note_id = (
      SELECT note_id FROM follow_up_jobs
      WHERE attempts < ? AND (
        (status = 'queued' AND available_at <= ?) OR (status = 'running' AND lease_until <= ?)
      )
      ORDER BY available_at, note_id LIMIT 1
    )
    RETURNING id, attempts, snapshot
  `).get(now, now + LEASE_MS, token, MAX_ATTEMPTS, now, now) as ClaimedRow | undefined;
  return row ? { id: row.id, attempts: row.attempts, token, items: JSON.parse(row.snapshot) as FollowUpSource[] } : null;
}

export function completeFollowUp(claim: FollowUpClaim, draft: FollowUpDraft, now = Date.now()): boolean {
  const result = getDatabase().prepare(`
    UPDATE follow_up_jobs
    SET status = 'ready', result = ?, updated_at = ?, lease_until = NULL, lease_token = NULL, error = NULL
    WHERE id = ? AND lease_token = ? AND status = 'running'
  `).run(JSON.stringify(draft), now, claim.id, claim.token);
  return result.changes > 0;
}

export function failFollowUp(claim: FollowUpClaim, message: string, retryable: boolean, now = Date.now()): boolean {
  const retry = retryable && claim.attempts < MAX_ATTEMPTS;
  const result = getDatabase().prepare(`
    UPDATE follow_up_jobs
    SET status = ?, updated_at = ?, available_at = ?, lease_until = NULL, lease_token = NULL, error = ?
    WHERE id = ? AND lease_token = ? AND status = 'running'
  `).run(retry ? "queued" : "failed", now, now + 1000 * 2 ** (claim.attempts - 1), message, claim.id, claim.token);
  return result.changes > 0;
}
