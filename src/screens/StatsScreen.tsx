import React, { useEffect, useState } from 'react';
import { getStats } from '../db/operations';
import { BrainStats } from '../ai/chat';

export default function StatsScreen() {
  const [stats, setStats] = useState<BrainStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getStats().then((s) => { setStats(s); setLoading(false); });
  }, []);

  if (loading) return <div style={S.center}><div style={S.spinner} /></div>;

  if (!stats || stats.pages === 0) {
    return (
      <div style={S.center}>
        <div style={{ fontSize: 40 }}>📊</div>
        <div style={S.emptyText}>No data yet</div>
        <div style={S.emptyHint}>Go to Sync to import your browser history.</div>
      </div>
    );
  }

  const categoryColors: Record<string, string> = {
    development: '#818cf8', social_media: '#f472b6', research: '#34d399',
    news: '#fbbf24', shopping: '#fb923c', reading: '#a78bfa',
    design: '#22d3ee', productivity: '#86efac', entertainment: '#f87171',
    music: '#c084fc', learning: '#67e8f9', food: '#fdba74',
    fitness: '#4ade80', gaming: '#a3e635', travel: '#60a5fa',
    other: '#6b7280',
  };

  const topCategories = Object.entries(stats.categories)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const maxCatCount = topCategories[0]?.[1] ?? 1;

  return (
    <div style={S.container}>
      <div style={S.scroll}>
        <h1 style={S.title}>Brain Stats</h1>

        {/* Summary */}
        <div style={S.row2}>
          <div style={S.statCard}>
            <div style={S.statValue}>{stats.pages.toLocaleString()}</div>
            <div style={S.statLabel}>Pages</div>
          </div>
          <div style={S.statCard}>
            <div style={S.statValue}>{stats.total_visits.toLocaleString()}</div>
            <div style={S.statLabel}>Visits</div>
          </div>
        </div>

        {stats.oldest_visit && (
          <div style={S.card}>
            <div style={S.cardTitle}>Date Range</div>
            <div style={S.dateRow}>
              <span style={S.dateLabel}>Oldest</span>
              <span style={S.dateVal}>{stats.oldest_visit?.slice(0, 10)}</span>
            </div>
            <div style={S.dateRow}>
              <span style={S.dateLabel}>Newest</span>
              <span style={S.dateVal}>{stats.newest_visit?.slice(0, 10)}</span>
            </div>
          </div>
        )}

        {/* Categories */}
        {topCategories.length > 0 && (
          <div style={S.card}>
            <div style={S.cardTitle}>Categories</div>
            {topCategories.map(([cat, count]) => (
              <div key={cat} style={S.catRow}>
                <span style={S.catName}>{cat.replace('_', ' ')}</span>
                <div style={S.barBg}>
                  <div style={{
                    ...S.barFill,
                    width: `${(count / maxCatCount) * 100}%`,
                    background: categoryColors[cat] ?? '#6366f1',
                  }} />
                </div>
                <span style={S.catCount}>{count}</span>
              </div>
            ))}
          </div>
        )}

        {/* Top domains */}
        {stats.top_domains.length > 0 && (
          <div style={S.card}>
            <div style={S.cardTitle}>Top Domains</div>
            {stats.top_domains.map((d, i) => (
              <div key={d.domain} style={S.domainRow}>
                <span style={S.domainRank}>{i + 1}</span>
                <span style={S.domainName}>{d.domain}</span>
                <span style={S.domainVisits}>{d.visits.toLocaleString()} visits</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  container: { display: 'flex', flexDirection: 'column', height: '100%', background: '#0f0f13' },
  scroll: { flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 },
  title: { color: '#e2e8f0', fontSize: 22, fontWeight: 700, margin: 0 },
  center: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 10 },
  spinner: { width: 28, height: 28, border: '3px solid #1e1e2e', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  emptyText: { color: '#9ca3af', fontSize: 14 },
  emptyHint: { color: '#4b5563', fontSize: 12 },
  row2: { display: 'flex', gap: 12 },
  statCard: { flex: 1, background: '#1e1e2e', borderRadius: 12, padding: '16px 12px', textAlign: 'center' },
  statValue: { color: '#818cf8', fontSize: 28, fontWeight: 700, lineHeight: 1 },
  statLabel: { color: '#9ca3af', fontSize: 12, marginTop: 6 },
  card: { background: '#1e1e2e', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 },
  cardTitle: { color: '#a5b4fc', fontSize: 13, fontWeight: 600, marginBottom: 2 },
  dateRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  dateLabel: { color: '#6b7280', fontSize: 12 },
  dateVal: { color: '#e2e8f0', fontSize: 12 },
  catRow: { display: 'flex', alignItems: 'center', gap: 8 },
  catName: { color: '#9ca3af', fontSize: 12, minWidth: 90, textTransform: 'capitalize' },
  barBg: { flex: 1, height: 6, background: '#111827', borderRadius: 3, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, transition: 'width 0.4s' },
  catCount: { color: '#6b7280', fontSize: 11, minWidth: 32, textAlign: 'right' },
  domainRow: { display: 'flex', alignItems: 'center', gap: 10 },
  domainRank: { color: '#4b5563', fontSize: 12, minWidth: 18, textAlign: 'center' },
  domainName: { color: '#e2e8f0', fontSize: 13, flex: 1 },
  domainVisits: { color: '#6b7280', fontSize: 11 },
};
