/**
 * Hybrid search: FTS5 keyword + cosine vector, fused with RRF + Ebbinghaus decay.
 * Adapted from the mobile app — uses the sql.js WrappedDb.
 */
import { getDb } from '../db/sqljs';
import { cosineSimilarity } from '../ai/embeddings';

export interface SearchResultRow {
  id: number;
  url: string;
  title: string;
  domain: string;
  category: string;
  visit_count: number;
  last_visit: string | null;
  score: number;
}

const RRF_K = 60;

function decayFactor(lastVisit: string | null, halfLifeDays = 180): number {
  if (!lastVisit) return 0.5;
  try {
    const days = (Date.now() - new Date(lastVisit).getTime()) / 86_400_000;
    return Math.exp(-days / halfLifeDays);
  } catch {
    return 0.5;
  }
}

function rrfScore(rank: number): number {
  return 1 / (RRF_K + rank);
}

async function keywordSearch(query: string, limit = 50): Promise<SearchResultRow[]> {
  const db = await getDb();
  const ftsQuery = query.trim().split(/\s+/).join(' ') + '*';
  try {
    const rows = db.getAll<{
      id: number; url: string; title: string; domain: string;
      category: string; visit_count: number; last_visit: string | null; rank: number;
    }>(
      `SELECT p.id, p.url, p.title, p.domain, p.category, p.visit_count, p.last_visit,
              pages_fts.rank AS rank
       FROM pages_fts
       JOIN pages p ON pages_fts.rowid = p.id
       WHERE pages_fts MATCH ?
       ORDER BY pages_fts.rank
       LIMIT ?`,
      [ftsQuery, limit]
    );
    return rows.map((r) => ({ ...r, score: 0 })) as SearchResultRow[];
  } catch {
    // FTS5 query may fail on special chars — fall back to LIKE
    const rows = db.getAll<{
      id: number; url: string; title: string; domain: string;
      category: string; visit_count: number; last_visit: string | null;
    }>(
      `SELECT id, url, title, domain, category, visit_count, last_visit FROM pages
       WHERE title LIKE ? OR url LIKE ? OR domain LIKE ?
       ORDER BY visit_count DESC LIMIT ?`,
      [`%${query}%`, `%${query}%`, `%${query}%`, limit]
    );
    return rows.map((r) => ({ ...r, score: 0 })) as SearchResultRow[];
  }
}

async function vectorSearch(queryEmbedding: number[], limit = 50): Promise<SearchResultRow[]> {
  const db = await getDb();
  const chunks = db.getAll<{ page_id: number; embedding: string }>(
    `SELECT page_id, embedding FROM chunks WHERE embedding IS NOT NULL`
  );
  if (chunks.length === 0) return [];

  const pageScores = new Map<number, number>();
  for (const chunk of chunks) {
    try {
      const vec: number[] = JSON.parse(chunk.embedding as string);
      const sim = cosineSimilarity(queryEmbedding, vec);
      const existing = pageScores.get(chunk.page_id as number) ?? -1;
      if (sim > existing) pageScores.set(chunk.page_id as number, sim);
    } catch { /* corrupt embedding */ }
  }

  const sorted = Array.from(pageScores.entries()).sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (sorted.length === 0) return [];

  const ids = sorted.map(([id]) => id);
  const placeholders = ids.map(() => '?').join(',');
  const pages = db.getAll<{
    id: number; url: string; title: string; domain: string;
    category: string; visit_count: number; last_visit: string | null;
  }>(`SELECT id, url, title, domain, category, visit_count, last_visit FROM pages WHERE id IN (${placeholders})`, ids);

  const scoreMap = new Map(sorted);
  return pages
    .map((p) => ({ ...p, score: scoreMap.get(p.id as number) ?? 0 }))
    .sort((a, b) => (b.score as number) - (a.score as number)) as SearchResultRow[];
}

export async function hybridSearch(
  query: string,
  queryEmbedding: number[] | null,
  limit = 15
): Promise<SearchResultRow[]> {
  const kwResults = await keywordSearch(query, 50);
  const vecResults = queryEmbedding ? await vectorSearch(queryEmbedding, 50) : [];

  const rrf = new Map<number, { score: number; row: SearchResultRow }>();
  kwResults.forEach((r, rank) => {
    const s = rrfScore(rank);
    const e = rrf.get(r.id);
    if (e) e.score += s; else rrf.set(r.id, { score: s, row: r });
  });
  vecResults.forEach((r, rank) => {
    const s = rrfScore(rank);
    const e = rrf.get(r.id);
    if (e) e.score += s; else rrf.set(r.id, { score: s, row: r });
  });

  return Array.from(rrf.values())
    .map(({ score, row }) => ({ ...row, score: score * decayFactor(row.last_visit) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export async function keywordOnlySearch(query: string, limit = 15): Promise<SearchResultRow[]> {
  const results = await keywordSearch(query, limit * 3);
  return results
    .map((r, rank) => ({ ...r, score: rrfScore(rank) * decayFactor(r.last_visit) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
