// The order of one open Feed. `ingest` is the pure core of the client's feed-order store, which is one
// per process and never loaded in a pod; `countWithheldArrivals` and `withLiveMutes` are ported from
// mera-app (useFeedScreen, use-session-geo-context).
import { client } from '../client';
import type { ReaderContext, SuggestionRow } from '../article-view';

/** One story of the client's `buildFeedList`. */
export interface FeedItem {
  id: string;
  memberIds: string[];
  memberCount: number;
  attachedCount?: number;
  score: number;
  suggestion: SuggestionRow;
}

export interface FeedOrder {
  order: string[];
  itemsById: Map<string, FeedItem>;
}

const selector = () =>
  client<{
    feedCompare(a: FeedItem, b: FeedItem): number;
    stableClusterIdOf(item: FeedItem): string | null;
    resolveExistingOrderId(item: FeedItem, identity: Map<string, string>): string | null;
  }>('stores/feed-list-selector');

/** Story identity (stable cluster id, member ids) to order id, over the rows no candidate claimed by id. */
function identities(o: FeedOrder, claimed: ReadonlySet<string>): Map<string, string> {
  const map = new Map<string, string>();
  for (const id of o.order) {
    const row = o.itemsById.get(id);
    if (!row || claimed.has(id)) continue;
    const cluster = selector().stableClusterIdOf(row);
    if (cluster) map.set(cluster, id);
    for (const member of row.memberIds) map.set(member, id);
  }
  return map;
}

/** Known rows are refreshed in place, a story under a new lead article keeps its row, and new ones go on top, best first. */
export function ingest(o: FeedOrder, items: FeedItem[], opened: ReadonlySet<string>): void {
  const claimed = new Set<string>();
  const pending: FeedItem[] = [];
  for (const it of items) {
    if (o.itemsById.has(it.id)) {
      o.itemsById.set(it.id, it);
      claimed.add(it.id);
    } else pending.push(it);
  }
  const identity = identities(o, claimed);
  const fresh: FeedItem[] = [];
  for (const it of pending) {
    const oldId = selector().resolveExistingOrderId(it, identity);
    if (oldId && !claimed.has(oldId)) {
      claimed.add(oldId);
      o.itemsById.set(oldId, { ...it, id: oldId });
      continue;
    }
    // Only the exact article the person opened is not added again, never its whole story.
    if (opened.has(it.suggestion.articleId) || fresh.some((f) => f.id === it.id)) continue;
    fresh.push(it);
  }
  fresh.sort(selector().feedCompare);
  for (const it of fresh) o.itemsById.set(it.id, it);
  o.order.unshift(...fresh.map((it) => it.id));
}

/** Rated stories in `withheld` that no row of the order stands for: they wait for the next session. */
export function countWithheldArrivals(scored: FeedItem[], withheld: ReadonlySet<string>, o: FeedOrder, opened: ReadonlySet<string>): number {
  const claimed = new Set(scored.filter((c) => o.itemsById.has(c.id)).map((c) => c.id));
  const identity = identities(o, claimed);
  let count = 0;
  for (const c of scored) {
    if (o.itemsById.has(c.id)) continue;
    const oldId = selector().resolveExistingOrderId(c, identity);
    if (oldId && !claimed.has(oldId)) claimed.add(oldId);
    else if (!opened.has(c.suggestion.articleId) && withheld.has(c.id)) count++;
  }
  return count;
}

/** The session keeps its ranking context, but a publication hidden or shown again applies at once. */
export function withLiveMutes(held: ReaderContext | null, live: ReaderContext | null): ReaderContext | null {
  if (!held || !live) return held;
  const liveMap = live.publicationMultipliers;
  const merged = new Map(held.publicationMultipliers);
  let changed = false;
  for (const [name, m] of liveMap ?? []) {
    if (m === 0 && merged.get(name) !== 0) {
      merged.set(name, 0);
      changed = true;
    }
  }
  for (const [name, m] of held.publicationMultipliers ?? []) {
    if (m !== 0 || liveMap?.get(name) === 0) continue;
    const now = liveMap?.get(name);
    if (now === undefined) merged.delete(name);
    else merged.set(name, now);
    changed = true;
  }
  return changed ? { ...held, publicationMultipliers: merged } : held;
}
