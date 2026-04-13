/**
 * URL categorizer — identical to mobile app version.
 */

const DOMAIN_RULES: Array<[string[], string]> = [
  [['github.com', 'stackoverflow.com', 'npmjs.com', 'pypi.org', 'developer.mozilla.org', 'docs.', 'gitlab.com', 'bitbucket.org', 'codepen.io', 'jsfiddle.net'], 'development'],
  [['reddit.com', 'twitter.com', 'x.com', 'instagram.com', 'linkedin.com', 'facebook.com', 'tiktok.com'], 'social_media'],
  [['arxiv.org', 'scholar.google', 'pubmed.ncbi', 'ieee.org', 'researchgate.net', 'semanticscholar.org'], 'research'],
  [['techcrunch.com', 'theverge.com', 'bbc.com', 'nytimes.com', 'reuters.com', 'news.ycombinator.com', 'ycombinator.com', 'wired.com'], 'news'],
  [['amazon.com', 'amazon.in', 'ebay.com', 'flipkart.com', 'etsy.com', 'shopify.com', 'myntra.com'], 'shopping'],
  [['medium.com', 'substack.com', 'dev.to', 'hashnode.com', 'mirror.xyz'], 'reading'],
  [['figma.com', 'canva.com', 'dribbble.com', 'behance.net', 'adobe.com'], 'design'],
  [['gmail.com', 'docs.google.com', 'notion.so', 'slack.com', 'trello.com', 'airtable.com', 'asana.com', 'linear.app'], 'productivity'],
  [['netflix.com', 'hotstar.com', 'primevideo.com', 'hulu.com', 'twitch.tv', 'spotify.com', 'soundcloud.com'], 'entertainment'],
];

const YT_MUSIC_KEYWORDS = ['song', 'songs', 'music', 'lyric', 'lyrics', 'album', 'playlist', 'remix', 'bhajan', 'gazal', 'lofi', 'beats', 'instrumental', 'cover', 'mashup', 'audio'];
const YT_FOOD_KEYWORDS = ['recipe', 'food', 'cooking', 'dal', 'curry', 'baking', 'chef', 'kitchen', 'meal', 'dinner', 'lunch', 'breakfast', 'snack'];
const YT_FITNESS_KEYWORDS = ['exercise', 'workout', 'yoga', 'gym', 'fitness', 'weight loss', 'belly fat', 'abs', 'cardio', 'running', 'meditation', 'stretching'];
const YT_LEARNING_KEYWORDS = ['tutorial', 'explained', 'how to', 'course', 'learn', 'lecture', 'interview prep', 'dsa', 'algorithm', 'python', 'javascript', 'react', 'system design', 'machine learning', 'ai'];
const YT_PODCAST_KEYWORDS = ['podcast', 'interview', 'talk', 'discussion', 'episode', 'joe rogan', 'lex fridman'];
const YT_COMEDY_KEYWORDS = ['funny', 'comedy', 'standup', 'meme', 'prank', 'roast', 'parody', 'sketch'];
const YT_TRAVEL_KEYWORDS = ['travel', 'vlog', 'road trip', 'destination', 'scenic', 'tour', 'explore', 'trip'];
const YT_KIDS_KEYWORDS = ['kids', 'cartoon', 'nursery', 'rhyme', 'children', 'baby', 'toddler', 'peppa', 'cocomelon'];
const YT_MOVIES_KEYWORDS = ['trailer', 'review', 'web series', 'bollywood', 'ott', 'netflix', 'movie', 'film', 'series', 'season', 'episode'];
const YT_GAMING_KEYWORDS = ['gaming', 'gameplay', 'walkthrough', 'esports', 'pubg', 'valorant', 'minecraft', 'gta', 'fortnite'];

function extractYtQuery(url: string, title: string): string {
  try {
    const q = new URL(url).searchParams.get('search_query') ?? '';
    if (q) return q.toLowerCase();
  } catch { /* ignore */ }
  return title.replace(/^YouTube Search:\s*/i, '').toLowerCase();
}

function categorizeYouTube(url: string, title: string): string {
  const query = extractYtQuery(url, title);
  if (YT_MUSIC_KEYWORDS.some((k) => query.includes(k))) return 'music';
  if (YT_FOOD_KEYWORDS.some((k) => query.includes(k))) return 'food';
  if (YT_FITNESS_KEYWORDS.some((k) => query.includes(k))) return 'fitness';
  if (YT_LEARNING_KEYWORDS.some((k) => query.includes(k))) return 'learning';
  if (YT_PODCAST_KEYWORDS.some((k) => query.includes(k))) return 'podcast';
  if (YT_COMEDY_KEYWORDS.some((k) => query.includes(k))) return 'comedy';
  if (YT_TRAVEL_KEYWORDS.some((k) => query.includes(k))) return 'travel';
  if (YT_KIDS_KEYWORDS.some((k) => query.includes(k))) return 'kids';
  if (YT_MOVIES_KEYWORDS.some((k) => query.includes(k))) return 'movies_shows';
  if (YT_GAMING_KEYWORDS.some((k) => query.includes(k))) return 'gaming';
  return 'entertainment';
}

export function extractDomain(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function categorize(url: string, title: string): string {
  const domain = extractDomain(url);
  if (domain === 'youtube.com' || domain === 'm.youtube.com') return categorizeYouTube(url, title);
  for (const [patterns, category] of DOMAIN_RULES) {
    if (patterns.some((p) => domain.includes(p))) return category;
  }
  return 'other';
}
