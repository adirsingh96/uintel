import React, { useState, useEffect } from 'react';
import { useConfig, AppConfig } from '../config';
import { clearHistory } from '../db/operations';

const ANTHROPIC_MODELS = ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-haiku-4-5-20251001'];
const OPENAI_MODELS = ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo'];

function Field({ label, value, onChange, placeholder, secret, hint }: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; secret?: boolean; hint?: string;
}) {
  return (
    <div style={S.field}>
      <div style={S.fieldLabel}>{label}</div>
      {hint && <div style={S.fieldHint}>{hint}</div>}
      <input
        type={secret ? 'password' : 'text'}
        style={S.fieldInput}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
      />
    </div>
  );
}

export default function SettingsScreen() {
  const { config, update } = useConfig();
  const [local, setLocal] = useState<AppConfig>(config);
  const [saved, setSaved] = useState(false);
  const [historyCleared, setHistoryCleared] = useState(false);

  useEffect(() => { setLocal(config); }, [config]);

  const set = (key: keyof AppConfig) => (val: string | boolean) =>
    setLocal((prev) => ({ ...prev, [key]: val }));

  const save = async () => {
    await update(local);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const onClearHistory = async () => {
    await clearHistory();
    setHistoryCleared(true);
    setTimeout(() => setHistoryCleared(false), 2000);
  };

  const models = local.chatProvider === 'anthropic' ? ANTHROPIC_MODELS : OPENAI_MODELS;

  return (
    <div style={S.container}>
      <div style={S.scroll}>
        <h1 style={S.title}>Settings</h1>

        {/* Provider */}
        <div style={S.sectionLabel}>Chat Provider</div>
        <div style={S.card}>
          <div style={S.providerRow}>
            {(['anthropic', 'openai'] as const).map((p) => (
              <button
                key={p}
                style={{ ...S.providerBtn, ...(local.chatProvider === p ? S.providerBtnActive : {}) }}
                onClick={() => { set('chatProvider')(p); set('chatModel')((p === 'anthropic' ? ANTHROPIC_MODELS : OPENAI_MODELS)[0]); }}
              >
                <span style={{ ...S.providerText, ...(local.chatProvider === p ? S.providerTextActive : {}) }}>
                  {p === 'anthropic' ? 'Anthropic (Claude)' : 'OpenAI (GPT)'}
                </span>
              </button>
            ))}
          </div>

          <div style={S.fieldLabel}>Model</div>
          <div style={S.modelList}>
            {models.map((m) => (
              <button
                key={m}
                style={{ ...S.modelBtn, ...(local.chatModel === m ? S.modelBtnActive : {}) }}
                onClick={() => set('chatModel')(m)}
              >
                <span style={{ ...S.modelText, ...(local.chatModel === m ? S.modelTextActive : {}) }}>{m}</span>
              </button>
            ))}
          </div>
        </div>

        {/* API Keys */}
        <div style={S.sectionLabel}>API Keys</div>
        <div style={S.card}>
          <Field
            label={local.chatProvider === 'anthropic' ? 'Anthropic API Key' : 'OpenAI Chat API Key'}
            value={local.chatApiKey}
            onChange={set('chatApiKey')}
            placeholder="sk-ant-... or sk-..."
            secret
            hint="Used for chat responses"
          />
          <Field
            label="OpenAI Embedding API Key"
            value={local.embeddingApiKey}
            onChange={set('embeddingApiKey')}
            placeholder="sk-..."
            secret
            hint="For vector search (text-embedding-3-small). Leave blank for keyword-only search."
          />
        </div>

        <button style={{ ...S.saveBtn, ...(saved ? S.saveBtnDone : {}) }} onClick={save}>
          {saved ? '✓ Saved!' : 'Save Settings'}
        </button>

        {/* Danger zone */}
        <div style={S.sectionLabel}>Data</div>
        <div style={S.card}>
          <button style={S.dangerBtn} onClick={onClearHistory}>
            {historyCleared ? '✓ Cleared' : 'Clear Chat History'}
          </button>
        </div>

        {/* Info */}
        <div style={{ ...S.card, gap: 12 }}>
          <div>
            <div style={S.infoTitle}>How to get API keys</div>
            <div style={S.infoText}>• Anthropic: console.anthropic.com{'\n'}• OpenAI: platform.openai.com/api-keys</div>
          </div>
          <div>
            <div style={S.infoTitle}>Privacy</div>
            <div style={S.infoText}>
              All browsing data is stored locally in SQLite (IndexedDB).{'\n'}
              API keys are stored in chrome.storage.local on your device.{'\n'}
              Data is only sent to AI APIs when you ask a question.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  container: { display: 'flex', flexDirection: 'column', height: '100%', background: '#0f0f13' },
  scroll: { flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 },
  title: { color: '#e2e8f0', fontSize: 22, fontWeight: 700, margin: 0 },
  sectionLabel: { color: '#a5b4fc', fontSize: 12, fontWeight: 600, marginTop: 4 },
  card: { background: '#1e1e2e', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 },
  providerRow: { display: 'flex', gap: 8 },
  providerBtn: { flex: 1, padding: '9px 4px', borderRadius: 8, border: '1px solid #374151', background: 'none', cursor: 'pointer' },
  providerBtnActive: { borderColor: '#6366f1', background: '#1e1b4b' },
  providerText: { color: '#6b7280', fontSize: 12, fontWeight: 500 },
  providerTextActive: { color: '#818cf8' },
  fieldLabel: { color: '#9ca3af', fontSize: 11, fontWeight: 600 },
  fieldHint: { color: '#4b5563', fontSize: 11 },
  fieldInput: {
    background: '#111827', color: '#e2e8f0', border: '1px solid #1f2937',
    borderRadius: 8, padding: '8px 12px', fontSize: 13,
    outline: 'none', width: '100%',
    fontFamily: 'inherit',
  },
  field: { display: 'flex', flexDirection: 'column', gap: 4 },
  modelList: { display: 'flex', flexDirection: 'column', gap: 6 },
  modelBtn: { padding: '7px 12px', borderRadius: 8, border: '1px solid #374151', background: 'none', cursor: 'pointer', textAlign: 'left' },
  modelBtnActive: { borderColor: '#6366f1', background: '#1e1b4b' },
  modelText: { color: '#6b7280', fontSize: 12 },
  modelTextActive: { color: '#818cf8' },
  saveBtn: { background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 10, padding: '12px 0', fontSize: 14, fontWeight: 600, cursor: 'pointer' },
  saveBtnDone: { background: '#16a34a' },
  dangerBtn: { background: 'none', color: '#f87171', border: '1px solid #991b1b', borderRadius: 8, padding: '9px 0', fontSize: 13, cursor: 'pointer' },
  infoTitle: { color: '#a5b4fc', fontSize: 11, fontWeight: 600, marginBottom: 4 },
  infoText: { color: '#6b7280', fontSize: 12, lineHeight: '18px', whiteSpace: 'pre-line' },
};
