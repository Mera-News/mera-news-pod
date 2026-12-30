// Ported from mera-app components/custom/feed/feed-row-display.ts: what one Feed row shows, decided
// once per session, so a card never changes under the reader. The fronting article stays unless Mera
// discards it, a note area that was once pending keeps its place, and the card size and the "N more
// reports" line are decided at the first render.
import { client } from '../client';
import type { SuggestionRow } from '../article-view';
import type { FeedItem } from './feed-order';

export interface FeedRowSession {
  /** Row id to the suggestion that fronted it when it first rendered. */
  readonly frozenRep: Map<string, SuggestionRow>;
  readonly wasPending: Set<string>;
  readonly hasSimilar: Set<string>;
  readonly compact: Map<string, boolean>;
}

export const newFeedRowSession = (): FeedRowSession => ({ frozenRep: new Map(), wasPending: new Set(), hasSimilar: new Set(), compact: new Map() });

/** The frozen article's live row, without recording anything. */
export function displayedSuggestionOf(item: FeedItem, liveById: ReadonlyMap<string, SuggestionRow>, session: FeedRowSession): SuggestionRow {
  const frozen = session.frozenRep.get(item.id) ?? item.suggestion;
  const live = liveById.get(frozen._id) ?? frozen;
  const { isReadBelowGate } = client<{ isReadBelowGate(row: SuggestionRow): boolean }>('feed-ordering/pending-visibility');
  if (!isReadBelowGate(live) || frozen._id === item.suggestion._id) return live;
  return liveById.get(item.suggestion._id) ?? item.suggestion;
}

export function resolveFeedRowDisplay(item: FeedItem, liveById: ReadonlyMap<string, SuggestionRow>, session: FeedRowSession) {
  if (!session.frozenRep.has(item.id)) {
    session.frozenRep.set(item.id, item.suggestion);
    if (item.memberCount > 1) session.hasSimilar.add(item.id);
    const { relevanceBandRank } = client<{ relevanceBandRank(relevance: number): number }>('feed-ordering/priority-order');
    session.compact.set(item.id, relevanceBandRank(item.suggestion.relevance ?? 0) > 2);
  }
  const suggestion = displayedSuggestionOf(item, liveById, session);
  if (suggestion.status !== 'complete') session.wasPending.add(item.id);
  return {
    suggestion,
    reserveNoteSpace: session.wasPending.has(item.id),
    compact: session.compact.get(item.id) ?? false,
    similar: session.hasSimilar.has(item.id) ? { count: Math.max(0, item.memberCount - 1) } : null,
  };
}
