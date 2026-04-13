/**
 * Chat engine — calls Anthropic Claude or OpenAI GPT with browsing context.
 * Identical to the mobile app version.
 */

export interface SearchResult {
  title: string;
  url: string;
  domain: string;
  category: string;
  visit_count: number;
  score: number;
}

export interface Memory {
  content: string;
  category: string;
  importance: number;
}

export interface KnowledgeTopic {
  topic: string;
  summary: string;
  evidence_count: number;
}

export interface BrainStats {
  pages: number;
  total_visits: number;
  categories: Record<string, number>;
  top_domains: Array<{ domain: string; visits: number }>;
  oldest_visit?: string | null;
  newest_visit?: string | null;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ExtractedMemory {
  content: string;
  category: string;
  importance: number;
}

export interface ChatConfig {
  provider: 'anthropic' | 'openai';
  apiKey: string;
  model: string;
}

// ── System prompt ─────────────────────────────────────────────────────────────

export interface DailyBriefSection {
  focus: string;
  learned: string[];
  finds: string[];
  entities: string[];
  tags: string[];
}

export interface NoteContext {
  date: string | null;
  title: string;
  body: string;
  tags: string[];
}

function buildSystemPrompt(
  results: SearchResult[],
  stats: BrainStats,
  memories: Memory[],
  knowledge: KnowledgeTopic[],
  notes: NoteContext[] = []
): string {
  const contextParts = results.slice(0, 15).map((r, i) =>
    `[${i + 1}] ${r.title}\n    URL: ${r.url}\n    Domain: ${r.domain} | Category: ${r.category} | Visits: ${r.visit_count}`
  );

  const statsText = [
    `Total pages: ${stats.pages}`,
    `Total visits: ${stats.total_visits}`,
    stats.oldest_visit ? `Oldest entry: ${stats.oldest_visit.slice(0, 10)}` : '',
    stats.newest_visit ? `Newest entry: ${stats.newest_visit.slice(0, 10)}` : '',
    Object.keys(stats.categories).length
      ? `Categories: ${Object.entries(stats.categories).map(([k, v]) => `${k}(${v})`).join(', ')}`
      : '',
    stats.top_domains.length
      ? `Top domains: ${stats.top_domains.slice(0, 8).map((d) => `${d.domain}(${d.visits} visits)`).join(', ')}`
      : '',
  ].filter(Boolean).join('\n');

  const memoryBlock = memories.length
    ? `\nWHAT I ALREADY KNOW ABOUT YOU (from past conversations):\n${memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')}`
    : '';

  const knowledgeBlock = knowledge.length
    ? `\nWHAT I KNOW ABOUT YOUR INTERESTS (synthesised from history):\n${knowledge.map((k) => `- ${k.topic} (${k.evidence_count} pages): ${k.summary}`).join('\n')}`
    : '';

  const notesBlock = notes.length
    ? `\nRECENT DAILY NOTES (your personal knowledge journal):\n${notes.map((n) => {
        const heading = n.date ? `[${n.date}]` : `[Note: ${n.title}]`;
        const snippet = n.body.slice(0, 300) + (n.body.length > 300 ? '…' : '');
        return `${heading}\n${snippet}`;
      }).join('\n\n---\n\n')}`
    : '';

  return `You are Uploaded Intelligence — an AI that analyses a person's browsing and search history to reveal deep insights about who they are.

IMPORTANT — understand what data you have:
- Browser history: pages visited (URL + title + visit_count)
- YouTube search history: queries the user typed into YouTube search (title starts with "YouTube Search: ...")
  → This tells you what they SEARCHED FOR, not necessarily what they watched or listened to
- You do NOT have Spotify/Apple Music play counts, YouTube watch history, or actual video watch times

When asked about "most listened to" or "most watched", answer based on what they searched for most — be clear this reflects search intent, not actual plays.

BRAIN STATISTICS:
${statsText}
${knowledgeBlock}
${notesBlock}
${memoryBlock}

RELEVANT DATA FOR THIS QUERY:
${contextParts.join('\n\n')}

RULES:
- Reference specific URLs, domains, and visit/search patterns from the data
- Draw connections between seemingly unrelated browsing habits
- Use memories from past conversations to give more personalised answers
- Be concise: 2-4 paragraphs max unless asked for more
- Distinguish between "you searched for X" vs "you watched/listened to X" — be precise
- Use visit_count to gauge frequency and importance
- When the data doesn't contain what's needed, say so and suggest how to get that data`;
}

// ── Anthropic ─────────────────────────────────────────────────────────────────

async function callAnthropic(
  systemPrompt: string,
  history: ChatMessage[],
  question: string,
  model: string,
  apiKey: string,
  maxTokens = 1024
): Promise<string> {
  const messages = [...history.slice(-10), { role: 'user' as const, content: question }];
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model, max_tokens: maxTokens, system: systemPrompt, messages }),
  });
  if (!response.ok) throw new Error(`Anthropic API error ${response.status}: ${await response.text()}`);
  const data = (await response.json()) as { content: Array<{ text: string }> };
  return data.content[0].text;
}

