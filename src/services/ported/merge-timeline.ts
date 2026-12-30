// A followed story's timeline, from the Mera News app's components/custom/tracked-stories/merge-timeline.ts:
// one card per article, newest first, then one entry per story. The client's fold keys and copy order
// are passed in.
export interface Card {
  articleId: string;
  pubDateMs: number;
  storyKey?: string;
}

/** One card per article, the newest snapshot winning, newest first. */
export function buildTimeline<T extends Card>(snapshots: readonly T[]): T[] {
  return [...new Map(snapshots.filter((s) => s.articleId).map((s) => [s.articleId, s])).values()].sort((a, b) => b.pubDateMs - a.pubDateMs);
}

/**
 * Cards sharing a fold key are one story, except that a title key never joins two groups the server
 * gave different story keys. `compare` picks the copy shown; entries come newest head first.
 */
export function foldTimeline<T extends Card>(cards: readonly T[], keysOf: (card: T) => string[], compare: (a: T, b: T) => number): { head: T; copies: T[] }[] {
  const parent = cards.map((_, i) => i);
  const skOf = new Map<number, string>();
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => {
    const [ra, rb] = [find(a), find(b)];
    const [ka, kb] = [skOf.get(ra), skOf.get(rb)];
    if (ra === rb || (ka && kb && ka !== kb)) return;
    parent[rb] = ra;
    if (kb && !ka) skOf.set(ra, kb);
  };
  cards.forEach((c, i) => c.storyKey && skOf.set(i, c.storyKey));
  const holder = new Map<string, number>();
  cards.forEach((c, i) => {
    for (const key of keysOf(c)) {
      const h = holder.get(key);
      if (h === undefined) holder.set(key, i);
      else union(h, i);
    }
  });
  const groups = new Map<number, T[]>();
  cards.forEach((c, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), c]));
  return [...groups.values()]
    .map((members) => {
      const [head, ...copies] = [...members].sort(compare);
      return { head, copies };
    })
    .sort((a, b) => b.head.pubDateMs - a.head.pubDateMs || (a.head.articleId < b.head.articleId ? -1 : 1));
}
