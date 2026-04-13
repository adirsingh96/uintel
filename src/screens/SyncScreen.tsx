import React, { useState } from 'react';
import { parseFileContent } from '../parsers';
import { importEntries, logIngest } from '../db/operations';
import { useConfig } from '../config';
import { PageEntry } from '../parsers';

interface LogLine { message: string; type: 'info' | 'success' | 'error'; }
interface Progress { done: number; total: number; phase: string; }

interface Props {
  onDataImported?: () => void;
}

export default function SyncScreen({ onDataImported }: Props) {
  const { config, update } = useConfig();
  const [importing, setImporting] = useState(false);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);

  const log = (message: string, type: LogLine['type'] = 'info') =>
    setLogs((prev) => [...prev, { message, type }]);

  // ── Option 1: Import from chrome.history API directly ─────────────────────

  const syncFromBrowser = async () => {
    setImporting(true);
    setLogs([]);
    setProgress(null);
    log('Reading Chrome history...');

    try {
      const items = await chrome.history.search({ text: '', maxResults: 50000, startTime: 0 });
      log(`Found ${items.length} history entries.`);

      const entries: PageEntry[] = items
        .filter((item) => item.url?.startsWith('http'))
        .map((item) => ({
          url: item.url!,
          title: item.title ?? '',
          visit_count: item.visitCount ?? 1,
          last_visit: item.lastVisitTime ? new Date(item.lastVisitTime).toISOString() : null,
        }));

      log(`Processing ${entries.length} URLs...`);

      const embeddingKey = config.embeddingApiKey || null;
      if (embeddingKey) log('Embedding API key found — will generate vector embeddings.');
      else log('No embedding API key — using keyword search only.');

      const result = await importEntries(entries, embeddingKey, (done, total, phase) => {
        setProgress({ done, total, phase });
      });

      await logIngest('chrome_history', 'browser_api', entries.length, result.inserted);
      log(`Done! ${result.inserted} new pages, ${result.updated} updated.`, 'success');
      await update({ hasData: true });
      onDataImported?.();
    } catch (err) {
      log(`Error: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  // ── Option 2: Import from file (Google Takeout etc.) ─────────────────────

  const importFromFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = ''; // reset so same file can be re-selected

    setImporting(true);
    setLogs([]);
    setProgress(null);
    log(`Reading ${file.name}...`);

    try {
      const content = await file.text();
      log(`Parsing ${file.name}...`);
      const { entries, format } = await parseFileContent(content, file.name);

      if (entries.length === 0) {
        log('No entries found. Make sure this is a valid browser history or Google Takeout file.', 'error');
        setImporting(false);
        return;
      }

      log(`Found ${entries.length} entries (format: ${format})`);

      const embeddingKey = config.embeddingApiKey || null;
      if (embeddingKey) log('Embedding API key found — will generate vector embeddings.');
      else log('No embedding API key — using keyword search only.');

      const result = await importEntries(entries, embeddingKey, (done, total, phase) => {
        setProgress({ done, total, phase });
      });

      await logIngest(file.name, format, entries.length, result.inserted);
      log(`Done! ${result.inserted} new pages, ${result.updated} updated.`, 'success');
      await update({ hasData: true });
      onDataImported?.();
    } catch (err) {
      log(`Error: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  return (
    <div style={S.container}>
      <div style={S.scroll}>
        <h1 style={S.title}>Sync History</h1>

        {/* Option 1: Browser API */}
        <div style={S.card}>
          <div style={S.cardTitle}>⚡ Sync from Chrome</div>
          <div style={S.cardDesc}>
            Read your full Chrome history directly — no file export needed.
          </div>
          <button style={{ ...S.btn, ...S.primaryBtn, ...(importing ? S.btnDisabled : {}) }} onClick={syncFromBrowser} disabled={importing}>
            {importing ? 'Syncing...' : 'Sync Chrome History'}
          </button>
        </div>

        {/* Option 2: File import */}
        <div style={S.card}>
          <div style={S.cardTitle}>📂 Import from File</div>
          <div style={S.cardDesc}>Supported formats:</div>
          {[
            ['Chrome', 'BrowserHistory.json (Google Takeout)'],
            ['YouTube', 'My Activity.html (Google Takeout → My Activity)'],
            ['Generic', 'JSON array of {url, title, visitCount}'],
            ['CSV', 'Columns: url, title, visit_count'],
          ].map(([src, desc]) => (
            <div key={src} style={S.formatRow}>
              <span style={S.formatSrc}>{src}</span>
              <span style={S.formatDesc}>{desc}</span>
            </div>
          ))}
          <label style={{ ...S.btn, ...S.secondaryBtn, ...(importing ? S.btnDisabled : {}), display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: importing ? 'not-allowed' : 'pointer' }}>
            {importing ? 'Importing...' : 'Choose File'}
            <input type="file" accept=".json,.html,.htm,.csv,.txt" onChange={importFromFile} disabled={importing} style={{ display: 'none' }} />
          </label>
        </div>

        {/* Progress */}
        {progress && (
          <div style={S.progressBox}>
            <span style={S.progressPhase}>{progress.phase}</span>
            <div style={S.progressBg}>
              <div style={{ ...S.progressFill, width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }} />
            </div>
            <span style={S.progressText}>{progress.done} / {progress.total}</span>
          </div>
        )}

        {/* Log */}
        {logs.length > 0 && (
          <div style={S.logBox}>
            {logs.map((l, i) => (
              <div key={i} style={{ ...S.logLine, ...(l.type === 'success' ? S.logSuccess : l.type === 'error' ? S.logError : {}) }}>
                {l.type === 'success' ? '✓ ' : l.type === 'error' ? '✗ ' : '· '}{l.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  container: { display: 'flex', flexDirection: 'column', height: '100%', background: '#0f0f13' },
  scroll: { flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 },
  title: { color: '#e2e8f0', fontSize: 22, fontWeight: 700, margin: 0 },
  card: { background: '#1e1e2e', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 },
  cardTitle: { color: '#a5b4fc', fontSize: 14, fontWeight: 600 },
  cardDesc: { color: '#9ca3af', fontSize: 13, lineHeight: '18px' },
  formatRow: { display: 'flex', gap: 10, alignItems: 'flex-start' },
  formatSrc: { color: '#818cf8', fontSize: 12, fontWeight: 600, minWidth: 56, flexShrink: 0 },
  formatDesc: { color: '#9ca3af', fontSize: 12, flex: 1 },
  btn: { padding: '11px 0', borderRadius: 10, fontSize: 14, fontWeight: 600, border: 'none', marginTop: 4 },
  primaryBtn: { background: '#4f46e5', color: '#fff', cursor: 'pointer' },
  secondaryBtn: { background: '#1a1a2e', color: '#818cf8', border: '1px solid #374151' },
  btnDisabled: { opacity: 0.5, cursor: 'not-allowed' },
  progressBox: { display: 'flex', flexDirection: 'column', gap: 6 },
  progressPhase: { color: '#a5b4fc', fontSize: 13 },
  progressBg: { height: 6, background: '#1e1e2e', borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: 6, background: '#6366f1', borderRadius: 3, transition: 'width 0.2s' },
  progressText: { color: '#6b7280', fontSize: 12, textAlign: 'right' },
  logBox: { background: '#1a1a2e', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 4 },
  logLine: { color: '#9ca3af', fontSize: 12, fontFamily: 'monospace' },
  logSuccess: { color: '#34d399' },
  logError: { color: '#f87171' },
};