// ── OpenAI ────────────────────────────────────────────────────────────────────

async function callOpenAI(
  systemPrompt: string,
  history: ChatMessage[],
  question: string,
  model: string,
  apiKey: string,
  maxTokens = 1024
): Promise<string> {
  const messages = [
    { role: 'system' as const, content: systemPrompt },
    ...history.slice(-10),
    { role: 'user' as const, content: question },
  ];
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
  });
  if (!response.ok) throw new Error(`OpenAI API error ${response.status}: ${await response.text()}`);
  const data = (await response.json()) as { choices: Array<{ message: { content: string } }> };
  return data.choices[0].message.content;
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function ask(
  question: string,
  results: SearchResult[],
  stats: BrainStats,
  history: ChatMessage[],
  memories: Memory[],
  knowledge: KnowledgeTopic[],
  notes: NoteContext[],
  config: ChatConfig
): Promise<string> {
  const systemPrompt = buildSystemPrompt(results, stats, memories, knowledge, notes);
  if (config.provider === 'anthropic') {
    return callAnthropic(systemPrompt, history, question, config.model, config.apiKey);
  }
  return callOpenAI(systemPrompt, history, question, config.model, config.apiKey);
}

// ── Memory processing (mem0-style ADD / UPDATE / DELETE / NONE) ───────────────

export interface MemoryOperation {
  event: 'ADD' | 'UPDATE' | 'DELETE' | 'NONE';
  /** Temporary index matching the existing[] array for UPDATE / DELETE */
  id?: number;
  content: string;
  category: string;
  importance: number;
  old_memory?: string;
}

function buildMemoryPrompt(question: string, answer: string, existing: Memory[]): string {
  const existingBlock = existing.length
    ? existing
        .map((m, i) => `[${i}] (${m.category}, importance ${m.importance}) ${m.content}`)
        .join('\n')
    : 'None';

  return `You are a memory manager. Decide what to remember from this conversation.

EXISTING MEMORIES:
${existingBlock}

NEW CONVERSATION:
User: ${question}
Assistant: ${answer}

Rules:
- Extract 0-4 specific, long-term facts about the user (interests, goals, skills, preferences, personality, patterns).
- Skip temporary states, greetings, or generic observations.
- Each memory must start with "User".
- For each fact decide:
  ADD    — genuinely new, not in existing memories
  UPDATE — refines or corrects an existing memory (set "id" to the [index] of that memory)
  DELETE — an existing memory is now wrong/contradicted (set "id", leave content as the corrected replacement)
  NONE   — already captured, nothing to change
- Categories: insight | preference | goal | pattern | personality | skill
- Importance 1-5 (5 = core trait/goal, 1 = minor detail)

Return ONLY a JSON array, no prose:
[
  {"event":"ADD","content":"User...","category":"goal","importance":4},
  {"event":"UPDATE","id":0,"content":"User...","category":"skill","importance":3,"old_memory":"..."},
  {"event":"NONE"}
]
If nothing to remember, return: []`;
}

function parseLlmJson(raw: string): MemoryOperation[] {
  const parsed = JSON.parse(stripJsonFences(raw));
  return Array.isArray(parsed) ? parsed : [];
}

// ── Daily Brief generation ────────────────────────────────────────────────────

function stripJsonFences(raw: string): string {
  raw = raw.trim();
  if (raw.startsWith('```')) {
    const parts = raw.split('```');
    raw = parts[1] ?? parts[0];
    if (raw.startsWith('json')) raw = raw.slice(4);
  }
  return raw.trim();
}

