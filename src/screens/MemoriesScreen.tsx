import React, { useEffect, useState } from 'react';
import { listMemories, deleteMemory, clearMemories } from '../db/operations';

interface MemoryRow {
  id: number;
  content: string;
  category: string;
  importance: number;
}

const CATEGORY_COLORS: Record<string, string> = {
  insight: '#818cf8', preference: '#34d399', goal: '#fbbf24',
  pattern: '#60a5fa', personality: '#f472b6', skill: '#a78bfa',
};

export default function MemoriesScreen() {
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = () => {
    listMemories(100).then((rows) => {
      setMemories(rows as MemoryRow[]);
      setLoading(false);
    });
  };

  useEffect(() => {
    load();
    window.addEventListener('memories-updated', load);
    return () => window.removeEventListener('memories-updated', load);
  }, []);

  const onDelete = async (id: number) => {
    await deleteMemory(id);
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  const onClear = async () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    await clearMemories();
    setMemories([]);
    setConfirmClear(false);
  };

  if (loading) {
    return <div style={S.center}><div style={S.spinner} /></div>;
  }

  return (
    <div style={S.container}>
      <div style={S.header}>
        <h1 style={S.title}>Memories</h1>
        {memories.length > 0 && (
          <button
            style={{ ...S.clearBtn, ...(confirmClear ? S.clearBtnConfirm : {}) }}
            onClick={onClear}
            onBlur={() => setConfirmClear(false)}
          >
            {confirmClear ? 'Tap again to confirm' : 'Clear all'}
          </button>
        )}
      </div>

      {memories.length === 0 ? (
        <div style={S.empty}>
          <div style={{ fontSize: 40 }}>🧠</div>
          <div style={S.emptyText}>No memories yet</div>
          <div style={S.emptyHint}>Memories are extracted automatically as you chat.</div>
        </div>
      ) : (
        <div style={S.list}>
          <div style={S.count}>{memories.length} memories stored</div>
          {memories.map((m) => (
            <div key={m.id} style={S.memCard}>
              <div style={S.memHeader}>
                <span style={{ ...S.catBadge, background: CATEGORY_COLORS[m.category] ?? '#6366f1' + '22', color: CATEGORY_COLORS[m.category] ?? '#818cf8', borderColor: CATEGORY_COLORS[m.category] ?? '#6366f1' }}>
                  {m.category}
                </span>
                <div style={S.importance}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <span key={i} style={{ ...S.dot, ...(i < m.importance ? S.dotFilled : {}) }} />
                  ))}
                </div>
                <button style={S.deleteBtn} onClick={() => onDelete(m.id)} title="Delete">×</button>
              </div>
              <p style={S.memContent}>{m.content}</p>
            </div>
          ))}
        </div>
      )}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  container: { display: 'flex', flexDirection: 'column', height: '100%', background: '#0f0f13' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px 8px', flexShrink: 0 },
  title: { color: '#e2e8f0', fontSize: 22, fontWeight: 700, margin: 0 },
  clearBtn: { fontSize: 12, color: '#6b7280', background: 'none', border: '1px solid #374151', borderRadius: 8, padding: '4px 10px', cursor: 'pointer' },
  clearBtnConfirm: { color: '#f87171', borderColor: '#f87171' },
  list: { flex: 1, overflowY: 'auto', padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 },
  count: { color: '#4b5563', fontSize: 11, paddingTop: 8, paddingBottom: 4 },
  center: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' },
  spinner: { width: 28, height: 28, border: '3px solid #1e1e2e', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  empty: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyText: { color: '#9ca3af', fontSize: 14 },
  emptyHint: { color: '#4b5563', fontSize: 12, textAlign: 'center' },
  memCard: { background: '#1e1e2e', borderRadius: 12, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 },
  memHeader: { display: 'flex', alignItems: 'center', gap: 8 },
  catBadge: { fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 8, border: '1px solid', background: 'transparent' },
  importance: { display: 'flex', gap: 3, flex: 1 },
  dot: { width: 6, height: 6, borderRadius: '50%', background: '#374151' },
  dotFilled: { background: '#6366f1' },
  deleteBtn: { background: 'none', border: 'none', color: '#6b7280', fontSize: 18, cursor: 'pointer', lineHeight: 1, padding: '0 2px' },
  memContent: { color: '#d1d5db', fontSize: 13, lineHeight: '20px', margin: 0 },
};
