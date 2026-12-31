// How Mera works: the app's tutorial chapters, in menu order, without the Mera Protocol one (its
// screen is the phone's). A card marked `web` says something the phone app does not.
import type { Guide, Slide } from './types';

export const GUIDES: Guide[] = [
  {
    id: 'welcome',
    level: 'basic',
    icon: 'auto-awesome',
    slides: [
      { id: 'what', visual: { kind: 'icon', name: 'newspaper' } },
      {
        id: 'not-a-timeline',
        visual: { kind: 'cards', count: 3 },
        interaction: { kind: 'choose', options: [{ id: 'popular' }, { id: 'yours', correct: true }, { id: 'newest' }] },
        optional: true,
      },
      { id: 'you-first', visual: { kind: 'steps', count: 3 } },
      { id: 'matching', visual: { kind: 'orbit', name: 'person-outline' } },
      {
        id: 'stays-here',
        web: true,
        visual: { kind: 'icon', name: 'computer' },
        interaction: { kind: 'tap-to-reveal', targets: [{ id: 'about-you', icon: 'lock' }, { id: 'what-leaves', icon: 'arrow-upward' }] },
        optional: true,
      },
      { id: 'begin', visual: { kind: 'icon', name: 'chevron-right' } },
    ],
  },
  {
    id: 'facts',
    level: 'basic',
    icon: 'fact-check',
    slides: [
      { id: 'a-fact-is', visual: { kind: 'icon', name: 'article' } },
      { id: 'where-from', visual: { kind: 'steps', count: 3 } },
      { id: 'to-topics', visual: { kind: 'orbit', name: 'fact-check' } },
      {
        id: 'sort-them',
        visual: { kind: 'cards', count: 4 },
        interaction: {
          kind: 'sort',
          buckets: [{ id: 'fact', icon: 'article' }, { id: 'not-fact', icon: 'block' }],
          cards: [
            { id: 'nurse', bucketId: 'fact' },
            { id: 'utrecht', bucketId: 'fact' },
            { id: 'headline', bucketId: 'not-fact' },
            { id: 'mood', bucketId: 'not-fact' },
          ],
        },
      },
      { id: 'importance', visual: { kind: 'icon', name: 'filter-list' } },
      {
        id: 'your-profile',
        visual: { kind: 'icon', name: 'person-outline' },
        interaction: {
          kind: 'tap-to-reveal',
          targets: [
            { id: 'facts', icon: 'article' },
            { id: 'places', icon: 'place' },
            { id: 'sources', icon: 'newspaper' },
            { id: 'show-less', icon: 'remove-circle-outline' },
          ],
        },
      },
      {
        // Reveals, not a sort: a sort marks one answer wrong, and the profile takes anything.
        id: 'profile-or-story',
        visual: { kind: 'icon', name: 'swap-horiz' },
        interaction: { kind: 'tap-to-reveal', targets: [{ id: 'follow', icon: 'track-changes' }, { id: 'profile', icon: 'person-outline' }] },
      },
    ],
  },
  {
    id: 'feed',
    level: 'basic',
    icon: 'view-agenda',
    slides: [
      { id: 'two-lists', visual: { kind: 'cards', count: 3 } },
      { id: 'nothing-removed', visual: { kind: 'steps', count: 3 }, interaction: { kind: 'before-after' } },
      {
        id: 'what-counts-as-read',
        visual: { kind: 'icon', name: 'schedule' },
        interaction: {
          kind: 'tap-to-reveal',
          targets: [
            { id: 'open', icon: 'open-in-new' },
            { id: 'dwell', icon: 'hourglass-empty' },
            { id: 'act', icon: 'chat-bubble-outline' },
          ],
          requiredReveals: 2,
        },
      },
      { id: 'order-holds-still', visual: { kind: 'icon', name: 'pause-circle-outline' } },
      { id: 'why-this-one', visual: { kind: 'cards', count: 2 } },
      { id: 'quiet-by-design', visual: { kind: 'logo' } },
      { id: 'caught-up', visual: { kind: 'icon', name: 'check-circle' } },
    ],
  },
  {
    // The app's cards here speak of thumbs, which a story no longer has.
    id: 'teaching',
    level: 'basic',
    icon: 'thumbs-up-down',
    slides: [
      { id: 'one-question', web: true, visual: { kind: 'icon', name: 'feedback' } },
      { id: 'answer-it', web: true, visual: { kind: 'steps', count: 3 } },
      {
        id: 'be-precise',
        web: true,
        visual: { kind: 'cards', count: 2 },
        interaction: { kind: 'choose', options: [{ id: 'vague' }, { id: 'precise', correct: true }], mustBeCorrect: true },
      },
      { id: 'undo', web: true, visual: { kind: 'icon', name: 'history' } },
      { id: 'it-adds-up', visual: { kind: 'orbit', name: 'feedback' } },
    ],
  },
  {
    id: 'privacy',
    level: 'basic',
    icon: 'lock',
    slides: [
      { id: 'kept-here', web: true, visual: { kind: 'icon', name: 'computer' } },
      { id: 'what-goes-out', web: true, visual: { kind: 'steps', count: 4 } },
      { id: 'who-reads', web: true, visual: { kind: 'icon', name: 'auto-awesome' }, interaction: { kind: 'before-after' } },
      { id: 'all-at-home', web: true, visual: { kind: 'icon', name: 'lock' } },
      { id: 'mera-labs', web: true, visual: { kind: 'cards', count: 3 } },
    ],
  },
  {
    id: 'following',
    level: 'basic',
    icon: 'track-changes',
    slides: [
      { id: 'what-it-is', visual: { kind: 'icon', name: 'track-changes' } },
      { id: 'two-ways-in', visual: { kind: 'steps', count: 2 } },
      {
        id: 'pick-the-scope',
        visual: { kind: 'cards', count: 3 },
        interaction: { kind: 'choose', options: [{ id: 'narrow' }, { id: 'medium' }, { id: 'wide' }] },
      },
      { id: 'the-timeline', visual: { kind: 'orbit', name: 'history' } },
      { id: 'stop-following', visual: { kind: 'icon', name: 'notifications-none' } },
      { id: 'find', web: true, visual: { kind: 'icon', name: 'search' } },
    ],
  },
  {
    id: 'explore',
    level: 'basic',
    icon: 'explore',
    slides: [
      { id: 'unscored-on-purpose', visual: { kind: 'icon', name: 'public' } },
      { id: 'the-chips', visual: { kind: 'steps', count: 2 } },
      {
        id: 'the-plus-chip',
        visual: { kind: 'icon', name: 'add-publication' },
        interaction: { kind: 'choose', options: [{ id: 'places' }, { id: 'sources', correct: true }, { id: 'settings' }], mustBeCorrect: true },
      },
      { id: 'hide-a-chip', visual: { kind: 'cards', count: 3 } },
    ],
  },
  {
    id: 'library',
    level: 'basic',
    icon: 'local-library',
    slides: [
      { id: 'saved', visual: { kind: 'icon', name: 'bookmark' } },
      { id: 'history', visual: { kind: 'icon', name: 'history' } },
      { id: 'stats', visual: { kind: 'icon', name: 'insights' } },
    ],
  },
  {
    id: 'sources',
    level: 'advanced',
    icon: 'newspaper',
    slides: [
      { id: 'where-it-lives', visual: { kind: 'steps', count: 2 } },
      {
        id: 'the-two-badges',
        visual: { kind: 'icon', name: 'card-membership' },
        interaction: {
          kind: 'tap-to-reveal',
          targets: [
            { id: 'government', icon: 'public' },
            { id: 'regulator', icon: 'security' },
            { id: 'everything-else', icon: 'newspaper' },
          ],
        },
      },
      { id: 'arrows-on-a-publisher', visual: { kind: 'cards', count: 3 } },
      {
        id: 'mute-is-not-a-downrank',
        visual: { kind: 'steps', count: 3 },
        interaction: {
          kind: 'sort',
          buckets: [{ id: 'softer', icon: 'star' }, { id: 'gone', icon: 'block' }],
          cards: [{ id: 'down-arrow', bucketId: 'softer' }, { id: 'mute', bucketId: 'gone' }],
        },
      },
    ],
  },
  {
    id: 'filters',
    level: 'advanced',
    icon: 'filter-alt',
    slides: [
      { id: 'three-shelves', visual: { kind: 'steps', count: 3 } },
      { id: 'exact-match', visual: { kind: 'icon', name: 'place' } },
      {
        id: 'made-from-a-story',
        visual: { kind: 'cards', count: 2 },
        interaction: { kind: 'choose', options: [{ id: 'type-it' }, { id: 'from-an-article', correct: true }], mustBeCorrect: true },
      },
      { id: 'typed-is-words-only', visual: { kind: 'icon', name: 'text-fields' } },
      { id: 'soft-fades-hard-stays', visual: { kind: 'icon', name: 'hourglass-empty' }, interaction: { kind: 'before-after' } },
    ],
  },
  {
    id: 'chat',
    level: 'advanced',
    icon: 'forum',
    slides: [
      { id: 'where-mera-is', visual: { kind: 'logo' } },
      { id: 'ask-what-it-knows', visual: { kind: 'icon', name: 'help-outline' } },
      {
        id: 'say-it-plainly',
        visual: { kind: 'steps', count: 3 },
        interaction: {
          kind: 'tap-to-reveal',
          targets: [
            { id: 'less-of', icon: 'do-not-disturb-on' },
            { id: 'more-of', icon: 'add' },
            { id: 'moved', icon: 'place' },
          ],
          requiredReveals: 2,
        },
      },
      {
        id: 'nothing-until-you-tap',
        visual: { kind: 'cards', count: 2 },
        interaction: { kind: 'choose', options: [{ id: 'applies-immediately' }, { id: 'waits-for-your-tap', correct: true }], mustBeCorrect: true },
      },
      { id: 'written-down', visual: { kind: 'icon', name: 'article' } },
      { id: 'take-it-back', visual: { kind: 'icon', name: 'history' }, interaction: { kind: 'before-after' } },
    ],
  },
];

