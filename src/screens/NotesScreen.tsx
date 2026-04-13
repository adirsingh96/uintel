import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  listNotes, getNoteByDate, getAvailableDates, getPagesForDate,
  upsertDailyNote, saveNote, updateNote, deleteNote,
  incrementEntityEvidence, getKnowledge, NoteRow,
  getUnsyncedNotes, markNoteMemorySynced,
  saveMemory, updateMemory, deleteMemory, listMemories,
} from '../db/operations';
import { generateDailyBrief, briefToMarkdown, processMemories } from '../ai/chat';
import { keywordOnlySearch } from '../search/hybrid';
import { useConfig } from '../config';
import MemoriesScreen from './MemoriesScreen';
import { MARKDOWN_CSS } from '../styles/markdown';

type NotesView = 'list' | 'daily' | 'editor';
type SubView = 'notes' | 'memories';

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

// ── Voice recording hook ──────────────────────────────────────────────────────

function useVoiceNote(onTranscript: (text: string) => void) {
  const [recording, setRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  // webkitSpeechRecognition is Chrome's prefixed implementation;
  // SpeechRecognition may not be in the tsconfig DOM lib, so use any.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const SR: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

  const supported = !!SR;

  const start = () => {
    if (!SR) return;
    setVoiceError(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r: any = new SR();
    r.continuous = true;
    r.interimResults = true;  // show words as they're spoken
    r.lang = 'en-US';

    // Only collect NEW final results since the last event (e.resultIndex onward)
    r.onresult = (e: any) => {
      let newText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) newText += e.results[i][0].transcript;
      }
      if (newText.trim()) onTranscript(newText.trim() + ' ');
    };

    r.onerror = (e: any) => {
      const msg: Record<string, string> = {
        'not-allowed':   'Microphone access denied — allow it in Chrome site settings.',
        'network':       'Network error. Speech recognition needs internet access.',
        'no-speech':     'No speech detected. Try again.',
        'audio-capture': 'No microphone found.',
      };
      setVoiceError(msg[e.error] ?? `Speech error: ${e.error}`);
      setRecording(false);
    };

    r.onend = () => setRecording(false);
    r.start();
    recognitionRef.current = r;
    setRecording(true);
  };

  const stop = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setRecording(false);
  };

  return { recording, start, stop, supported, voiceError };
}

// ── Main component ────────────────────────────────────────────────────────────

