# uintel — Uploaded Intelligence

> Your browsing history, turned into a second brain. 100% private, runs on your device.

uintel is a Chrome extension that automatically converts your daily browsing into structured notes, extracts memories from your chat conversations, and lets you query everything through an AI chat — all without sending your history to any server.

---

## Screenshots

| Notes Tab | Daily Brief | Chat |
|-----------|-------------|------|
| ![Notes list](docs/screenshots/notes-list.png) | ![Daily brief](docs/screenshots/daily-brief.png) | ![Chat](docs/screenshots/chat.png) |

| Voice Note | Memories | Sync |
|------------|----------|------|
| ![Voice recording](docs/screenshots/voice-note.png) | ![Memories](docs/screenshots/memories.png) | ![Sync](docs/screenshots/sync.png) |

---

## How it works

```
Chrome history API / Takeout import
           │
           ▼
    pages table (SQLite)
           │
    ┌──────┴──────┐
    │             │
    ▼             ▼
Daily Brief    Hybrid Search
  (LLM)       (FTS + vectors)
    │             │
    ▼             │
notes table       │
    │             │
    ├─ memory extraction (LLM)
    │             │
    ▼             ▼
memories table ◄─── Chat (LLM)
compiled_knowledge      │
                        ▼
                   Answer + new memories
```

1. **Sync** your Chrome history (direct API or Takeout/CSV file)
2. **Generate a Daily Brief** — the LLM reads that day's pages and writes a structured note: Focus, Learned, Finds, Entities, Tags
3. **Memories are extracted** automatically from the brief (and from every chat turn), using a mem0-style ADD/UPDATE/DELETE decision loop against existing memories
4. **Chat** queries your history + notes + memories together — "what did I learn this week?" actually works

---

## Features

### 📓 Notes (primary tab)
- **Daily briefs** auto-generated from your browsing history for any date
- **gbrain-inspired two-layer design**: compiled summary above the line, raw source pages below
- **Manual notes** with Markdown support
- **Voice notes** via Chrome's native Speech Recognition — real-time transcription, no API cost
- Date navigation (`‹ ›`) through all days with history
- One-click **Regenerate** to refresh a brief

### 🧠 Memories
- Automatically extracted from both chat conversations and daily briefs
- mem0-style **ADD / UPDATE / DELETE / NONE** decision — no duplicate memories
- **`⟳ N` bulk sync button**: processes all notes that haven't had memories extracted yet, one at a time with progress
- Browse, delete, or clear all from the Notes → Memories segment

### 💬 Chat
- Full AI chat with context from: browsing history, daily notes, memories, compiled knowledge
- Hybrid search: **FTS5 keyword + cosine vector** fused with Reciprocal Rank Fusion + Ebbinghaus time decay
- Markdown rendered responses
- Conversation history persisted across sessions

### 📥 Sync
- **Direct Chrome history sync** via `chrome.history` API — no file export needed
- **File import**: Google Takeout HTML, Chrome BrowserHistory JSON, generic JSON, CSV/TSV, plain URL lists
- Deduplicates by URL, accumulates visit counts across imports
- Optional **OpenAI embeddings** for vector search (uses `text-embedding-3-small`)

### 📊 Stats
- Total pages, visit counts, date range
- Category breakdown with bar chart (16 categories)
- Top 10 domains by visit count

### ⚙️ Settings
- **Anthropic** (Claude) or **OpenAI** (GPT) as chat provider
- Model picker: claude-opus-4-6, claude-sonnet-4-6, claude-haiku-4-5, gpt-4o, gpt-4o-mini, gpt-4-turbo
- Separate OpenAI key for embeddings (optional — disables vector search if absent)
- Clear chat history

---

## Loading the extension

1. Open `chrome://extensions`
2. Enable **Developer mode** (toggle, top right)
3. Click **Load unpacked**
4. Select the `dist/` folder
5. Click the puzzle-piece icon → pin **Uploaded Intelligence**
6. Open the side panel

---

## Building from source

```bash
npm install
npm run build      # outputs to dist/
npm run dev        # watch mode — rebuilds on every save
```

Requires Node 18+.

---

## Tech stack

| Layer | Technology |
|-------|-----------|
| Extension | Chrome MV3, side panel, `chrome.history`, `chrome.storage` |
| UI | React 18 + TypeScript, Vite |
| Database | sql.js (SQLite compiled to WASM), persisted to IndexedDB |
| Search | FTS5 keyword + cosine vector, RRF fusion, Ebbinghaus decay |
| AI — chat | Anthropic Claude or OpenAI GPT (direct fetch, your key) |
| AI — embeddings | OpenAI `text-embedding-3-small` (optional) |
| AI — voice | Chrome Web Speech API (`webkitSpeechRecognition`), no API cost |
| Memory | mem0-style ADD/UPDATE/DELETE/NONE loop |

---

## Permissions

| Permission | Why |
|------------|-----|
| `history` | Read Chrome browsing history for sync |
| `storage` | Persist database and settings locally |
| `sidePanel` | Render the UI as a Chrome side panel |

No data ever leaves your device except the API calls you make to Anthropic/OpenAI using your own key.

---

## Privacy

- All history and notes stored locally in IndexedDB (SQLite WASM)
- API keys stored in `chrome.storage.local` — device only, never synced
- The extension makes no network requests of its own; all AI calls go directly from your browser to your chosen provider
- You can clear everything from Settings at any time
