/**
 * What the website's chat reads from the pod: the pod's PodServices.chat view, passed through as is by
 * GET /api/chat/ and every chat action, and streamed by GET /api/chat/stream/ (one JSON view per line,
 * blank lines are heartbeats). Copy the site shows (intro, starters, phase and terminal lines) is the
 * site's own: the pod sends keys.
 */

import type { FeedbackHandoff } from 'mera-news-pod/plugin-api';

/** mera-app's page keys; the site uses the first six. */
export type MeraPageKey = 'feed' | 'interest' | 'stories' | 'world' | 'checks' | 'library' | 'profile' | 'facts' | 'sources' | 'settings';

export type ChatOpen =
  /** note: sent at once as the reader's first message, for a note of the Inbox. */
  | { page: MeraPageKey; subject?: string; note?: string }
  /** An article: the pod loads its data by id. follow: send "I want to follow this story" at once. feedback: the feedback sheet's answers so far. */
  | { article: string; follow?: true; feedback?: FeedbackHandoff }
  /** Following's box: the follow-story chat with the typed text as a draft, never sent. */
  | { followStory: true; draft?: string };

export type ChatOpenedOn =
  | { kind: 'page'; page: MeraPageKey; subject?: string }
  | { kind: 'article'; article: string; title: string }
  | { kind: 'followStory'; draft?: string };

export type CardView =
  /** Mera asks with choices; a chip sends its text. */
  | { kind: 'choice'; id: string; question: string | null; options: string[]; answered: boolean }
  /** Readings of a fact to save; one is picked by index. replaces: the fact it would update. */
  | { kind: 'facts'; id: string; options: string[]; replaces: { id: string; statement: string } | null; status: 'pending' | 'saved' | 'skipped'; saved: string[]; stale: boolean }
  /** A line saying what changed in the profile. Read-only. */
  | { kind: 'factChange'; id: string; action: 'saved' | 'deleted' | 'deleteKept' | 'updated'; statements: string[] }
  /** Remove these facts: Remove or Keep. */
  | { kind: 'delete'; id: string; statements: string[]; status: 'pending' | 'removed' | 'kept'; stale: boolean }
  /** What to follow, narrowest event to broadest story; tick one or more, then Follow. */
  | {
      kind: 'follow';
      id: string;
      options: { label: string; outcome?: 'following' | 'already' | 'failed' }[];
      status: 'pending' | 'followed' | 'addedToProfile' | 'dismissed' | 'expired';
    }
  /** Any other change Mera proposes: Apply or Cancel; chooseOne: pick one of actions by index. */
  | { kind: 'proposal'; id: string; explanation: string; expectedEffects: string; actions: unknown[]; chooseOne: boolean; status: 'pending' | 'applied' | 'cancelled' | 'expired' };

export interface ChatMessageView {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  failed?: true;
  stopped?: true;
  /** From an earlier session of this conversation. */
  earlier?: true;
  cards: CardView[];
}

export interface ChatView {
  conversationId: string | null;
  openedOn: ChatOpenedOn | null;
  busy: boolean;
  /** Key of the current step while busy ('thinking', ...): the site turns it into a line. */
  phase: string | null;
  /** Key of why the last turn ended without an answer ('leg-cap', 'turn-failed', ...). */
  terminal: string | null;
  canRetry: boolean;
  /** The pod ended this chat for safety (its warning was issued): no more messages can be sent. */
  blocked: boolean;
  messages: ChatMessageView[];
}

/** POST /api/chat/send/: accepted is false when the pod refused the text (a turn was running); view is the chat as it is. */
export interface ChatSent {
  accepted: boolean;
  view: ChatView;
}

/** POST /api/chat/older/ {before?}: earlier messages; cursor feeds the next call. */
export interface ChatOlder {
  messages: ChatMessageView[];
  more: boolean;
  cursor: string | null;
}

export type ChatAct = { card: string } & (
  | { type: 'choice'; option: string }
  | { type: 'follow'; labels: string[] }
  | { type: 'dismissFollow' }
  | { type: 'saveFacts'; option: number; keepBoth?: boolean }
  | { type: 'skipFacts' }
  | { type: 'delete'; choice: 'remove' | 'keep' }
  | { type: 'proposal'; choice: 'apply' | 'cancel'; option?: number }
);

/** Pod error codes a chat call can answer with. */
export type ChatErrorCode = 'no_ai_service' | 'not_found' | 'bad_input' | 'unknown_card' | 'card_expired' | 'card_blocked' | 'news_unavailable';
