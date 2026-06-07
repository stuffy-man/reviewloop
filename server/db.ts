import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

// ── SQLite + Drizzle handle ──────────────────────────────────────────────────
// One shared `db` instance used by storage.ts and settings-store.ts so we don't
// open multiple connections to the same file.
const sqlite = new Database("data.db");
sqlite.pragma("journal_mode = WAL");

// Bootstrap tables for the prototype (Drizzle Kit `db:push` also covers these).
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS commits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sha TEXT NOT NULL UNIQUE,
    repo TEXT NOT NULL DEFAULT 'stuffy-man/forge',
    branch TEXT NOT NULL DEFAULT 'master',
    message TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'Stuffy',
    committed_at TEXT NOT NULL,
    html_url TEXT,
    files TEXT NOT NULL DEFAULT '[]',
    additions INTEGER NOT NULL DEFAULT 0,
    deletions INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pulled',
    assessment TEXT,
    health TEXT,
    score INTEGER,
    error_message TEXT,
    created_at INTEGER NOT NULL,
    analyzed_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS next_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    commit_id INTEGER NOT NULL,
    category TEXT NOT NULL DEFAULT 'feature',
    priority TEXT NOT NULL DEFAULT 'medium',
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    rationale TEXT,
    decision TEXT NOT NULL DEFAULT 'pending',
    decided_title TEXT,
    decided_body TEXT,
    reviewer_note TEXT,
    issue_number INTEGER,
    issue_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

export const db = drizzle(sqlite);
