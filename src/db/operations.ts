/**
 * Database operations — adapted from the mobile app to use the sql.js WrappedDb.
 * All functions remain async (wrapping sync sql.js calls) for API consistency.
 */
import { getDb } from './sqljs';
import { PageEntry } from '../parsers';
import { extractDomain, categorize } from '../utils/categorize';
import { embedAll } from '../ai/embeddings';
import { Memory, KnowledgeTopic, BrainStats } from '../ai/chat';

// ── Import pages ──────────────────────────────────────────────────────────────

export interface ImportResult {
  total: number;
  inserted: number;
  updated: number;
}

function makeChunkText(entry: PageEntry, domain: string, category: string): string {
  return `${entry.title} ${domain} ${category} ${entry.url}`.trim();
}

function contentHash(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h << 5) + h) ^ url.charCodeAt(i);
  return (h >>> 0).toString(16);
}

export async function importEntries(
  entries: PageEntry[],
  embeddingApiKey: string | null,
  onProgress?: (done: number, total: number, phase: string) => void
): Promise<ImportResult> {
  const db = await getDb();
  let inserted = 0;
  let updated = 0;

  // Deduplicate by URL
  const byUrl = new Map<string, PageEntry>();
  for (const e of entries) {
    const existing = byUrl.get(e.url);
    if (existing) {
      existing.visit_count += e.visit_count;
      if (e.last_visit && (!existing.last_visit || e.last_visit > existing.last_visit))
        existing.last_visit = e.last_visit;
    } else {
      byUrl.set(e.url, { ...e });
    }
  }

  const unique = Array.from(byUrl.values());
  const total = unique.length;

  // Phase 1 — upsert pages
  for (let i = 0; i < unique.length; i++) {
    const e = unique[i];
    const domain = extractDomain(e.url);
    const category = categorize(e.url, e.title);
    const hash = contentHash(e.url);

    const existing = db.getFirst<{ id: number; visit_count: number }>(
      'SELECT id, visit_count FROM pages WHERE url = ?',
      [e.url]
    );

    if (existing) {
      db.run(
        `UPDATE pages SET title=?, domain=?, category=?, visit_count=?, last_visit=?, content_hash=? WHERE id=?`,
        [e.title || '', domain, category, existing.visit_count + e.visit_count,
         e.last_visit ?? null, hash, existing.id]
      );
      updated++;
    } else {
      db.run(
        `INSERT INTO pages (url, title, domain, category, visit_count, last_visit, content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [e.url, e.title || '', domain, category, e.visit_count, e.last_visit ?? null, hash]
      );
      inserted++;
    }

    if (i % 100 === 0) onProgress?.(i, total, 'Importing pages');
  }
  onProgress?.(total, total, 'Pages imported');

  // Phase 2 — generate embeddings
  if (embeddingApiKey) {
    const withoutEmbedding = db.getAll<{
      id: number; title: string; url: string; domain: string; category: string;
    }>(
      `SELECT p.id, p.title, p.url, p.domain, p.category
       FROM pages p LEFT JOIN chunks c ON c.page_id = p.id
       WHERE c.id IS NULL`
    );

    if (withoutEmbedding.length > 0) {
      const texts = withoutEmbedding.map((p) =>
        makeChunkText({ url: p.url as string, title: p.title as string, visit_count: 1 },
          p.domain as string, p.category as string)
      );

      const embeddings = await embedAll(texts, embeddingApiKey, (done, total) => {
        onProgress?.(done, total, 'Generating embeddings');
      });

      for (let i = 0; i < withoutEmbedding.length; i++) {
        db.run(
          'INSERT OR REPLACE INTO chunks (page_id, chunk_text, embedding) VALUES (?, ?, ?)',
          [withoutEmbedding[i].id as number, texts[i], JSON.stringify(embeddings[i])]
        );
      }
      onProgress?.(withoutEmbedding.length, withoutEmbedding.length, 'Embeddings done');
    }
  }

  await db.flush();
  return { total: unique.length, inserted, updated };
}

// ── Stats ─────────────────────────────────────────────────────────────────────

export async function getStats(): Promise<BrainStats> {
  const db = await getDb();

  const totals = db.getFirst<{ pages: number; total_visits: number }>(
    'SELECT COUNT(*) AS pages, COALESCE(SUM(visit_count), 0) AS total_visits FROM pages'
  );
  const cats = db.getAll<{ category: string; count: number }>(
    'SELECT category, COUNT(*) AS count FROM pages GROUP BY category ORDER BY count DESC'
  );
  const domains = db.getAll<{ domain: string; visits: number }>(
    'SELECT domain, SUM(visit_count) AS visits FROM pages GROUP BY domain ORDER BY visits DESC LIMIT 10'
  );
  const dates = db.getFirst<{ oldest: string | null; newest: string | null }>(
    'SELECT MIN(last_visit) AS oldest, MAX(last_visit) AS newest FROM pages WHERE last_visit IS NOT NULL'
  );

  const categories: Record<string, number> = {};
  for (const c of cats) categories[c.category as string] = c.count as number;

  return {
    pages: (totals?.pages as number) ?? 0,
    total_visits: (totals?.total_visits as number) ?? 0,
    categories,
    top_domains: domains.map((d) => ({ domain: d.domain as string, visits: d.visits as number })),
    oldest_visit: (dates?.oldest as string) ?? null,
    newest_visit: (dates?.newest as string) ?? null,
  };
}

// ── Memories ──────────────────────────────────────────────────────────────────

export async function saveMemory(
  content: string, category: string, importance: number, source = 'chat'
): Promise<void> {
  const db = await getDb();
  db.run(
    `INSERT INTO memories (content, category, importance, source) VALUES (?, ?, ?, ?)`,
    [content, category, Math.min(5, Math.max(1, importance)), source]
  );
  await db.flush();
}

export async function updateMemory(
  id: number, content: string, category: string, importance: number
): Promise<void> {
  const db = await getDb();
  db.run(
    `UPDATE memories SET content=?, category=?, importance=?, last_used=datetime('now') WHERE id=?`,
    [content, category, Math.min(5, Math.max(1, importance)), id]
  );
  await db.flush();
}

export async function listMemories(limit = 50): Promise<Memory[]> {
  const db = await getDb();
  return db.getAll<{ id: number; content: string; category: string; importance: number }>(
    'SELECT id, content, category, importance FROM memories ORDER BY importance DESC, last_used DESC LIMIT ?',
    [limit]
  ) as Memory[];
}

export async function getTopMemories(limit = 20): Promise<Memory[]> {
  const db = await getDb();
  const rows = db.getAll<{ content: string; category: string; importance: number }>(
    `SELECT content, category, importance FROM memories
     ORDER BY importance DESC, last_used DESC LIMIT ?`,
    [limit]
  );
  db.run(
    `UPDATE memories SET last_used = datetime('now') WHERE id IN (
      SELECT id FROM memories ORDER BY importance DESC LIMIT ?)`,
    [limit]
  );
  return rows as Memory[];
}

export async function deleteMemory(id: number): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM memories WHERE id = ?', [id]);
  await db.flush();
}

export async function clearMemories(): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM memories');
  await db.flush();
}

// ── Compiled knowledge ────────────────────────────────────────────────────────

export async function upsertKnowledge(topic: string, summary: string, evidenceCount: number): Promise<void> {
  const db = await getDb();
  db.run(
    `INSERT INTO compiled_knowledge (topic, summary, evidence_count, last_updated)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(topic) DO UPDATE SET
       summary = excluded.summary,
       evidence_count = excluded.evidence_count,
       last_updated = excluded.last_updated`,
    [topic, summary, evidenceCount]
  );
}

export async function getKnowledge(limit = 20): Promise<KnowledgeTopic[]> {
  const db = await getDb();
  return db.getAll<{ topic: string; summary: string; evidence_count: number }>(
    'SELECT topic, summary, evidence_count FROM compiled_knowledge ORDER BY evidence_count DESC LIMIT ?',
    [limit]
  ) as KnowledgeTopic[];
}

// ── Conversation history ──────────────────────────────────────────────────────

export async function saveMessage(role: 'user' | 'assistant', content: string): Promise<void> {
  const db = await getDb();
  db.run('INSERT INTO conversation_history (role, content) VALUES (?, ?)', [role, content]);
}

export async function getHistory(limit = 20): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  const db = await getDb();
  const rows = db.getAll<{ role: string; content: string }>(
    'SELECT role, content FROM conversation_history ORDER BY created_at DESC LIMIT ?',
    [limit]
  );
  return rows.reverse() as Array<{ role: 'user' | 'assistant'; content: string }>;
}

export async function clearHistory(): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM conversation_history');
  await db.flush();
}

// ── Ingest log ────────────────────────────────────────────────────────────────

export async function logIngest(filename: string, format: string, entriesIn: number, entriesNew: number): Promise<void> {
  const db = await getDb();
  db.run(
    'INSERT INTO ingest_log (filename, format, entries_in, entries_new) VALUES (?, ?, ?, ?)',
    [filename, format, entriesIn, entriesNew]
  );
}

// ── Notes ─────────────────────────────────────────────────────────────────────

export interface NoteRow {
  id: number;
  type: 'daily' | 'manual';
  date: string | null;
  title: string;
  body: string;
  tags: string[];
  source_urls: string[];
  generated_at: string | null;
  created_at: string;
  updated_at: string;
}

function parseNoteRow(r: {
  id: number; type: string; date: string | null; title: string;
  body: string; tags: string; source_urls: string;
  generated_at: string | null; created_at: string; updated_at: string;
}): NoteRow {
  return {
    ...r,
    type: r.type as 'daily' | 'manual',
    tags: JSON.parse(r.tags as string),
    source_urls: JSON.parse(r.source_urls as string),
  };
}

/** Pages whose last_visit falls on a given calendar date (YYYY-MM-DD). */
export async function getPagesForDate(dateStr: string): Promise<Array<{
  id: number; url: string; title: string; domain: string; category: string; visits: number;
}>> {
  const db = await getDb();
  return db.getAll<{ id: number; url: string; title: string; domain: string; category: string; visits: number }>(
    `SELECT id, url, title, domain, category, visit_count AS visits
     FROM pages
     WHERE substr(last_visit, 1, 10) = ?
     ORDER BY visit_count DESC`,
    [dateStr]
  ) as Array<{ id: number; url: string; title: string; domain: string; category: string; visits: number }>;
}

/** Distinct calendar dates that appear in the pages table, newest first. */
export async function getAvailableDates(limit = 90): Promise<string[]> {
  const db = await getDb();
  const rows = db.getAll<{ date: string }>(
    `SELECT DISTINCT substr(last_visit, 1, 10) AS date
     FROM pages WHERE last_visit IS NOT NULL
     ORDER BY date DESC LIMIT ?`,
    [limit]
  );
  return rows.map((r) => r.date as string);
}

/** Insert a new note, returns the new row id. */
export async function saveNote(note: {
  type: 'daily' | 'manual';
  date?: string | null;
  title: string;
  body: string;
  tags: string[];
  source_urls: string[];
  generated_at?: string | null;
}): Promise<number> {
  const db = await getDb();
  db.run(
    `INSERT INTO notes (type, date, title, body, tags, source_urls, generated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      note.type,
      note.date ?? null,
      note.title,
      note.body,
      JSON.stringify(note.tags),
      JSON.stringify(note.source_urls),
      note.generated_at ?? null,
    ]
  );
  const row = db.getFirst<{ id: number }>('SELECT last_insert_rowid() AS id');
  await db.flush();
  return row?.id ?? -1;
}

/** Insert or replace the daily note for a given date (partial-index upsert). */
export async function upsertDailyNote(
  dateStr: string,
  body: string,
  tags: string[],
  source_urls: string[],
  generated_at: string
): Promise<void> {
  const db = await getDb();
  db.run(
    `INSERT INTO notes (type, date, title, body, tags, source_urls, generated_at, updated_at)
     VALUES ('daily', ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(date) WHERE type = 'daily' DO UPDATE SET
       body         = excluded.body,
       tags         = excluded.tags,
       source_urls  = excluded.source_urls,
       generated_at = excluded.generated_at,
       updated_at   = excluded.updated_at`,
    [dateStr, `Daily Note — ${dateStr}`, body, JSON.stringify(tags), JSON.stringify(source_urls), generated_at]
  );
  await db.flush();
}

/** Update editable fields of a note. */
export async function updateNote(
  id: number,
  partial: { title?: string; body?: string; tags?: string[]; source_urls?: string[] }
): Promise<void> {
  const db = await getDb();
  const fields: string[] = [];
  const params: (string | null | number)[] = [];
  if (partial.title !== undefined)       { fields.push('title = ?');       params.push(partial.title); }
  if (partial.body !== undefined)        { fields.push('body = ?');        params.push(partial.body); }
  if (partial.tags !== undefined)        { fields.push('tags = ?');        params.push(JSON.stringify(partial.tags)); }
  if (partial.source_urls !== undefined) { fields.push('source_urls = ?'); params.push(JSON.stringify(partial.source_urls)); }
  if (fields.length === 0) return;
  fields.push("updated_at = datetime('now')");
  params.push(id);
  db.run(`UPDATE notes SET ${fields.join(', ')} WHERE id = ?`, params);
  await db.flush();
}

/** List notes, newest first. */
export async function listNotes(opts: {
  type?: 'daily' | 'manual';
  limit?: number;
  offset?: number;
} = {}): Promise<NoteRow[]> {
  const db = await getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (opts.type) { conditions.push('type = ?'); params.push(opts.type); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(opts.limit ?? 50, opts.offset ?? 0);
  const rows = db.getAll<{
    id: number; type: string; date: string | null; title: string;
    body: string; tags: string; source_urls: string;
    generated_at: string | null; created_at: string; updated_at: string;
  }>(
    `SELECT id, type, date, title, body, tags, source_urls, generated_at, created_at, updated_at
     FROM notes ${where}
     ORDER BY COALESCE(date, created_at) DESC
     LIMIT ? OFFSET ?`,
    params
  );
  return rows.map(parseNoteRow);
}

/** Fetch the daily note for a specific date, or null. */
export async function getNoteByDate(dateStr: string): Promise<NoteRow | null> {
  const db = await getDb();
  const row = db.getFirst<{
    id: number; type: string; date: string | null; title: string;
    body: string; tags: string; source_urls: string;
    generated_at: string | null; created_at: string; updated_at: string;
  }>(
    `SELECT id, type, date, title, body, tags, source_urls, generated_at, created_at, updated_at
     FROM notes WHERE type = 'daily' AND date = ?`,
    [dateStr]
  );
  return row ? parseNoteRow(row) : null;
}

export async function deleteNote(id: number): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM notes WHERE id = ?', [id]);
  await db.flush();
}

/** Most recent notes, used to add context to chat. */
export async function getRecentNotes(limit = 7): Promise<NoteRow[]> {
  return listNotes({ limit });
}

/** Notes that have content but haven't had memories extracted yet. */
export async function getUnsyncedNotes(): Promise<NoteRow[]> {
  const db = await getDb();
  const rows = db.getAll<{
    id: number; type: string; date: string | null; title: string;
    body: string; tags: string; source_urls: string;
    generated_at: string | null; created_at: string; updated_at: string;
  }>(
    `SELECT id, type, date, title, body, tags, source_urls, generated_at, created_at, updated_at
     FROM notes
     WHERE body != '' AND memory_synced_at IS NULL
     ORDER BY COALESCE(date, created_at) DESC`
  );
  return rows.map(parseNoteRow);
}

/** Mark a note as having had its memories extracted. */
export async function markNoteMemorySynced(id: number): Promise<void> {
  const db = await getDb();
  db.run(`UPDATE notes SET memory_synced_at = datetime('now') WHERE id = ?`, [id]);
  await db.flush();
}

/** Increment evidence_count for a topic in compiled_knowledge (inserts on first sight). */
export async function incrementEntityEvidence(topic: string, dateHint: string): Promise<void> {
  const db = await getDb();
  db.run(
    `INSERT INTO compiled_knowledge (topic, summary, evidence_count, last_updated)
     VALUES (?, ?, 1, datetime('now'))
     ON CONFLICT(topic) DO UPDATE SET
       evidence_count = evidence_count + 1,
       last_updated   = datetime('now')`,
    [topic, `First seen: ${dateHint}`]
  );
}
