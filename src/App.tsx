import React, { useEffect, useState } from 'react';
import { initSchema } from './db/schema';
import NotesScreen from './screens/NotesScreen';
import ChatScreen from './screens/ChatScreen';
import SyncScreen from './screens/SyncScreen';
import StatsScreen from './screens/StatsScreen';
import SettingsScreen from './screens/SettingsScreen';

type Tab = 'notes' | 'chat' | 'sync' | 'stats' | 'settings';

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'notes',    label: 'Notes',    icon: '📓' },
  { id: 'chat',     label: 'Chat',     icon: '💬' },
  { id: 'sync',     label: 'Sync',     icon: '📥' },
  { id: 'stats',    label: 'Stats',    icon: '📊' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
];

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('notes');

  useEffect(() => {
    initSchema().then(() => setReady(true)).catch((e) => setError(String(e)));
  }, []);

  if (!ready && !error) {
    return (
      <div style={S.loading}>
        <div style={S.spinner} />
        <span style={S.loadingText}>Starting up...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div style={S.loading}>
        <span style={{ color: '#f87171', fontSize: 14 }}>Failed to initialize: {error}</span>
      </div>
    );
  }

  return (
    <div style={S.root}>
      <div style={S.content}>
        {tab === 'notes'    && <NotesScreen />}
        {tab === 'chat'     && <ChatScreen />}
        {tab === 'sync'     && <SyncScreen onDataImported={() => setTab('notes')} />}
        {tab === 'stats'    && <StatsScreen />}
        {tab === 'settings' && <SettingsScreen />}
      </div>
      <nav style={S.tabBar}>
        {TABS.map((t) => (
          <button key={t.id} style={{ ...S.tabBtn, ...(tab === t.id ? S.tabBtnActive : {}) }} onClick={() => setTab(t.id)}>
            <span style={S.tabIcon}>{t.icon}</span>
            <span style={{ ...S.tabLabel, ...(tab === t.id ? S.tabLabelActive : {}) }}>{t.label}</span>
          </button>
        ))}
      </nav>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  root: {
    display: 'flex', flexDirection: 'column', height: '100vh',
    background: '#0f0f13', color: '#e2e8f0',
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  content: { flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' },
  loading: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    height: '100vh', background: '#0f0f13', gap: 12,
  },
  spinner: {
    width: 32, height: 32, border: '3px solid #1e1e2e',
    borderTopColor: '#6366f1', borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
  loadingText: { color: '#9ca3af', fontSize: 13 },
  tabBar: {
    display: 'flex', borderTop: '1px solid #1f1f2e',
    background: '#0f0f13', padding: '4px 0 8px',
  },
  tabBtn: {
    flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
    gap: 2, padding: '6px 0', background: 'none', border: 'none',
    cursor: 'pointer', borderRadius: 8,
  },
  tabBtnActive: {},
  tabIcon: { fontSize: 18, lineHeight: 1 },
  tabLabel: { fontSize: 10, color: '#4b5563' },
  tabLabelActive: { color: '#818cf8' },
};