// The article menu's Tutorial asks for "article": the guide about what to do with a story.
const ALIASES: Record<string, string> = { article: 'teaching' };

export const getGuide = (id: string | null): Guide | undefined => GUIDES.find((g) => g.id === (ALIASES[id ?? ''] ?? id));

/** Where a card's words stand. */
export const wordsOf = (guide: Guide, slide: Slide): string => `${slide.web ? 'web.guides' : 'tutorials.chapters'}.${guide.id}.${slide.web ? '' : 'slides.'}${slide.id}`;

/** Every word key a guide shows. */
export function keysOf(guide: Guide): string[] {
  const keys = [`tutorials.chapters.${guide.id}.title`, `tutorials.chapters.${guide.id}.subtitle`];
  for (const slide of guide.slides) {
    const at = wordsOf(guide, slide);
    keys.push(`${at}.headline`, `${at}.body`);
    if (slide.visual.kind === 'steps') for (let i = 0; i < slide.visual.count; i++) keys.push(`${at}.steps.${i}`);
    const x = slide.interaction;
    if (x?.kind === 'tap-to-reveal') for (const { id } of x.targets) keys.push(`${at}.reveal.${id}.label`, `${at}.reveal.${id}.text`);
    if (x?.kind === 'choose') for (const { id } of x.options) keys.push(`${at}.choose.${id}.label`, `${at}.choose.${id}.feedback`);
    if (x?.kind === 'sort') keys.push(...x.cards.map((c) => `${at}.sort.cards.${c.id}`), ...x.buckets.map((b) => `${at}.sort.buckets.${b.id}`));
    if (x?.kind === 'before-after') keys.push(`${at}.beforeAfter.before`, `${at}.beforeAfter.after`);
  }
  return keys;
}
