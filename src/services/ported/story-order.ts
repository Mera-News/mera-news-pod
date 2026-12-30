// The Mera News app's "By priority" and "Newest first" order, for a fact's page and the Feed.
import { client } from '../client';

export type StorySort = 'priority' | 'newest';

export interface OrderedStory {
  readonly id: string;
  readonly relevance: number;
  readonly pubDateMs: number;
  /** Mera has not read it: it has no band yet. */
  readonly unread: boolean;
}

/** By priority: the band the card shows, then newest, then id; unread after every scored one. */
export function compareStories(sort: StorySort): (a: OrderedStory, b: OrderedStory) => number {
  const { relevanceBandRank } = client<{ relevanceBandRank(relevance: number): number }>('feed-ordering/priority-order');
  const rank = (s: OrderedStory) => (sort === 'newest' ? 0 : s.unread ? 5 : relevanceBandRank(s.relevance));
  return (a, b) => rank(a) - rank(b) || b.pubDateMs - a.pubDateMs || a.id.localeCompare(b.id);
}
