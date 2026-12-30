// Chat with Mera: the pod's chat view passed through as is. Every action answers the view after it, so
// the page needs one shape; GET /api/chat/stream/ sends each new view as one JSON line. Message text is
// never logged and never checked beyond its length.
import type http from 'node:http';
import type { ChatAction, ChatPage, ChatView, FeedbackHandoff, PodServices } from 'mera-news-pod/plugin-api';
import { dayOf } from './facts';
import { NewsError } from './news';

export const HEARTBEAT_MS = 15_000;
const PAGES: readonly ChatPage[] = ['feed', 'interest', 'stories', 'world', 'checks', 'library', 'profile', 'facts', 'sources', 'settings'];
const ID = /^[\w.:-]{1,100}$/;
const ACTS = ['choice', 'follow', 'dismissFollow', 'saveFacts', 'skipFacts', 'delete', 'proposal', 'factsToStory', 'followToFact', 'moreStories', 'allChoices', 'asWritten'] as const;
/** A follow card grows to this many with "More options", as the client caps it. */
const MAX_STORIES = 8;

const bad = (message: string) => new NewsError('bad_input', message, 'Close the chat and try again.');
const text = (v: unknown, min: number, max: number) => typeof v === 'string' && v.length >= min && v.length <= max && (min === 0 || v.trim() !== '');
const index = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** The pod's errors are written for an assistant; these are the ones the chat can meet, in the page's words. */
const POD_COPY: Record<string, [string, string]> = {
  no_ai_service: ['Mera needs an AI service to chat.', 'Add an AI service in Settings.'],
  not_found: ['Mera News cannot find this article.', 'Open the chat from another article.'],
  unknown_card: ['This is no longer in the chat.', 'Start a new chat and try again.'],
  card_expired: ['This was already answered.', 'Look at the chat as it is now.'],
  card_blocked: ["This can't be done right now.", 'Look at the chat as it is now, then try again.'],
  bad_day: ['Pick a later day.', 'Choose today or a day after it.'],
  more_failed: ["Couldn't load more options.", 'Try again.'],
};
async function inSiteWords<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    const copy = typeof code === 'string' && Object.hasOwn(POD_COPY, code) ? POD_COPY[code] : undefined;
    if (copy) throw new NewsError(code as string, copy[0], copy[1]);
    throw e;
  }
}

/** One of the three ways to open the chat, built from the named fields only. */
/** Up to 20 answers in the sheet's own words; nothing else goes to the AI service. */
function isHandoff(v: unknown): v is FeedbackHandoff {
  const h = v as Partial<FeedbackHandoff> | null;
  return (
    !!h && typeof h === 'object' && Object.keys(h).every((k) => ['answers', 'screen', 'fact'].includes(k)) &&
    text(h.screen, 1, 300) && (h.fact === undefined || text(h.fact, 1, 1000)) &&
    Array.isArray(h.answers) && h.answers.length <= 20 &&
    h.answers.every((a) => !!a && Object.keys(a).every((k) => ['cause', 'question', 'answer'].includes(k)) &&
      ['config', 'system', 'source'].includes(a.cause) && text(a.question, 1, 300) && (a.answer === undefined || text(a.answer, 1, 300)))
  );
}

function openArgs(b: Record<string, unknown>): Parameters<PodServices['chat']['open']>[0] {
  if (b.page !== undefined) {
    if (!PAGES.includes(b.page as ChatPage)) throw bad('This page has no chat.');
    if (b.subject !== undefined && !text(b.subject, 1, 200)) throw bad('The subject is 1 to 200 characters.');
    if (b.note !== undefined && !text(b.note, 1, 2000)) throw bad('A message is 1 to 2000 characters.');
    return { page: b.page as ChatPage, ...(b.subject === undefined ? {} : { subject: b.subject as string }), ...(b.note === undefined ? {} : { note: b.note as string }) };
  }
  if (b.article !== undefined) {
    if (typeof b.article !== 'string' || !ID.test(b.article)) throw bad('This article could not be found.');
    if (b.follow !== undefined && b.follow !== true) throw bad('Say whether to follow this story.');
    if (b.feedback !== undefined && !isHandoff(b.feedback)) throw bad('This feedback could not be read.');
    return { article: b.article, ...(b.follow ? { follow: true as const } : {}), ...(b.feedback ? { feedback: b.feedback as FeedbackHandoff } : {}) };
  }
  if (b.followStory === true) {
    if (b.draft !== undefined && !text(b.draft, 0, 500)) throw bad('The story to follow is at most 500 characters.');
    return { followStory: true, ...(b.draft === undefined ? {} : { draft: b.draft as string }) };
  }
  throw bad('Say what the chat is about.');
}