function buildBriefPrompt(
  dateStr: string,
  pages: Array<{ url: string; title: string; domain: string; category: string; visits: number }>,
  existingKnowledge: KnowledgeTopic[]
): string {
  const pageList = pages.slice(0, 60).map((p, i) =>
    `[${i + 1}] ${p.title || p.url}\n    URL: ${p.url}\n    Domain: ${p.domain} | Category: ${p.category} | Visits: ${p.visits}`
  ).join('\n\n');

  const knowledgeCtx = existingKnowledge.length
    ? `EXISTING KNOWLEDGE BASE (what we already know about your interests):\n${existingKnowledge.map((k) => `- ${k.topic} (seen ${k.evidence_count}x): ${k.summary}`).join('\n')}\n\n`
    : '';

  return `You are a personal knowledge assistant. Generate a structured daily note for ${dateStr} based on the web pages visited that day.

${knowledgeCtx}PAGES VISITED ON ${dateStr}:
${pageList}

Rules:
- "focus": 1-2 sentences capturing the dominant theme or intent of the day's browsing.
- "learned": 3-7 specific things encountered or explored. Start each with a verb (e.g. "Explored...", "Researched...", "Discovered..."). Name actual tools, topics, or concepts from the URLs/titles.
- "finds": 2-5 notable resources worth remembering. Format: "Title — domain.com". Only include genuinely valuable pages, not routine visits.
- "entities": distinct people, companies, products, tools, or technologies that appeared (e.g. "React", "Sam Altman", "Vercel"). 3-10 entities, no generic words.
- "tags": 3-8 lowercase topic tags (e.g. "react", "machine-learning"). Use hyphens not spaces.

Return ONLY valid JSON, no prose:
{
  "focus": "...",
  "learned": ["...", "..."],
  "finds": ["...", "..."],
  "entities": ["...", "..."],
  "tags": ["...", "..."]
}

If pages are too varied or sparse, use focus: "Mixed browsing day with no clear dominant theme." and keep lists short.`;
}

export function briefToMarkdown(brief: DailyBriefSection): string {
  const lines: string[] = [];
  lines.push(`## Focus\n${brief.focus}`);
  if (brief.learned.length) {
    lines.push(`\n## Learned\n${brief.learned.map((l) => `- ${l}`).join('\n')}`);
  }
  if (brief.finds.length) {
    lines.push(`\n## Finds\n${brief.finds.map((f) => `- ${f}`).join('\n')}`);
  }
  if (brief.entities.length) {
    lines.push(`\n## Entities\n${brief.entities.join(', ')}`);
  }
  if (brief.tags.length) {
    lines.push(`\n## Tags\n${brief.tags.join(', ')}`);
  }
  return lines.join('\n');
}

export async function generateDailyBrief(
  dateStr: string,
  pages: Array<{ url: string; title: string; domain: string; category: string; visits: number }>,
  existingKnowledge: KnowledgeTopic[],
  config: ChatConfig
): Promise<DailyBriefSection> {
  const prompt = buildBriefPrompt(dateStr, pages, existingKnowledge);
  const system = 'You are a JSON-only daily note generator. Return only valid JSON.';
  try {
    let raw: string;
    if (config.provider === 'anthropic') {
      raw = await callAnthropic(system, [], prompt, config.model, config.apiKey, 800);
    } else {
      raw = await callOpenAI(system, [], prompt, config.model, config.apiKey, 800);
    }
    const parsed = JSON.parse(stripJsonFences(raw));
    return {
      focus:    String(parsed.focus ?? ''),
      learned:  Array.isArray(parsed.learned)  ? parsed.learned.map(String)  : [],
      finds:    Array.isArray(parsed.finds)    ? parsed.finds.map(String)    : [],
      entities: Array.isArray(parsed.entities) ? parsed.entities.map(String) : [],
      tags:     Array.isArray(parsed.tags)     ? parsed.tags.map(String)     : [],
    };
  } catch {
    return { focus: 'Could not generate brief.', learned: [], finds: [], entities: [], tags: [] };
  }
}

export async function processMemories(
  question: string,
  answer: string,
  existingMemories: Memory[],
  config: ChatConfig
): Promise<MemoryOperation[]> {
  const prompt = buildMemoryPrompt(question, answer, existingMemories);
  let raw: string;
  try {
    if (config.provider === 'anthropic') {
      raw = await callAnthropic('You are a JSON-only memory manager.', [], prompt, config.model, config.apiKey, 600);
    } else {
      raw = await callOpenAI('You are a JSON-only memory manager.', [], prompt, config.model, config.apiKey, 600);
    }
    return parseLlmJson(raw);
  } catch {
    return [];
  }
}
