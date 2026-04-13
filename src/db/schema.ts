/**
 * SQLite schema — same structure as the mobile app, adapted for sql.js.
 */
import { getDb } from './sqljs';

export async function initSchema(): Promise<void> {
  const db = await getDb();

  // Core pages table
  db.exec(`
    CREATE TABLE IF NOT EXISTS pages (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      url         TEXT    NOT NULL UNIQUE,
      title       TEXT    NOT NULL DEFAULT '',
      domain      TEXT    NOT NULL DEFAULT '',
      category    TEXT    NOT NULL DEFAULT 'other',
      visit_count INTEGER NOT NULL DEFAULT 1,
      last_visit  TEXT,
      content_hash TEXT,
      created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // FTS5 virtual table for full-text search.
  // The default sql.js WASM build does not include FTS5, so creation is
  // best-effort. Keyword search falls back to LIKE when this table is absent.
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
        title, url, domain, category,
        content='pages',
        content_rowid='id'
      );
    `);

    // Triggers to keep FTS in sync
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS pages_ai AFTER INSERT ON pages BEGIN
        INSERT INTO pages_fts(rowid, title, url, domain, category)
          VALUES (new.id, new.title, new.url, new.domain, new.category);
      END;
    `);
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS pages_ad AFTER DELETE ON pages BEGIN
        INSERT INTO pages_fts(pages_fts, rowid, title, url, domain, category)
          VALUES ('delete', old.id, old.title, old.url, old.domain, old.category);
      END;
    `);
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS pages_au AFTER UPDATE ON pages BEGIN
        INSERT INTO pages_fts(pages_fts, rowid, title, url, domain, category)
          VALUES ('delete', old.id, old.title, old.url, old.domain, old.category);
        INSERT INTO pages_fts(rowid, title, url, domain, category)
          VALUES (new.id, new.title, new.url, new.domain, new.category);
      END;
    `);
  } catch {
    console.warn('FTS5 not available in this sql.js build — keyword search will use LIKE fallback');
  }

  // Chunks — text + optional vector embedding
  db.exec(`
    CREATE TABLE IF NOT EXISTS chunks (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      chunk_text TEXT    NOT NULL,
      embedding  TEXT,
      created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_chunks_page ON chunks(page_id);`);

  // Persistent memories
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      content    TEXT    NOT NULL,
      category   TEXT    NOT NULL DEFAULT 'insight',
      importance INTEGER NOT NULL DEFAULT 3,
      source     TEXT    NOT NULL DEFAULT 'chat',
      created_at TEXT    NOT NULL DEFAULT (datetime('now')),
      last_used  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Compiled knowledge (topic summaries)
  db.exec(`
    CREATE TABLE IF NOT EXISTS compiled_knowledge (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      topic        TEXT    NOT NULL UNIQUE,
      summary      TEXT    NOT NULL,
      evidence_count INTEGER NOT NULL DEFAULT 0,
      last_updated TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Conversation history
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversation_history (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      role       TEXT NOT NULL,
      content    TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Ingest log
  db.exec(`
    CREATE TABLE IF NOT EXISTS ingest_log (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      filename    TEXT NOT NULL,
      format      TEXT NOT NULL,
      entries_in  INTEGER NOT NULL DEFAULT 0,
      entries_new INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Notes — daily (auto-generated from browsing) + manual (user-written)
  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      type         TEXT    NOT NULL DEFAULT 'daily',
      date         TEXT,
      title        TEXT    NOT NULL DEFAULT '',
      body         TEXT    NOT NULL DEFAULT '',
      tags         TEXT    NOT NULL DEFAULT '[]',
      source_urls  TEXT    NOT NULL DEFAULT '[]',
      generated_at TEXT,
      created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // One daily note per calendar day
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_notes_daily_date
      ON notes(date) WHERE type = 'daily';
  `);

  // Migration: add memory_synced_at if it doesn't exist yet
  // SQLite doesn't support IF NOT EXISTS on ALTER TABLE, so we catch the duplicate-column error.
  try {
    db.exec(`ALTER TABLE notes ADD COLUMN memory_synced_at TEXT DEFAULT NULL`);
  } catch { /* column already exists */ }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notes_type ON notes(type);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notes_date ON notes(date);`);

  // Flush after schema init
  await db.flush();
}
