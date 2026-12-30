// The dots on the tabs. A live read: it only reads this computer's own rows.
import type { PodServices } from '../plugin-api';
import type { AreaDeps } from './area';
import { client } from './client';
import { keptNotes, pendingOffers } from './inbox';
import { readPref } from './prefs';

/** Whether the Feed holds a story that was stored after `since`. */
async function newOnFeed(since: number, leftOut: ReadonlySet<string>): Promise<boolean> {
  const { loadSuggestions } = client<{ loadSuggestions(): Promise<object[]> }>('database/services/article-suggestion-reads');
  const { buildFeedList } = client<{
    buildFeedList(rows: object[], excluded: Set<string>, now: number, reader: null, o: { includeReasonPending: boolean }): { memberIds: string[]; suggestion: { createdAt: string } }[];
  }>('stores/feed-list-selector');
  return buildFeedList(await loadSuggestions(), new Set(), Date.now(), null, { includeReasonPending: true }).some(
    (item) => Date.parse(item.suggestion.createdAt) > since && !item.memberIds.some((id) => leftOut.has(id)),
  );
}

export function createNav(deps: AreaDeps): { nav: PodServices['nav']; clear?(): void; stop?(): void } {
  const nav: PodServices['nav'] = {
    async dots(feedSince) {
      const database = client<{ default: { get(t: string): { query(): { fetch(): Promise<{ status: string; unseenCount: number | null }[]> } } } }>('database/index').default;
      const [feed, stories, opened, rows, offers] = await Promise.all([
        feedSince === null ? false : newOnFeed(feedSince, deps.leftOut()),
        database.get('tracked_stories').query().fetch(),
        readPref('stories_page_opened'),
        keptNotes(),
        pendingOffers(),
      ]);
      const active = stories.filter((s) => s.status === 'active');
      return {
        feed,
        // Something new on a followed story, or a followed story the person never went to see.
        stories: active.some((s) => (s.unseenCount ?? 0) > 0) || (active.length > 0 && opened !== '1'),
        library: offers.length > 0 || rows.some((n) => n.status === 'unread'),
      };
    },
  };
  return { nav };
}
