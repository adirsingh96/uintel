import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import { ask, processMemories, ChatMessage } from '../ai/chat';
import { hybridSearch, keywordOnlySearch } from '../search/hybrid';
import { getStats, getTopMemories, getKnowledge, saveMemory, updateMemory, deleteMemory, saveMessage, getHistory, listMemories, getRecentNotes } from '../db/operations';
import { MARKDOWN_CSS } from '../styles/markdown';
import { useConfig } from '../config';
import { embedBatch } from '../ai/embeddings';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

export default function ChatScreen() {
  const { config } = useConfig();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [memoryCount, setMemoryCount] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    getHistory(20).then((history) =>
      setMessages(history.map((h, i) => ({ id: String(i), role: h.role, content: h.content })))
    );
    getTopMemories(1).then((m) => setMemoryCount(m.length));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const send = async () => {
    const question = input.trim();
    if (!question || loading) return;

    setMessages((prev) => [...prev, { id: Date.now().toString(), role: 'user', content: question }]);
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setLoading(true);

    try {
      let queryEmbedding: number[] | null = null;
      if (config.embeddingApiKey) {
        try {
          const [emb] = await embedBatch([question], config.embeddingApiKey);
          queryEmbedding = emb;
        } catch { /* fall back to keyword */ }
      }

      const results = queryEmbedding
        ? await hybridSearch(question, queryEmbedding)
        : await keywordOnlySearch(question);

      const [stats, memories, knowledge, history, recentNotes] = await Promise.all([
        getStats(), getTopMemories(20), getKnowledge(15), getHistory(10), getRecentNotes(7),
      ]);

      const chatHistory: ChatMessage[] = history.map((h) => ({ role: h.role, content: h.content }));
      const chatConfig = { provider: config.chatProvider, apiKey: config.chatApiKey, model: config.chatModel };

      const answer = await ask(question, results, stats, chatHistory, memories, knowledge, recentNotes, chatConfig);

      setMessages((prev) => [...prev, { id: (Date.now() + 1).toString(), role: 'assistant', content: answer }]);
      await saveMessage('user', question);
      await saveMessage('assistant', answer);

      // Process memories in background (mem0-style ADD/UPDATE/DELETE/NONE)
      (async () => {
        try {
          const allMemories = await listMemories(50);
          const ops = await processMemories(question, answer, allMemories, chatConfig);
          let changed = false;
          for (const op of ops) {
            if (op.event === 'ADD') {
              await saveMemory(op.content, op.category, op.importance, 'chat');
              changed = true;
            } else if (op.event === 'UPDATE' && op.id != null && allMemories[op.id]) {
              await updateMemory((allMemories[op.id] as any).id, op.content, op.category, op.importance);
              changed = true;
            } else if (op.event === 'DELETE' && op.id != null && allMemories[op.id]) {
              await deleteMemory((allMemories[op.id] as any).id);
              changed = true;
            }
          }
          if (changed) {
            getTopMemories(1).then((m) => setMemoryCount(m.length));
            window.dispatchEvent(new CustomEvent('memories-updated'));
          }
        } catch {
          // memory processing is best-effort
        }
      })();
    } catch (err) {
      setMessages((prev) => [...prev, {
        id: (Date.now() + 1).toString(), role: 'assistant',
        content: `Error: ${err instanceof Error ? err.message : 'Something went wrong'}`,
      }]);
    } finally {
      setLoading(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  const onTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
  };

  return (
    <div style={S.container}>
      <div style={S.header}>
        <span style={S.title}>Uploaded Intelligence</span>
        {memoryCount > 0 && <span style={S.badge}>{memoryCount} memories</span>}
      </div>

      <div style={S.messageList}>
        {messages.length === 0 && (
          <div style={S.empty}>
            <div style={S.emptyIcon}>🧠</div>
            <div style={S.emptyText}>Ask anything about your browsing history.</div>
            <div style={S.emptyHint}>Import your history first via the Sync tab.</div>
          </div>
        )}
        {messages.map((msg) => (
          <div key={msg.id} style={{ display: 'flex', justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start' }}>
            <div
              className={msg.role === 'assistant' ? 'ai-bubble' : undefined}
              style={{ ...S.bubble, ...(msg.role === 'user' ? S.userBubble : S.aiBubble) }}
            >
              {msg.role === 'user' ? (
                <span style={{ ...S.bubbleText, ...S.userText }}>{msg.content}</span>
              ) : (
                <div style={{ ...S.bubbleText, ...S.aiText, ...S.markdown }}>
                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div style={{ ...S.bubble, ...S.aiBubble, ...S.typingBubble }}>
              <span style={S.dot} /><span style={{ ...S.dot, animationDelay: '0.2s' }} /><span style={{ ...S.dot, animationDelay: '0.4s' }} />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div style={S.inputRow}>
        <textarea
          ref={textareaRef}
          style={S.textarea}
          value={input}
          onChange={onTextareaChange}
          onKeyDown={onKeyDown}
          placeholder="Ask about your browsing history..."
          rows={1}
        />
        <button
          style={{ ...S.sendBtn, ...(!input.trim() || loading ? S.sendBtnDisabled : {}) }}
          onClick={send}
          disabled={!input.trim() || loading}
        >→</button>
      </div>

      <style>{`
        @keyframes bounce {
          0%, 80%, 100% { transform: translateY(0); opacity: 0.4; }
          40% { transform: translateY(-4px); opacity: 1; }
        }
        ${MARKDOWN_CSS}
      `}</style>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  container: { display: 'flex', flexDirection: 'column', height: '100%', background: '#0f0f13' },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '12px 16px', borderBottom: '1px solid #1f1f2e', flexShrink: 0,
  },
  title: { color: '#e2e8f0', fontSize: 16, fontWeight: 700, letterSpacing: 0.3 },
  badge: {
    background: '#1e1b4b', color: '#818cf8', fontSize: 11,
    padding: '2px 8px', borderRadius: 10,
  },
  messageList: {
    flex: 1, overflowY: 'auto', padding: '12px 12px 4px',
    display: 'flex', flexDirection: 'column', gap: 8,
  },
  empty: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 60 },
  emptyIcon: { fontSize: 40 },
  emptyText: { color: '#9ca3af', fontSize: 14, textAlign: 'center' },
  emptyHint: { color: '#4b5563', fontSize: 12, textAlign: 'center' },
  bubble: { maxWidth: '88%', borderRadius: 16, padding: '10px 14px' },
  userBubble: { background: '#4f46e5' },
  aiBubble: { background: '#1e1e2e' },
  bubbleText: { fontSize: 14, lineHeight: '22px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  userText: { color: '#fff' },
  aiText: { color: '#e2e8f0' },
  typingBubble: { display: 'flex', gap: 4, alignItems: 'center', padding: '12px 16px' },
  dot: {
    display: 'inline-block', width: 6, height: 6,
    borderRadius: '50%', background: '#6366f1',
    animation: 'bounce 1.2s infinite',
  },
  inputRow: {
    display: 'flex', alignItems: 'flex-end', gap: 8,
    padding: '10px 12px', borderTop: '1px solid #1f1f2e',
    background: '#0f0f13', flexShrink: 0,
  },
  textarea: {
    flex: 1, background: '#1e1e2e', color: '#e2e8f0',
    border: 'none', borderRadius: 20,
    padding: '9px 14px', fontSize: 14, lineHeight: '22px',
    resize: 'none', outline: 'none', maxHeight: 120,
    fontFamily: 'inherit',
  },
  sendBtn: {
    width: 38, height: 38, borderRadius: '50%',
    background: '#4f46e5', color: '#fff',
    border: 'none', cursor: 'pointer', fontSize: 18,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    flexShrink: 0,
  },
  sendBtnDisabled: { background: '#374151', cursor: 'not-allowed' },
  markdown: { lineHeight: '22px' },
};