/** A card action, strictly: the type's own fields and nothing else. */
function actArgs(b: Record<string, unknown>): ChatAction {
  const { card, type, ...rest } = b;
  if (!text(card, 1, 200)) throw bad('This card could not be found.');
  if (!ACTS.includes(type as (typeof ACTS)[number])) throw bad('This is not something a card does.');
  const only = (...keys: string[]) => {
    if (Object.keys(rest).some((k) => !keys.includes(k))) throw bad('This card was sent something it does not take.');
  };
  const c = card as string;
  switch (type as (typeof ACTS)[number]) {
    case 'choice':
      only('option');
      if (!text(rest.option, 1, 2000)) throw bad('Pick one of the answers.');
      return { card: c, type: 'choice', option: rest.option as string };
    case 'follow': {
      only('labels');
      const labels = rest.labels;
      if (!Array.isArray(labels) || labels.length < 1 || labels.length > MAX_STORIES || !labels.every((l) => text(l, 1, 100))) throw bad(`Pick 1 to ${MAX_STORIES} stories to follow.`);
      return { card: c, type: 'follow', labels: labels as string[] };
    }
    case 'saveFacts':
      only('option', 'keepBoth', 'startsAt', 'endsAt');
      if (!index(rest.option)) throw bad('Pick one of the facts.');
      if (rest.keepBoth !== undefined && typeof rest.keepBoth !== 'boolean') throw bad('Say whether to keep both facts.');
      return {
        card: c,
        type: 'saveFacts',
        option: rest.option as number,
        ...(rest.keepBoth === undefined ? {} : { keepBoth: rest.keepBoth as boolean }),
        ...(rest.startsAt === undefined ? {} : { startsAt: dayOf(rest.startsAt) }),
        ...(rest.endsAt === undefined ? {} : { endsAt: dayOf(rest.endsAt) }),
      };
    case 'delete':
      only('choice');
      if (rest.choice !== 'remove' && rest.choice !== 'keep') throw bad('Say whether to remove or keep.');
      return { card: c, type: 'delete', choice: rest.choice };
    case 'proposal':
      only('choice', 'option');
      if (rest.choice !== 'apply' && rest.choice !== 'cancel') throw bad('Say whether to apply or cancel.');
      if (rest.option !== undefined && !index(rest.option)) throw bad('Pick one of the changes.');
      return { card: c, type: 'proposal', choice: rest.choice, ...(rest.option === undefined ? {} : { option: rest.option as number }) };
    case 'factsToStory':
      only('option');
      if (rest.option !== undefined && !index(rest.option)) throw bad('Pick one of the facts.');
      return { card: c, type: 'factsToStory', ...(rest.option === undefined ? {} : { option: rest.option as number }) };
    default:
      only();
      return { card: c, type: type as 'dismissFollow' | 'skipFacts' | 'followToFact' | 'moreStories' | 'allChoices' | 'asWritten' };
  }
}

export function createChat(services: PodServices) {
  const chat = () => services.chat;
  const view = () => chat().view();

  const reads: Record<string, () => Promise<unknown>> = {
    '/api/chat/': view,
  };

  const writes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    '/api/chat/open/': (b) => inSiteWords(() => chat().open(openArgs(b))),
    async '/api/chat/send/'(b) {
      if (!text(b.text, 1, 2000)) throw bad('A message is 1 to 2000 characters.');
      // A message refused while a turn runs is `accepted: false`, with the view it met.
      const { accepted } = await inSiteWords(() => chat().send(b.text as string));
      return { accepted, view: await view() };
    },
    async '/api/chat/stop/'() {
      chat().stop();
      return view();
    },
    async '/api/chat/retry/'() {
      chat().retry();
      return view();
    },
    '/api/chat/new/': () => inSiteWords(() => chat().newChat()),
    '/api/chat/older/': (b) => {
      if (b.before !== undefined && !text(b.before, 1, 100)) throw bad('These messages could not be found.');
      return chat().older(b.before as string | undefined);
    },
    '/api/chat/act/': (b) => inSiteWords(() => chat().act(actArgs(b))),
  };

  /** One view per line, a blank line every 15 s so a silent connection is noticed; ends with the request. */
  async function stream(req: http.IncomingMessage, res: http.ServerResponse) {
    // Watch before the first view is read, so a change made meanwhile is sent after it.
    let head = false;
    let missed = false;
    // shortcut: a slow reader gets only the latest view when it drains, never the ones between.
    let latest: ChatView | null = null;
    const line = (v: ChatView) => {
      if (latest || res.writableNeedDrain) {
        if (!latest) res.once('drain', () => {
          const v2 = latest;
          latest = null;
          if (v2 && !ended) line(v2);
        });
        latest = v;
        return;
      }
      res.write(`${JSON.stringify(v)}\n`);
    };
    const unwatch = chat().watch((v) => (head ? line(v) : (missed = true)));
    let first: ChatView;
    try {
      first = await view();
    } catch (e) {
      unwatch();
      throw e;
    }
    const beat = setInterval(() => res.write('\n'), HEARTBEAT_MS);
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      clearInterval(beat);
      unwatch();
    };
    req.on('close', end);
    if (req.destroyed) return end();
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    line(first);
    head = true;
    // A failed re-read leaves the stream as it is: the next change sends a view.
    if (missed) view().then((v) => ended || line(v), () => {});
  }

  return { reads, writes, streams: { '/api/chat/stream/': stream } };
}
