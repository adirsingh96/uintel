/**
 * Browser history parsers — identical to mobile app version.
 */

export interface PageEntry {
  url: string;
  title: string;
  visit_count: number;
  last_visit?: string | null;
}

function chromeTimestamp(usec: number): string | null {
  try {
    let epoch = usec / 1_000_000 - 11644473600;
    if (epoch < 0 || epoch > 2_000_000_000) epoch = usec / 1_000_000;
    return new Date(epoch * 1000).toISOString();
  } catch { return null; }
}

export function parseChromeJson(data: Record<string, unknown>): PageEntry[] {
  const items = (data['Browser History'] ?? data['Browser_History'] ?? []) as Record<string, unknown>[];
  const entries: PageEntry[] = [];
  for (const item of items) {
    const url = String(item['url'] ?? '');
    if (!url.startsWith('http')) continue;
    let last_visit: string | null = null;
    if (item['time_usec']) last_visit = chromeTimestamp(Number(item['time_usec']));
    entries.push({ url, title: String(item['title'] ?? ''), visit_count: 1, last_visit });
  }
  return entries;
}

export function parseJsonArray(data: unknown[]): PageEntry[] {
  const entries: PageEntry[] = [];
  for (const item of data) {
    if (typeof item === 'string') {
      if (item.startsWith('http')) entries.push({ url: item, title: '', visit_count: 1 });
      continue;
    }
    if (typeof item !== 'object' || !item) continue;
    const obj = item as Record<string, unknown>;
    const url = String(obj['url'] ?? obj['URL'] ?? obj['uri'] ?? '');
    if (!url.startsWith('http')) continue;
    const title = String(obj['title'] ?? obj['name'] ?? obj['Title'] ?? '');
    const visit_count = Number(obj['visitCount'] ?? obj['visit_count'] ?? obj['typedCount'] ?? 1);
    let last_visit: string | null = String(obj['lastVisitTime'] ?? obj['last_visit_time'] ?? obj['date'] ?? '');
    if (!last_visit) last_visit = null;
    if (last_visit && Number(last_visit) > 1e12) last_visit = chromeTimestamp(Number(last_visit));
    entries.push({ url, title, visit_count: visit_count || 1, last_visit });
  }
  return entries;
}

function parseGoogleTimestamp(ts: string): string | null {
  try {
    const cleaned = ts.replace(/\u202f/g, ' ').replace(/\xa0/g, ' ').replace(/GMT([+-])/g, '$1');
    const d = new Date(cleaned);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  } catch { return null; }
}

export function parseGoogleActivityHtml(html: string): PageEntry[] {
  const pattern =
    /(?:Searched for|Watched|Visited)[\xa0\s]?<a href="([^"]+)">([^<]+)<\/a><br>\s*([\w\s,:\+\-]+?)<br>/gi;
  const seen = new Map<string, PageEntry>();
  for (const match of html.matchAll(pattern)) {
    const url = match[1].trim();
    const titleText = match[2].trim();
    const timestampStr = match[3].trim();
    if (!url.startsWith('http')) continue;
    const last_visit = parseGoogleTimestamp(timestampStr);
    let title: string;
    if (url.includes('search_query=')) title = `YouTube Search: ${titleText}`;
    else if (url.includes('youtube.com/watch')) title = `YouTube: ${titleText}`;
    else title = titleText;
    const existing = seen.get(url);
    if (existing) {
      existing.visit_count += 1;
      if (last_visit && (!existing.last_visit || last_visit > existing.last_visit))
        existing.last_visit = last_visit;
    } else {
      seen.set(url, { url, title, visit_count: 1, last_visit });
    }
  }
  return Array.from(seen.values());
}

export type ParseResult = { entries: PageEntry[]; format: string };

export async function parseFileContent(content: string, filename: string): Promise<ParseResult> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'html' || ext === 'htm') {
    const entries = parseGoogleActivityHtml(content);
    return { entries, format: entries.length > 0 ? 'google_activity_html' : 'unknown' };
  }

  try {
    const data = JSON.parse(content);
    if (typeof data === 'object' && !Array.isArray(data) &&
      ('Browser History' in data || 'Browser_History' in data)) {
      return { entries: parseChromeJson(data), format: 'chrome_takeout' };
    }
    if (Array.isArray(data)) return { entries: parseJsonArray(data), format: 'json_array' };
    if (typeof data === 'object' && data !== null) {
      for (const val of Object.values(data as Record<string, unknown>)) {
        if (Array.isArray(val) && val.length > 0) {
          const entries = parseJsonArray(val);
          if (entries.length > 0) return { entries, format: 'json_object' };
        }
      }
    }
  } catch { /* not JSON */ }

  if (ext === 'csv' || ext === 'tsv' || content.includes(',')) {
    const entries = parseCsv(content);
    if (entries.length > 0) return { entries, format: 'csv' };
  }

  const urlLines = content.split('\n').filter((l) => l.trim().startsWith('http'));
  if (urlLines.length > 3) {
    return { entries: urlLines.map((u) => ({ url: u.trim(), title: '', visit_count: 1 })), format: 'url_list' };
  }

  return { entries: [], format: 'unknown' };
}

function parseCsv(text: string): PageEntry[] {
  const lines = text.split('\n');
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const entries: PageEntry[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => { row[h] = (cols[idx] ?? '').trim(); });
    const url = row['url'] ?? row['link'] ?? row['address'] ?? row['uri'] ?? '';
    if (!url.startsWith('http')) continue;
    const title = row['title'] ?? row['name'] ?? row['page title'] ?? '';
    const vc = parseInt(row['visit_count'] ?? row['visitcount'] ?? row['visits'] ?? '1', 10);
    entries.push({ url, title, visit_count: isNaN(vc) ? 1 : vc });
  }
  return entries;
}
