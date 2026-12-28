import type { ChatOpen, ChatOpenedOn, MeraPageKey } from './chat-types';

const PAGES: Record<string, MeraPageKey> = {
  '/': 'feed',
  '/world': 'world',
  '/following': 'stories',
  '/you': 'profile',
  '/sources': 'sources',
};

/** The page key the Mera button names, as mera-app's: any page without its own chat is Settings. */
export function pageKeyFor(pathname: string): MeraPageKey {
  const path = pathname.replace(/\/+$/, '') || '/';
  return PAGES[path] ?? 'settings';
}

/** What the button opens: the article when the address names one, else the page. */
export function chatOpenFor(pathname: string, search: string): ChatOpen {
  const article = new URLSearchParams(search).get('article');
  return article ? { article } : { page: pageKeyFor(pathname) };
}

export interface Starter {
  label: string;
  /** What lands in the composer. A chip never sends. */
  draft: string;
}

const INTRO: Partial<Record<MeraPageKey, string>> = {
  feed: "You're on your Feed. Tell me what affects you, name something to follow, or ask me anything in the news.",
  world: 'Ask me about a headline, or tell me a country you want news from.',
  profile: "Hi, I'm Mera.\n\nTell me about your life: where you live, what you do, who you care about. I'll find the news that affects you. Share as much or as little as you like.",
  sources: 'Ask me about a publication, or tell me what you would like to follow.',
  settings: 'Ask me what I can do, or how Mera handles your data.',
};

const STARTERS: Partial<Record<MeraPageKey, Starter[]>> = {
  feed: [
    { label: 'I want more news about', draft: 'I want more news about ' },
    { label: 'Add where I live', draft: 'Add where I live' },
    { label: 'Follow a story', draft: 'Keep me updated on ' },
  ],
  world: [
    { label: 'A place I care about is', draft: 'A place I care about is ' },
    { label: "What's behind a headline I saw?", draft: "What's behind a headline I saw?" },
  ],
  profile: [
    { label: 'Change my facts', draft: 'Change my facts' },
    { label: 'Remove a fact', draft: 'Remove a fact' },
  ],
  sources: [
    { label: 'Who is behind a publication?', draft: 'Who is behind a publication?' },
    { label: 'I like to read about', draft: 'I like to read about ' },
  ],
  settings: [{ label: 'What can you do?', draft: 'What can you do?' }],
};

/** Mera's first line for what the chat is open on. */
export function introFor(on: ChatOpenedOn | null): string | null {
  if (!on) return null;
  if (on.kind === 'followStory') return "Tell me what you'd like to follow and I'll set it up.";
  if (on.kind === 'article') return 'Ask me about this article, or tell me if you want to follow its story.';
  return INTRO[on.page] ?? INTRO.settings!;
}

/** Chips that fill the composer for what the chat is open on. */
export function startersFor(on: ChatOpenedOn | null): Starter[] {
  return on?.kind === 'page' ? (STARTERS[on.page] ?? STARTERS.settings!) : [];
}

/** What the composer starts with: Following's typed text. */
export const draftFor = (on: ChatOpenedOn | null) => (on?.kind === 'followStory' ? (on.draft ?? '') : '');

/** The line under a reply being written, from the pod's phase key. */
export const phaseLine = (key: string | null) => (key === 'thinking' || key === null ? 'Thinking' : key === 'preparing' ? 'Getting ready' : 'Working on it');

/** Why a turn ended without an answer, from the pod's terminal key. */
export function terminalLine(key: string): string {
  if (key === 'leg-cap') return 'Mera used all its steps on this one. Try asking it in a smaller way.';
  if (key === 'no-route') return 'Mera could not reach your AI service.';
  return 'Mera could not finish that reply.';
}
