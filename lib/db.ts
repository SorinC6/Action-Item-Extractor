import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ActionItem, ExtractedItem, Note } from "./contracts";

let database: DatabaseSync | undefined;

export function getDatabase() {
  if (database) return database;
  const path = resolve(/* turbopackIgnore: true */ process.env.DATABASE_PATH || "data/action-items.sqlite");
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA busy_timeout = 75;
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS action_items (
        id TEXT PRIMARY KEY,
        note_id TEXT NOT NULL REFERENCES notes(id),
        position INTEGER NOT NULL,
        title TEXT NOT NULL,
        owner TEXT,
        due TEXT,
        done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
        UNIQUE (note_id, position)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS follow_up_jobs (
        note_id TEXT PRIMARY KEY NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        id TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'ready', 'failed')),
        snapshot TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        available_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        lease_until INTEGER,
        lease_token TEXT,
        result TEXT,
        error TEXT
      ) STRICT;
    `);
  } catch (error) {
    db.close();
    throw error;
  }
  database = db;
  return db;
}

type ItemRow = Omit<ActionItem, "done"> & { done: 0 | 1 };
type JoinedRow = {
  note_id: string;
  note_text: string;
  created_at: string;
} & ({ id: null } | ItemRow);

function toItem(row: ItemRow): ActionItem {
  return { id: row.id, title: row.title, owner: row.owner, due: row.due, done: row.done === 1 };
}

export function listNotes(): Note[] {
  const rows = getDatabase().prepare(`
    SELECT n.id AS note_id, n.text AS note_text, n.created_at,
           a.id, a.title, a.owner, a.due, a.done
    FROM notes AS n
    LEFT JOIN action_items AS a ON a.note_id = n.id
    ORDER BY n.created_at DESC, n.id DESC, a.position ASC
  `).all() as JoinedRow[];

  const notes = new Map<string, Note>();
  for (const row of rows) {
    let note = notes.get(row.note_id);
    if (!note) {
      note = { id: row.note_id, text: row.note_text, createdAt: row.created_at, items: [] };
      notes.set(note.id, note);
    }
    if (row.id !== null) note.items.push(toItem(row));
  }
  return [...notes.values()];
}

function writeTransaction<T>(write: (db: DatabaseSync) => T): T {
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = write(db);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function insertNote(db: DatabaseSync, id: string, text: string, items: ExtractedItem[]): Note {
  const note: Note = {
    id,
    text,
    createdAt: new Date().toISOString(),
    items: items.map((item) => ({ ...item, id: randomUUID(), done: false })),
  };
  db.prepare("INSERT INTO notes (id, text, created_at) VALUES (?, ?, ?)")
    .run(note.id, note.text, note.createdAt);
  const insert = db.prepare(`
    INSERT INTO action_items (id, note_id, position, title, owner, due)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  note.items.forEach((item, position) => {
    insert.run(item.id, note.id, position, item.title, item.owner, item.due);
  });
  return note;
}

export function saveExtraction(text: string, extracted: ExtractedItem[]): Note {
  return writeTransaction((db) => insertNote(db, randomUUID(), text, extracted));
}

type ReviewedSaveResult = { status: "saved" | "existing"; note: Note } | { status: "conflict" };

export function saveReviewedNote(reviewId: string, text: string, items: ExtractedItem[]): ReviewedSaveResult {
  return writeTransaction((db) => {
    const row = db.prepare("SELECT text, created_at FROM notes WHERE id = ?").get(reviewId) as
      { text: string; created_at: string } | undefined;
    if (!row) return { status: "saved", note: insertNote(db, reviewId, text, items) };
    if (row.text !== text) return { status: "conflict" };

    // Completion can change after the first save and is outside the review payload.
    const existing = (db.prepare(`
      SELECT id, title, owner, due, done FROM action_items WHERE note_id = ? ORDER BY position
    `).all(reviewId) as ItemRow[]).map(toItem);
    if (existing.length !== items.length || existing.some(({ title, owner, due }, index) => {
      const expected = items[index];
      return title !== expected.title || owner !== expected.owner || due !== expected.due;
    })) return { status: "conflict" };

    return { status: "existing", note: { id: reviewId, text, createdAt: row.created_at, items: existing } };
  });
}

export function setItemDone(id: string, done: boolean): ActionItem | undefined {
  return writeTransaction((db) => {
    const row = db.prepare(`
      SELECT note_id, id, title, owner, due, done FROM action_items WHERE id = ?
    `).get(id) as (ItemRow & { note_id: string }) | undefined;
    if (!row) return undefined;
    const item = toItem(row);
    if (item.done === done) return item;

    db.prepare("UPDATE action_items SET done = ? WHERE id = ?").run(done ? 1 : 0, id);
    // Revoke the old snapshot and lease in the same commit, keeping the last successful draft.
    db.prepare(`
      UPDATE follow_up_jobs
      SET status = 'failed', snapshot = '[]', updated_at = ?, error = ?,
          lease_until = NULL, lease_token = NULL
      WHERE note_id = ? AND status IN ('queued', 'running')
    `).run(Date.now(), "Drafting stopped because the checklist changed.", row.note_id);
    return { ...item, done };
  });
}