export default function NotesScreen() {
  const { config } = useConfig();
  const [view, setView] = useState<NotesView>('list');
  const [subView, setSubView] = useState<SubView>('notes');
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [todayNote, setTodayNote] = useState<NoteRow | null>(null);
  const [selectedNote, setSelectedNote] = useState<NoteRow | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr());
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  // Memory sync state
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [syncingMemories, setSyncingMemories] = useState(false);
  const [syncProgress, setSyncProgress] = useState('');  // e.g. "2 / 5"

  // Editor state
  const [editorNote, setEditorNote] = useState<NoteRow | null>(null);
  const [editorTitle, setEditorTitle] = useState('');
  const [editorBody, setEditorBody] = useState('');
  const [saving, setSaving] = useState(false);

  const { recording, start: startRecording, stop: stopRecording, supported: voiceSupported, voiceError } =
    useVoiceNote((text) => setEditorBody((prev) => prev + (prev && !prev.endsWith(' ') ? ' ' : '') + text));

  const load = async () => {
    const [all, dates, today, unsynced] = await Promise.all([
      listNotes({ limit: 100 }),
      getAvailableDates(90),
      getNoteByDate(todayStr()),
      getUnsyncedNotes(),
    ]);
    setNotes(all);
    setAvailableDates(dates);
    setTodayNote(today);
    setUnsyncedCount(unsynced.length);
  };

  // ── Memory extraction helper ────────────────────────────────────────────────

  const extractMemoriesFromNote = async (note: NoteRow, chatConfig: { provider: 'anthropic' | 'openai'; apiKey: string; model: string }) => {
    if (!note.body.trim()) return;
    const existing = await listMemories(50);
    const ops = await processMemories(
      `[Daily Note ${note.date ?? note.title}]`,
      note.body,
      existing,
      chatConfig
    );
    for (const op of ops) {
      if (op.event === 'ADD') {
        await saveMemory(op.content, op.category, op.importance, 'note');
      } else if (op.event === 'UPDATE' && op.id != null && existing[op.id]) {
        await updateMemory((existing[op.id] as any).id, op.content, op.category, op.importance);
      } else if (op.event === 'DELETE' && op.id != null && existing[op.id]) {
        await deleteMemory((existing[op.id] as any).id);
      }
    }
    await markNoteMemorySynced(note.id);
    window.dispatchEvent(new CustomEvent('memories-updated'));
  };

  // ── Bulk memory sync ────────────────────────────────────────────────────────

  const handleSyncMemories = async () => {
    if (!config.chatApiKey) return;
    setSyncingMemories(true);
    setSyncProgress('');
    try {
      const unsynced = await getUnsyncedNotes();
      const chatConfig = { provider: config.chatProvider, apiKey: config.chatApiKey, model: config.chatModel };
      for (let i = 0; i < unsynced.length; i++) {
        setSyncProgress(`${i + 1} / ${unsynced.length}`);
        await extractMemoriesFromNote(unsynced[i], chatConfig);
      }
      setUnsyncedCount(0);
    } catch { /* best-effort */ } finally {
      setSyncingMemories(false);
      setSyncProgress('');
    }
  };

  useEffect(() => {
    load();
    window.addEventListener('memories-updated', load);
    return () => window.removeEventListener('memories-updated', load);
  }, []);

  // ── Generate daily brief ────────────────────────────────────────────────────

  const handleGenerate = async (dateStr: string) => {
    if (!config.chatApiKey) {
      setGenerateError('No API key set — go to Settings first.');
      return;
    }
    setGenerating(true);
    setGenerateError(null);
    try {
      const pages = await getPagesForDate(dateStr);
      setPageCount(pages.length);
      if (pages.length === 0) {
        setGenerateError('No browsing history found for this date. Try syncing first.');
        setGenerating(false);
        return;
      }
      const knowledge = await getKnowledge(15);
      const chatConfig = { provider: config.chatProvider, apiKey: config.chatApiKey, model: config.chatModel };
      const brief = await generateDailyBrief(dateStr, pages, knowledge, chatConfig);
      const body = briefToMarkdown(brief);
      const sourceUrls = pages.slice(0, 60).map((p) => p.url);
      await upsertDailyNote(dateStr, body, brief.tags, sourceUrls, new Date().toISOString());
      for (const entity of [...brief.entities, ...brief.tags]) {
        await incrementEntityEvidence(entity, dateStr);
      }
      const refreshed = await getNoteByDate(dateStr);
      setSelectedNote(refreshed);
      if (dateStr === todayStr()) setTodayNote(refreshed);
      // Auto-extract memories from the newly generated note (best-effort, non-blocking)
      if (refreshed) {
        extractMemoriesFromNote(refreshed, chatConfig).catch(() => {});
      }
      await load();
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setGenerating(false);
    }
  };

  // ── Date navigation ─────────────────────────────────────────────────────────

  const navigateDate = async (dir: -1 | 1) => {
    const idx = availableDates.indexOf(selectedDate);
    const next = availableDates[idx + dir];
    if (!next) return;
    setSelectedDate(next);
    setSourcesOpen(false);
    setGenerateError(null);
    const note = await getNoteByDate(next);
    setSelectedNote(note);
  };

  const openDaily = async (dateStr: string) => {
    setSelectedDate(dateStr);
    setSourcesOpen(false);
    setGenerateError(null);
    const note = await getNoteByDate(dateStr);
    setSelectedNote(note);
    setView('daily');
  };

  // ── Editor ──────────────────────────────────────────────────────────────────

  const openEditor = (note?: NoteRow) => {
    setEditorNote(note ?? null);
    setEditorTitle(note?.title ?? '');
    setEditorBody(note?.body ?? '');
    setView('editor');
  };

  const openEditorWithVoice = () => {
    openEditor();
    setEditorTitle(`Note — ${formatDate(todayStr())}`);
    setTimeout(() => startRecording(), 100);
  };

  const handleSave = async () => {
    if (!editorTitle.trim() && !editorBody.trim()) return;
    setSaving(true);
    try {
      const title = editorTitle.trim() || `Note — ${formatDate(todayStr())}`;
      if (editorNote) {
        await updateNote(editorNote.id, { title, body: editorBody });
      } else {
        const id = await saveNote({ type: 'manual', title, body: editorBody, tags: [], source_urls: [] });
        // Find related pages and backfill source_urls
        try {
          const related = await keywordOnlySearch(title + ' ' + editorBody.slice(0, 200), 5);
          if (related.length > 0) {
            await updateNote(id, { source_urls: related.map((r) => r.url) });
          }
        } catch { /* best-effort */ }
      }
      await load();
      setView('list');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (id: number) => {
    await deleteNote(id);
    await load();
    if (view !== 'list') setView('list');
  };

  // ── Render ──────────────────────────────────────────────────────────────────

  if (view === 'daily') {
    return <DailyView
      note={selectedNote}
      dateStr={selectedDate}
      availableDates={availableDates}
      generating={generating}
      generateError={generateError}
      pageCount={pageCount}
      sourcesOpen={sourcesOpen}
      onToggleSources={() => setSourcesOpen((o) => !o)}
      onBack={() => setView('list')}
      onGenerate={() => handleGenerate(selectedDate)}
      onNavigate={navigateDate}
      onDelete={() => selectedNote && handleDeleteNote(selectedNote.id)}
    />;
  }

  if (view === 'editor') {
    return <EditorView
      title={editorTitle}
      body={editorBody}
      onTitleChange={setEditorTitle}
      onBodyChange={setEditorBody}
      onBack={() => { if (recording) stopRecording(); setView('list'); }}
      onSave={handleSave}
      saving={saving}
      recording={recording}
      voiceSupported={voiceSupported}
      voiceError={voiceError}
      onVoiceToggle={recording ? stopRecording : startRecording}
    />;
  }

  // LIST view
  const dailyNotes = notes.filter((n) => n.type === 'daily');
  const manualNotes = notes.filter((n) => n.type === 'manual');

  return (
    <div style={S.container}>
      <div style={S.header}>
        <span style={S.title}>Notes</span>
        <div style={{ display: 'flex', gap: 8 }}>
          {voiceSupported && (
            <button style={S.iconBtn} onClick={openEditorWithVoice} title="Voice note">🎤</button>
          )}
          <button style={S.iconBtn} onClick={() => openEditor()} title="New note">＋</button>
        </div>
      </div>

      {/* Segment control + Sync Memories button */}
      <div style={S.segment}>
        <button style={{ ...S.segBtn, ...(subView === 'notes' ? S.segActive : {}) }} onClick={() => setSubView('notes')}>Notes</button>
        <button style={{ ...S.segBtn, ...(subView === 'memories' ? S.segActive : {}) }} onClick={() => setSubView('memories')}>Memories</button>
        {unsyncedCount > 0 && (
          <button
            style={{ ...S.syncBtn, ...(syncingMemories ? S.syncBtnActive : {}) }}
            onClick={handleSyncMemories}
            disabled={syncingMemories}
            title={`Extract memories from ${unsyncedCount} unsynced note${unsyncedCount > 1 ? 's' : ''}`}
          >
            {syncingMemories ? `⟳ ${syncProgress}` : `⟳ ${unsyncedCount}`}
          </button>
        )}
      </div>

      {subView === 'memories' ? (
        <MemoriesScreen />
      ) : (
        <div style={S.list}>
          {/* Today card — always first */}
          <TodayCard
            note={todayNote}
            onGenerate={() => handleGenerate(todayStr())}
            onOpen={() => openDaily(todayStr())}
            generating={generating}
          />

          {/* Past daily notes */}
          {dailyNotes.filter((n) => n.date !== todayStr()).map((note) => (
            <NoteCard key={note.id} note={note} onClick={() => openDaily(note.date!)} onDelete={() => handleDeleteNote(note.id)} />
          ))}

          {/* Manual notes */}
          {manualNotes.length > 0 && (
            <>
              <div style={S.sectionLabel}>Manual Notes</div>
              {manualNotes.map((note) => (
                <NoteCard key={note.id} note={note} onClick={() => openEditor(note)} onDelete={() => handleDeleteNote(note.id)} />
              ))}
            </>
          )}

          {notes.length === 0 && (
            <div style={S.empty}>
              <div style={{ fontSize: 40 }}>📓</div>
              <div style={S.emptyText}>No notes yet</div>
              <div style={S.emptyHint}>Sync your history, then tap Generate Brief — or write a note manually.</div>
            </div>
          )}
        </div>
      )}
      <style>{MARKDOWN_CSS}</style>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function TodayCard({ note, onGenerate, onOpen, generating }: {
  note: NoteRow | null;
  onGenerate: () => void;
  onOpen: () => void;
  generating: boolean;
}) {
  const today = formatDate(todayStr());
  return (
    <div style={S.todayCard}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={S.todayLabel}>Today · {today}</span>
        {note && <button style={S.openBtn} onClick={onOpen}>Open →</button>}
      </div>
      {note ? (
        <>
          <p style={S.focusSnippet}>{note.body.replace(/^##.*\n/m, '').slice(0, 120).replace(/[#*`]/g, '')}…</p>
          <div style={S.tagRow}>{note.tags.slice(0, 4).map((t) => <Tag key={t} label={t} />)}</div>
        </>
      ) : (
        <>
          <p style={S.emptyHint}>No brief generated yet for today.</p>
          <button
            style={{ ...S.generateBtn, ...(generating ? S.generateBtnDisabled : {}) }}
            onClick={onGenerate}
            disabled={generating}
          >
            {generating ? '⏳ Generating…' : '✨ Generate Brief'}
          </button>
        </>
      )}
    </div>
  );
}

function NoteCard({ note, onClick, onDelete }: { note: NoteRow; onClick: () => void; onDelete: () => void }) {
  const isManual = note.type === 'manual';
  const snippet = note.body.replace(/^##.*\n/gm, '').replace(/[#*`\-]/g, '').slice(0, 100);
  return (
    <div style={S.noteCard}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <button style={S.noteCardClickable} onClick={onClick}>
          <div style={S.noteCardTitle}>
            {isManual && <span style={S.manualBadge}>M</span>}
            {note.date ? formatDate(note.date) : note.title}
          </div>
          <p style={S.focusSnippet}>{snippet}{snippet.length >= 100 ? '…' : ''}</p>
          {note.tags.length > 0 && (
            <div style={S.tagRow}>
              {note.tags.slice(0, 3).map((t) => <Tag key={t} label={t} />)}
              {note.tags.length > 3 && <span style={S.moreTag}>+{note.tags.length - 3}</span>}
            </div>
          )}
        </button>
        <button style={S.deleteBtn} onClick={onDelete} title="Delete">×</button>
      </div>
    </div>
  );
}

function Tag({ label }: { label: string }) {
  return <span style={S.tag}>{label}</span>;
}

function DailyView({ note, dateStr, availableDates, generating, generateError, pageCount, sourcesOpen,
  onToggleSources, onBack, onGenerate, onNavigate, onDelete }: {
  note: NoteRow | null;
  dateStr: string;
  availableDates: string[];
  generating: boolean;
  generateError: string | null;
  pageCount: number;
  sourcesOpen: boolean;
  onToggleSources: () => void;
  onBack: () => void;
  onGenerate: () => void;
  onNavigate: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const idx = availableDates.indexOf(dateStr);
  const canPrev = idx < availableDates.length - 1;
  const canNext = idx > 0;

  return (
    <div style={S.container}>
      {/* Header */}
      <div style={S.dailyHeader}>
        <button style={S.backBtn} onClick={onBack}>‹ Back</button>
        <div style={S.dateNav}>
          <button style={{ ...S.navArrow, ...(canPrev ? {} : S.navArrowDisabled) }} onClick={() => canPrev && onNavigate(1)}>‹</button>
          <span style={S.dateLabel}>{formatDate(dateStr)}</span>
          <button style={{ ...S.navArrow, ...(canNext ? {} : S.navArrowDisabled) }} onClick={() => canNext && onNavigate(-1)}>›</button>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {note && <button style={S.regenBtn} onClick={onGenerate} disabled={generating}>↺</button>}
          {note && <button style={S.regenBtn} onClick={onDelete} title="Delete note">🗑</button>}
        </div>
      </div>

      <div style={S.dailyBody}>
        {generating ? (
          <div style={S.generatingState}>
            <div style={S.spinner} />
            <p style={S.generatingText}>Analysing {pageCount} pages…</p>
          </div>
        ) : generateError ? (
          <div style={S.errorState}>
            <p style={S.errorText}>{generateError}</p>
          </div>
        ) : note ? (
          <>
            {/* Above the line: compiled summary */}
            <div className="ai-bubble" style={{ color: '#e2e8f0', fontSize: 14, lineHeight: '22px' }}>
              <ReactMarkdown>{note.body}</ReactMarkdown>
            </div>

            {/* Below the line: raw sources */}
            {note.source_urls.length > 0 && (
              <div style={S.sourcesSection}>
                <button style={S.sourcesToggle} onClick={onToggleSources}>
                  {sourcesOpen ? '▾' : '▸'} {note.source_urls.length} source pages
                </button>
                {sourcesOpen && (
                  <div style={S.sourcesList}>
                    {note.source_urls.map((url) => {
                      try {
                        const u = new URL(url);
                        return (
                          <div key={url} style={S.sourceRow}>
                            <span style={S.sourceDomain}>{u.hostname}</span>
                            <span style={S.sourcePath}>{u.pathname.slice(0, 40)}</span>
                          </div>
                        );
                      } catch {
                        return <div key={url} style={S.sourceRow}><span style={S.sourceDomain}>{url.slice(0, 50)}</span></div>;
                      }
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div style={S.empty}>
            <div style={{ fontSize: 40 }}>📓</div>
            <div style={S.emptyText}>No brief for {formatDate(dateStr)}</div>
            <div style={S.emptyHint}>Generate a brief from your browsing history for this day.</div>
            <button style={S.generateBtn} onClick={onGenerate}>✨ Generate Brief</button>
          </div>
        )}
      </div>

      <style>{MARKDOWN_CSS}</style>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

function EditorView({ title, body, onTitleChange, onBodyChange, onBack, onSave,
  saving, recording, voiceSupported, voiceError, onVoiceToggle }: {
  title: string;
  body: string;
  onTitleChange: (v: string) => void;
  onBodyChange: (v: string) => void;
  onBack: () => void;
  onSave: () => void;
  saving: boolean;
  recording: boolean;
  voiceSupported: boolean;
  voiceError: string | null;
  onVoiceToggle: () => void;
}) {
  return (
    <div style={S.container}>
      <div style={S.editorHeader}>
        <button style={S.backBtn} onClick={onBack}>‹ Back</button>
        <div style={{ display: 'flex', gap: 8 }}>
          {voiceSupported && (
            <button
              style={{ ...S.voiceBtn, ...(recording ? S.voiceBtnActive : {}) }}
              onClick={onVoiceToggle}
              title={recording ? 'Stop recording' : 'Record voice note'}
            >
              {recording ? '⏹' : '🎤'}
            </button>
          )}
          <button style={{ ...S.saveBtn, ...(saving ? S.saveBtnDisabled : {}) }} onClick={onSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {voiceError && (
        <div style={{ ...S.recordingBanner, background: '#3b0f0f', color: '#f87171' }}>
          ⚠ {voiceError}
        </div>
      )}

      {recording && (
        <div style={S.recordingBanner}>
          <span style={S.recordingDot} />
          Recording — speak your note…
        </div>
      )}

      <div style={S.editorBody}>
        <input
          style={S.editorTitle}
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="Title…"
        />
        <textarea
          style={S.editorTextarea}
          value={body}
          onChange={(e) => onBodyChange(e.target.value)}
          placeholder="Write your note here… (Markdown supported)"
        />
      </div>

      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }`}</style>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const S: Record<string, React.CSSProperties> = {
  container:    { display: 'flex', flexDirection: 'column', height: '100%', background: '#0f0f13' },
  header:       { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 8px', flexShrink: 0 },
  title:        { color: '#e2e8f0', fontSize: 20, fontWeight: 700 },
  iconBtn:      { background: 'none', border: 'none', color: '#818cf8', fontSize: 20, cursor: 'pointer', padding: '2px 4px' },
  segment:      { display: 'flex', gap: 4, padding: '0 16px 10px', flexShrink: 0 },
  segBtn:       { flex: 1, background: '#1e1e2e', border: 'none', borderRadius: 8, color: '#9ca3af', fontSize: 13, fontWeight: 500, padding: '6px 0', cursor: 'pointer' },
  segActive:    { background: '#1e1b4b', color: '#818cf8' },
  syncBtn:      { background: '#1e1b4b', border: 'none', borderRadius: 8, color: '#818cf8', fontSize: 12, fontWeight: 600, padding: '6px 10px', cursor: 'pointer', flexShrink: 0 },
  syncBtnActive: { color: '#6366f1', cursor: 'not-allowed' },
  list:         { flex: 1, overflowY: 'auto', padding: '0 12px 16px', display: 'flex', flexDirection: 'column', gap: 8 },
  sectionLabel: { color: '#4b5563', fontSize: 11, fontWeight: 600, letterSpacing: 0.5, textTransform: 'uppercase', paddingTop: 8 },
  empty:        { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '40px 20px' },
  emptyText:    { color: '#9ca3af', fontSize: 14 },
  emptyHint:    { color: '#4b5563', fontSize: 12, textAlign: 'center', lineHeight: '18px' },

  // Today card
  todayCard:    { background: '#1a1a2e', border: '1px solid #2d2d4f', borderRadius: 14, padding: '12px 14px', flexShrink: 0 },
  todayLabel:   { color: '#818cf8', fontSize: 12, fontWeight: 600 },
  openBtn:      { background: 'none', border: 'none', color: '#818cf8', fontSize: 12, cursor: 'pointer', padding: 0 },
  generateBtn:  { marginTop: 6, padding: '8px 0', width: '100%', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  generateBtnDisabled: { background: '#374151', cursor: 'not-allowed' },
  focusSnippet: { color: '#9ca3af', fontSize: 12, lineHeight: '18px', margin: '4px 0' },

  // Note card
  noteCard:     { background: '#1e1e2e', borderRadius: 12, padding: '10px 12px' },
  noteCardClickable: { background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', width: '100%', padding: 0 },
  noteCardTitle: { color: '#e2e8f0', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 },
  manualBadge:  { background: '#2d2d4f', color: '#818cf8', fontSize: 10, fontWeight: 700, padding: '1px 5px', borderRadius: 4 },
  tagRow:       { display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 },
  tag:          { background: '#1e1b4b', color: '#818cf8', fontSize: 10, padding: '1px 6px', borderRadius: 6, fontWeight: 500 },
  moreTag:      { color: '#4b5563', fontSize: 10 },
  deleteBtn:    { background: 'none', border: 'none', color: '#4b5563', fontSize: 16, cursor: 'pointer', padding: '0 2px', flexShrink: 0, alignSelf: 'flex-start' },

  // Daily view
  dailyHeader:  { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid #1f1f2e', flexShrink: 0 },
  backBtn:      { background: 'none', border: 'none', color: '#818cf8', fontSize: 13, cursor: 'pointer', padding: 0 },
  dateNav:      { display: 'flex', alignItems: 'center', gap: 10 },
  navArrow:     { background: 'none', border: 'none', color: '#818cf8', fontSize: 18, cursor: 'pointer', padding: '0 4px', lineHeight: 1 },
  navArrowDisabled: { color: '#374151', cursor: 'not-allowed' },
  dateLabel:    { color: '#e2e8f0', fontSize: 13, fontWeight: 600 },
  regenBtn:     { background: 'none', border: '1px solid #2d2d3f', color: '#9ca3af', fontSize: 13, borderRadius: 6, padding: '3px 8px', cursor: 'pointer' },
  dailyBody:    { flex: 1, overflowY: 'auto', padding: '14px 16px' },

  // Source section
  sourcesSection: { marginTop: 20, borderTop: '1px solid #1f1f2e', paddingTop: 12 },
  sourcesToggle:  { background: 'none', border: 'none', color: '#6b7280', fontSize: 12, cursor: 'pointer', padding: 0 },
  sourcesList:    { marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 },
  sourceRow:      { display: 'flex', gap: 6, alignItems: 'baseline' },
  sourceDomain:   { color: '#818cf8', fontSize: 11, flexShrink: 0 },
  sourcePath:     { color: '#4b5563', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },

  // Generating / error states
  generatingState: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12 },
  spinner:         { width: 28, height: 28, border: '3px solid #1e1e2e', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  generatingText:  { color: '#9ca3af', fontSize: 13 },
  errorState:      { padding: '20px 0' },
  errorText:       { color: '#f87171', fontSize: 13, lineHeight: '20px' },

  // Editor
  editorHeader:   { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid #1f1f2e', flexShrink: 0 },
  editorBody:     { flex: 1, display: 'flex', flexDirection: 'column', padding: '12px 14px', gap: 8, overflow: 'hidden' },
  editorTitle:    { background: 'none', border: 'none', color: '#e2e8f0', fontSize: 16, fontWeight: 700, outline: 'none', fontFamily: 'inherit', flexShrink: 0 },
  editorTextarea: { flex: 1, background: 'none', border: 'none', color: '#d1d5db', fontSize: 13, lineHeight: '22px', outline: 'none', resize: 'none', fontFamily: 'inherit', overflowY: 'auto' },
  saveBtn:        { background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 8, padding: '5px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  saveBtnDisabled: { background: '#374151', cursor: 'not-allowed' },
  voiceBtn:       { background: '#1e1e2e', border: 'none', borderRadius: 8, padding: '5px 10px', fontSize: 14, cursor: 'pointer' },
  voiceBtnActive: { background: '#3b0f0f', animation: 'pulse 1.2s ease-in-out infinite' },
  recordingBanner: { background: '#3b0f0f', color: '#f87171', fontSize: 12, padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 },
  recordingDot:   { width: 8, height: 8, borderRadius: '50%', background: '#f87171', flexShrink: 0, animation: 'pulse 1.2s ease-in-out infinite' },
};
