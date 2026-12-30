// The fact page's list and topic numbers, in stories: pure selectors over the fact's row of the Feed's
// own `buildFactRows` (the Mera News app's fact-page-model and sentence-case).
import { client } from '../client';
import { compareStories, type StorySort } from './story-order';

/** The first letter up (skipping leading quotes, spaces or digits), everything else as written. */
export function sentenceCase(text: string): string {
  const i = text.search(/\p{L}/u);
  return i < 0 ? text : text.slice(0, i) + text[i].toLocaleUpperCase() + text.slice(i + 1);
}

export interface PageStory {
  readonly _id: string;
  readonly relevance: number;
  readonly status: string;
  readonly publication_name: string | null;
  readonly matchedTopics?: { topicId: string | null; text: string }[];
}
/** A story: its newest article and the rest. */
export interface Story<T extends PageStory> {
  readonly data: T;
  readonly members: readonly T[];
  readonly pubDateMs: number;
  readonly addedMs: number;
}

/**
 * A row's stories as the page lists them: without publications muted since the row was built. A story
 * whose front is muted goes whole. The stories Mera suggests or has not read are in the chosen order,
 * discarded ones newest first.
 */
export function shownStories<T extends PageStory>(groups: readonly Story<T>[], reader: unknown, sort: StorySort): Story<T>[] {
  const { isMutedPublication } = client<{ isMutedPublication(name: string | null, reader: unknown): boolean }>('feed-ordering/publication-tags');
  const { isNotRead } = client<{ isNotRead(s: PageStory): boolean }>('feed-ordering/pending-visibility');
  const compare = compareStories(sort);
  const of = (g: Story<T>) => ({ id: g.data._id, relevance: g.data.relevance, pubDateMs: g.pubDateMs, unread: sort === 'priority' && isNotRead(g.data) });
  return groups.filter((g) => !isMutedPublication(g.data.publication_name, reader)).sort((a, b) => compare(of(a), of(b)));
}

/**
 * The stories of each topic: a story is listed once for every topic any of its articles matched. Keyed
 * by topic id, and by the lower-cased text for matches that carry no id.
 */
export function storiesPerTopic<T extends Story<PageStory>>(stories: readonly T[]): (topic: { id?: string; text: string }) => readonly T[] {
  const byKey = new Map<string, T[]>();
  for (const story of stories) {
    const keys = new Set<string>();
    for (const s of [story.data, ...story.members]) {
      for (const m of s.matchedTopics ?? []) {
        if (m.topicId) keys.add(`id:${m.topicId}`);
        keys.add(`text:${m.text.trim().toLowerCase()}`);
      }
    }
    for (const k of keys) {
      const listed = byKey.get(k);
      if (listed) listed.push(story);
      else byKey.set(k, [story]);
    }
  }
  return (topic) => byKey.get(`id:${topic.id}`) ?? byKey.get(`text:${topic.text.trim().toLowerCase()}`) ?? [];
}
