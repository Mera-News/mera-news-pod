// The pod the demo server answers as: the sample replies (replies.ts) over one world that keeps what the
// reader changes for as long as it runs. Nothing is read from or written to this computer.
import type { ChatAction, ChatCardView, ChatMessageView, PublicationChoice, Side } from 'mera-news-pod/plugin-api';
import type { Reads, Writes } from '../../src/reply-types';
import { COUNTRIES, PUBLISHERS, type Publisher } from './catalog';
import { publicationList, type NewsScene } from './news';
import {
  articleReply, countryTab, exploreList, exploreTabs, factFor, factPage, factTopics, feedbackView, feedPage, hasArticle, history, newWorld, publicationArticles, publicationPage,
  publicationRow, publicationTab, publisherOf, related, samples, savedPage, searchArticles, storyPage, topicArticles, townTab, view, visits, visitsOf,
  type Fact, type SampleOptions,
} from './replies';

export interface Answer {
  status: number;
  body: unknown;
  /** The pod changed: the change stream says so. */
  changed?: boolean;
}
type Body = Record<string, unknown>;
/** Each answer is typed by its route, as the samples are. */
type Gets = { [P in keyof Reads]?: (q: URLSearchParams) => Reads[P] };
type Posts = { [P in keyof Writes]?: (b: Writes[P][0]) => Writes[P][1] | void };
type Later = (fn: () => void, ms: number) => unknown;

const ok = { ok: true as const };
const STAGE_MS = 4000;
const ANSWER_MS = 1500;
const TOWNS: [string, string, string][] = [['NL', 'North Holland', 'Amsterdam'], ['NL', 'South Holland', 'Rotterdam'], ['PT', 'Lisbon', 'Lisbon'], ['PT', 'Porto', 'Porto'], ['GB', 'England', 'Manchester']];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

class Refused extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export function demoPod(options: SampleOptions = {}, later: Later = (fn, ms) => setTimeout(fn, ms).unref()) {
  const o = { ...options };
  const w = newWorld(o);
  const now = () => new Date().toISOString();
  const all = () => samples(o, w);
  const watchers = new Set<() => void>();
  const told = () => watchers.forEach((f) => f());
  let made = 0;
  const next = (prefix: string) => `${prefix}${++made}`;
  const undos = new Map<string, () => void>();
  const undoable = (restore: () => void) => {
    const undo = next('undo-');
    undos.set(undo, restore);
    return undo;
  };
  const reading: { reading?: 'on' | 'paused'; everyMinutes?: number } = {};
  const status = () => ({ ...all().get['/api/status/'], ...reading });

  // The news server moves through these states, the first at once.
  let stage = 0;
  const play = (scenes: NewsScene[]) => {
    const mine = ++stage;
    const step = (i: number) => {
      if (mine !== stage) return;
      o.news = scenes[i];
      if (i) told();
      if (i + 1 < scenes.length) later(() => step(i + 1), STAGE_MS);
    };
    step(0);
  };

  const article = (id: unknown): string => {
    if (typeof id !== 'string' || !hasArticle(id)) throw new Refused('unknown_article', 'This article is not available any more.');
    return id;
  };
  const factOf = (id: unknown): Fact => {
    const f = w.facts.find((x) => x.id === id);
    if (!f) throw new Refused('unknown_fact', 'This fact is no longer saved.');
    return f;
  };
  const followOf = (id: unknown) => {
    const f = w.follows.find((x) => x.id === id);
    if (!f) throw new Refused('unknown_story', 'You no longer follow this story.');
    return f;
  };

  const changed = (text: string, source: string, restore: () => void) => {
    const id = next('ch-');
    w.changes.unshift({ id, at: now(), source, text: { text }, undone: false, canUndo: true });
    undos.set(id, restore);
  };
  const newTopics = (f: Fact, texts: string[]) => texts.map((text) => ({ id: next(`${f.id}-t`), text }));
  function addFact(statement: string, source = 'manual', days: { startsAt?: string | null; endsAt?: string | null } = {}) {
    const same = w.facts.find((f) => f.statement.toLowerCase() === statement.toLowerCase());
    if (same) return same;
    const f: Fact = { id: next('u'), statement, home: false, topics: [], showLess: [], topicsAuto: true, level: 'low', startsAt: days.startsAt ?? null, endsAt: days.endsAt ?? null, places: [], anywhere: false };
    if (w.kind === 'ai') f.topics = newTopics(f, [statement, `${statement} events`, `${statement} near you`]);
    w.facts.push(f);
    changed(`Added the fact “${statement}”`, source, () => void w.facts.splice(w.facts.indexOf(f), 1));
    return f;
  }
  function removeFact(id: string) {
    const at = w.facts.findIndex((f) => f.id === id);
    if (at < 0) return false;
    const [f] = w.facts.splice(at, 1);
    changed(`Removed the fact “${f!.statement}”`, 'manual', () => void w.facts.splice(at, 0, f!));
    return true;
  }

  function follow(label: string, search: string, from?: string): { id: string; state: 'followed' | 'already' } {
    const same = w.follows.find((f) => f.title.toLowerCase() === label.toLowerCase());
    if (same) return { id: same.id, state: 'already' };
    const found = from ? [view(w, from), ...related(w, from).items] : searchArticles(w, search);
    const id = next('s-new');
    w.follows.unshift({ id, title: label, keepFor: '2d', newCount: 0, followedAt: now(), entries: found.slice(0, 3).map((a) => ({ id: a.id, copies: [], isNew: false })) });
    return { id, state: 'followed' };
  }

  // The chat: one turn at a time, answered a moment later.
  let turn = 0;
  const chat = () => w.chat;
  const rest = () => Object.assign(chat(), { busy: false, phase: null });
  function say(text: string): boolean {
    if (chat().busy) return false;
    const n = ++turn;
    // A skipped card is gone after the next message, and an older proposal takes no tap.
    for (const m of chat().messages) {
      m.cards = m.cards.filter((c) => !(c.kind === 'facts' && c.status === 'skipped'));
      for (const c of m.cards) if (c.kind === 'proposal' && c.status === 'pending') c.status = 'expired';
    }
    const id = next('m-new');
    const reply: ChatMessageView = { id: `${id}-a`, role: 'assistant', text: '', steps: [{ id: `${id}-s1`, kind: 'think', label: { text: 'Thinking about what you said' }, state: 'now' }], cards: [] };
    chat().messages.push({ id, role: 'user', text, cards: [] }, reply);
    Object.assign(chat(), { busy: true, phase: 'thinking', conversationId: chat().conversationId ?? 'c1' });
    later(() => {
      if (n !== turn || !chat().busy) return;
      const story = /^(please )?(follow|keep me updated|keep an eye on|in mera news, keep me updated)\b[\s:]*(on )?/i.exec(text);
      const words = capital((story ? text.slice(story[0].length) : text).replace(/[.!?]+$/, '').trim() || text);
      reply.steps = [{ ...reply.steps![0]!, state: 'done' }, { id: `${id}-s2`, kind: 'facts', label: { text: 'Looking at your profile' }, state: 'done' }];
      reply.text = story ? 'You could follow this.' : 'Shall I keep that in your profile?';
      reply.cards = [story ? { kind: 'follow', id: `${id}-c`, options: [{ label: words }], status: 'pending' } : { kind: 'facts', id: `${id}-c`, options: [words], replaces: null, status: 'pending', saved: [], stale: false }];
      rest();
      told();
    }, ANSWER_MS);
    return true;
  }
  function stop() {
    if (!chat().busy) return;
    turn++;
    const last = chat().messages.at(-1)!;
    last.stopped = true;
    last.steps = last.steps?.map((s) => ({ ...s, state: 'done' }));
    rest();
  }

  function act(a: ChatAction) {
    const message = chat().messages.find((m) => m.cards.some((c) => c.id === a.card));
    const at = message?.cards.findIndex((c) => c.id === a.card) ?? -1;
    const card = message?.cards[at];
    if (!message || !card) throw new Refused('unknown_card', 'This is no longer in the chat.');
    const expired = () => new Refused('card_expired', 'This was already answered.');
    const pending = <K extends ChatCardView['kind']>(kind: K) => {
      if (card.kind !== kind || ('status' in card && card.status !== 'pending') || (card.kind === 'choice' && card.answered)) throw expired();
      return card as Extract<ChatCardView, { kind: K }>;
    };
    const saved = (statements: string[]) => {
      for (const s of statements) addFact(s, 'chat');
      message.cards.splice(at + 1, 0, { kind: 'factChange', id: next(`${a.card}#`), action: 'saved', statements });
    };
    switch (a.type) {
      case 'choice': {
        pending('choice').answered = true;
        say(a.option);
        break;
      }
      case 'allChoices': {
        const c = pending('choice');
        c.answered = true;
        saved(c.options);
        break;
      }
      case 'asWritten': {
        pending('choice').answered = true;
        const mine = chat().messages.slice(0, chat().messages.indexOf(message)).findLast((m) => m.role === 'user');
        saved([mine?.text ?? 'What you said']);
        break;
      }
      case 'saveFacts': {
        const c = pending('facts');
        const statement = c.options[a.option] ?? c.options[0]!;
        if (c.replaces && !a.keepBoth) removeFact(c.replaces.id);
        const f = addFact(statement, 'chat', { startsAt: a.startsAt ?? c.days?.weekBefore, endsAt: a.endsAt ?? c.days?.endsAt });
        Object.assign(c, { status: 'saved', saved: [statement], factId: f.id });
        break;
      }
      case 'skipFacts': {
        const c = pending('facts');
        c.status = 'skipped';
        c.undo = undoable(() => (c.status = 'pending'));
        break;
      }
      case 'factsToStory': {
        const c = pending('facts');
        const label = c.options[a.option ?? 0]!;
        message.cards[at] = { kind: 'follow', id: c.id, options: [{ label }], status: 'pending' };
        break;
      }
      case 'delete': {
        const c = pending('delete');
        c.status = a.choice === 'remove' ? 'removed' : 'kept';
        if (a.choice === 'remove') for (const f of w.facts.filter((f) => c.statements.includes(f.statement))) removeFact(f.id);
        break;
      }
      case 'follow': {
        const c = pending('follow');
        c.status = 'followed';
        c.options = c.options.map((x) => (a.labels.includes(x.label) ? { ...x, outcome: follow(x.label, x.label).state === 'already' ? 'already' : 'following' } : x));
        break;
      }
      case 'dismissFollow':
        pending('follow').status = 'dismissed';
        break;
      case 'followToFact': {
        const c = pending('follow');
        c.status = 'addedToProfile';
        addFact(c.options[0]!.label, 'chat');
        break;
      }
      case 'moreStories': {
        const c = pending('follow');
        c.options = [...c.options, { label: `${c.options[0]!.label}: what happens next` }, { label: `${c.options[0]!.label} elsewhere` }].slice(0, 8);
        break;
      }
      case 'proposal': {
        const c = pending('proposal');
        c.status = a.choice === 'apply' ? 'applied' : 'cancelled';
        if (a.choice === 'apply') c.undo = undoable(() => (c.status = 'pending'));
        break;
      }
    }
  }
  // The answered cards the card chat starts with.
  for (const c of chat().messages.flatMap((m) => m.cards)) {
    if (c.kind === 'facts' && c.undo) undos.set(c.undo, () => (c.status = 'pending'));
    if (c.kind === 'proposal' && c.undo) undos.set(c.undo, () => (c.status = 'pending'));
  }

  const publisherFrom = (q: URLSearchParams) => ({ publisherId: q.get('id'), name: q.get('name') });

  /** The GETs that answer by their address. */
  const gets: Gets = {
    '/api/status/': status,
    '/api/article/': (q) => articleReply(w, article(q.get('id'))),
    '/api/article/visits/': (q) => visitsOf(w, article(q.get('id'))),
    '/api/article/related/': (q) => related(w, article(q.get('id')), (q.get('sort') as 'best') ?? 'best'),
    '/api/feedback/': (q) => ({ ...feedbackView(w, article(q.get('id'))), answers: answers.get(q.get('id')!) ?? [] }),
    '/api/fact/': (q) => factPage(w, factOf(q.get('id')), q.get('sort') === 'newest' ? 'newest' : 'priority'),
    '/api/fact/topic/': (q) => topicArticles(w, factOf(q.get('id')), q.get('topic')!),
    '/api/onboarding/topics/': (q) => ({ status: 'done', topics: factTopics(w, factOf(q.get('fact'))).map(({ id, text }) => ({ id, text })) }),
    '/api/publication/': (q) => publicationPage(w, publisherFrom(q)),
    '/api/publication/articles/': (q) => {
      const page = publicationArticles(w, q.get('id')!);
      return q.get('sort') === 'headlines' ? { ...page, items: [...page.items].reverse() } : page;
    },
    '/api/publication/history/': (q) => ({ visits: history(w, publisherFrom(q)) }),
    '/api/followed/story/': (q) => storyPage(w, followOf(q.get('id'))),
    '/api/library/': (q) => savedPage(w, q.get('list') === 'archive' ? 'archive' : 'later'),
    '/api/activity/opened/': (q) => ({ visits: visits(w).filter((v) => (!q.get('day') || v.at.startsWith(q.get('day')!)) && (!q.get('lang') || v.article.lang === q.get('lang'))) }),
  };

  const answers = new Map<string, ReturnType<typeof feedbackView>['answers']>();
  const readings = new Map<string, string[]>();

  /** The POSTs that only read: they carry private words. */
  const reads: Posts = {
    '/api/feed/': (b) => {
      if (b.reset === true) w.held = 0;
      return feedPage(w, 'feed-demo', b.sort ?? 'picked', b.session === null || b.reset === true);
    },
    '/api/explore/list/': (b) => exploreList(w, b.id, b.sort),
    '/api/explore/find-place/': (b) => {
      const has = (name: string) => name.toLowerCase().includes(String(b.text).toLowerCase());
      const at = (id: string) => {
        const i = w.places.findIndex((t) => t.id === id);
        return i < 0 ? null : i;
      };
      return {
        countries: COUNTRIES.filter((c) => has(c.name)).map(({ alpha2, name, flag }) => ({ alpha2, name, flag, open: at(countryTab(alpha2).id) })),
        towns: TOWNS.filter(([, , city]) => has(city)).map(([countryCode, region, city]) => ({
          place: { countryCode, region, city, normalized: city.toLowerCase() }, name: city, region, country: COUNTRIES.find((c) => c.alpha2 === countryCode)!.name, open: at(townTab(countryCode, city).id),
        })),
        towned: true,
      };
    },
    '/api/explore/find-publication/': (b) => ({
      publications: (Object.values(PUBLISHERS) as Publisher[])
        .filter((p): p is Publisher & { publisherId: string } => !!p.publisherId && p.name.toLowerCase().includes(b.text.toLowerCase()))
        .map((p) => {
          const i = w.publications.findIndex((t) => t.publisherId === p.publisherId);
          return { publisherId: p.publisherId, name: p.name, country: p.country, countryName: publicationRow(w, p).countryName, open: i < 0 ? null : i };
        }),
    }),
    '/api/search/': (b) => ({ items: searchArticles(w, b.text), cursor: null }),
    '/api/publications/find/': (b) => {
      const has = (name: string) => name.toLowerCase().includes(String(b.text).toLowerCase());
      return {
        countries: COUNTRIES.filter((c) => has(c.name)).map(({ alpha3, name, flag }) => ({ alpha3, name, flag })),
        publications: Object.values(PUBLISHERS).filter((p) => has(p.name)).map((p) => publicationRow(w, p)),
      };
    },
    '/api/publications/country/': (b) => ({ items: Object.values(PUBLISHERS).filter((p) => p.country === b.alpha3).map((p) => publicationRow(w, p)), cursor: null }),
    '/api/followed/options/': (b) => ({
      options: [{ label: b.text, search: b.text, own: true }, ...(w.kind === 'ai' ? [{ label: b.headline ? 'Everything about this story' : `${capital(b.text)}: what happens next`, search: b.text }] : [])],
    }),
    '/api/fact/read/': (b) => {
      const typed = capital(String(b.text).trim());
      const options = w.kind === 'ai' ? [typed, `Follows news about ${String(b.text).trim().toLowerCase()}`] : [typed];
      const cardId = next('card-');
      readings.set(cardId, options);
      return {
        cardId, options, topSkillId: null, replaces: null, ask: null, days: { startsAt: null, weekBefore: null, endsAt: null },
        roles: options.map((_, i) => ({ landing: false, skillId: null, asTyped: i === 0 })),
        plans: options.map(() => ({ questionnaireAttribute: null, skillId: null, isReplace: false, acceptBlocked: false, canKeepBoth: true, keepBothOffered: false })),
      };
    },
    '/api/library/export/': (b) => {
      const ids: string[] = b.ids === 'all' ? [...w.saved.keys()] : b.ids;
      return { name: 'mera-news.md', text: `# Saved articles\n\n${ids.filter(hasArticle).map((id) => `- ${view(w, id).titleEn ?? view(w, id).title}`).join('\n')}\n` };
    },
  };

  const tabsAfter = (side: Side, undo: () => void) => ({ ...exploreTabs(w), undo: undoable(undo), side });
  const choose = (name: string, choice: PublicationChoice) => {
    if (choice === 'none') delete w.choices[name];
    else w.choices[name] = choice;
  };

  /** The writes: each returns its reply, or nothing to answer with the sample. */
  const writes: Posts = {
    '/api/undo/': (b) => {
      const restore = undos.get(b.undo);
      if (!restore) throw new Refused('expired', 'Undo is no longer available');
      undos.delete(b.undo);
      restore();
      return ok;
    },
    '/api/feed/seen/': () => ok,
    '/api/feed/refresh/': () => {
      w.held = 0;
    },
    '/api/article/opened/': (b) => {
      w.opened.add(article(b.id));
      return ok;
    },
    '/api/feedback/answer/': (b) => {
      const find = (rows: ReturnType<typeof feedbackView>['root']['rows']): (typeof rows)[number] | undefined =>
        rows.map((r) => (r.opens ? find(r.opens.rows) : r.leaf === b.leaf && (!b.value || r.id === b.value) ? r : undefined)).find(Boolean);
      const row = find(feedbackView(w, article(b.id)).root.rows);
      const answer = { leaf: b.leaf, said: row?.label ?? { text: 'Noted' }, cause: 'config' as const };
      answers.set(b.id, [...(answers.get(b.id) ?? []), answer]);
      return { said: answer.said, cause: answer.cause };
    },
    '/api/feedback/close/': (b) => {
      const given = answers.get(b.id);
      if (!given) return null;
      answers.delete(b.id);
      w.feedback.add(article(b.id));
      return { changed: given.length, mistakes: 0, undo: undoable(() => void w.feedback.delete(b.id)) };
    },

    '/api/facts/': (b) => {
      const before = w.facts.length;
      addFact(String(b.statement));
      return { result: w.facts.length > before ? 'added' : 'already' };
    },
    '/api/facts/remove/': (b) => ({ removed: removeFact(b.id) }),
    '/api/fact/add/': (b) => {
      const statement = readings.get(b.card)?.[b.option];
      if (!statement) throw new Refused('unknown_card', 'This is no longer there.');
      const replaced = w.facts.length;
      const f = addFact(statement, 'manual', { startsAt: b.startsAt, endsAt: b.endsAt });
      return { outcome: w.facts.length > replaced ? 'added' : 'kept-both', factId: f.id, statement };
    },
    '/api/fact/edit/': (b) => {
      const f = factOf(b.id);
      const c = b.change;
      if ('topicsAuto' in c) f.topicsAuto = c.topicsAuto;
      if ('addTopic' in c) f.topics.push(...newTopics(f, [c.addTopic]));
      if ('showLess' in c) f.showLess.push({ id: next('l-'), text: c.showLess });
      if ('undoShowLess' in c) f.showLess = f.showLess.filter((l) => l.id !== c.undoShowLess);
      if ('level' in c) f.level = c.level;
      if ('startsAt' in c) f.startsAt = c.startsAt;
      if ('endsAt' in c) f.endsAt = c.endsAt;
      if (f.startsAt && f.endsAt && f.endsAt < f.startsAt) f.startsAt = f.endsAt;
      if ('addPlace' in c) Object.assign(f, { places: [...f.places, { id: c.addPlace, label: COUNTRIES.find((x) => x.alpha3 === c.addPlace)?.name ?? c.addPlace }], anywhere: false });
      if ('removePlace' in c) f.places = f.places.filter((p) => p.id !== c.removePlace);
      if ('anywhere' in c) Object.assign(f, { places: [], anywhere: true });
      return factPage(w, f);
    },
    '/api/topics/': (b) => {
      const f = factOf(b.factId);
      f.topics = f.topics.filter((t) => !b.remove.includes(t.id));
    },
    '/api/onboarding/topics/remove/': (b) => {
      const f = w.facts.find((x) => x.topics.some((t) => t.id === b.topicId));
      if (!f) return;
      const at = f.topics.findIndex((t) => t.id === b.topicId);
      const [topic] = f.topics.splice(at, 1);
      undos.set(`topic:${b.topicId}`, () => void f.topics.splice(at, 0, topic!));
    },
    '/api/onboarding/topics/undo/': (b) => {
      const restore = undos.get(`topic:${b.topicId}`);
      restore?.();
      undos.delete(`topic:${b.topicId}`);
      return { undone: !!restore };
    },
    '/api/onboarding/topics/more/': (b) => {
      const f = factOf(b.factId);
      f.topics.push(...newTopics(f, [`${f.statement}: rules and prices`, `${f.statement} abroad`]));
    },
    '/api/changes/undo/': (b) => {
      const change = w.changes.find((c) => c.id === b.id);
      if (!change?.canUndo) throw new Refused('revert_failed', "This change can't be reverted right now.");
      undos.get(b.id)?.();
      Object.assign(change, { undone: true, canUndo: false });
      return ok;
    },

    '/api/explore/add/': (b) => {
      const add = b as typeof b & { star?: true };
      const side: Side = add.kind === 'publication' ? 'publications' : 'places';
      const known = add.kind === 'publication' ? publisherOf(add) : undefined;
      if (add.kind === 'publication' && !known) throw new Refused('unknown_publication', 'This publication could not be found.');
      const tab = add.kind === 'country' ? countryTab(add.alpha2) : add.kind === 'place' ? townTab(add.place.countryCode, add.place.city || add.place.region!) : publicationTab(w, known!);
      const list = w[side];
      if (!list.some((t) => t.id === tab.id)) list.push(tab);
      if (known && add.star) choose(known.name, 'preferred');
      return { ...exploreTabs(w), side, open: list.findIndex((t) => t.id === tab.id) };
    },
    '/api/explore/remove/': (b) => {
      const list = w[b.side as Side];
      const at = list.findIndex((t) => t.id === b.id && t.removable);
      if (at < 0) throw new Refused('not_found', 'That tab is not there any more.');
      const [tab] = list.splice(at, 1);
      return tabsAfter(b.side, () => void list.splice(at, 0, tab!));
    },
    '/api/explore/order/': (b) => {
      const at = (id: string) => (b.ids as string[]).indexOf(id);
      w[b.side as Side].sort((x, y) => at(x.id) - at(y.id));
      return exploreTabs(w);
    },
    '/api/publications/set/': (b) => {
      const { name } = publicationRow(w, b);
      const before = w.choices[name] ?? 'none';
      choose(name, b.choice);
      return { choice: b.choice, undo: undoable(() => choose(name, before)) };
    },
    '/api/publications/keep/': (b) => {
      undos.delete(b.undo);
      return ok;
    },
    '/api/publications/not-yet/': () => ok,
    '/api/publications/drop-country/': (b) => {
      const before = { ...w.choices };
      for (const name of Object.keys(w.choices)) if (publisherOf({ name })?.country === b.alpha3) delete w.choices[name];
      return { undo: undoable(() => (w.choices = before)) };
    },

    '/api/followed/follow/': (b) => ({ ...follow(b.label ?? b.text, b.text, b.fromArticleId), hint: 'Following this story.' }),
    '/api/followed/unfollow/': (b) => void w.follows.splice(w.follows.indexOf(followOf(b.id)), 1),
    '/api/followed/remove/': (b) => {
      const f = followOf(b.id);
      f.entries = f.entries.filter((e) => e.id !== b.articleId && !e.copies.includes(b.articleId));
    },
    '/api/followed/keep/': (b) => ({ keepFor: (followOf(b.id).keepFor = b.keepFor) }),
    '/api/followed/seen/': (b) => {
      if (b.id === undefined) w.storyDot = false;
      else {
        const f = followOf(b.id);
        f.newCount = 0;
        for (const e of f.entries) e.isNew = false;
      }
      return ok;
    },

    '/api/library/group/': (b) => {
      w.groupBy = b.by;
      return ok;
    },
    '/api/library/save/': (b) => {
      const id = article(b.id);
      const before = new Map(w.saved);
      w.saved.delete(id);
      w.saved.set(id, b.list);
      return { saved: b.list, undo: undoable(() => (w.saved = before)) };
    },
    '/api/library/unsave/': (b) => {
      const before = new Map(w.saved);
      if (!w.saved.delete(b.id)) throw new Refused('unknown_article', 'This article could not be found.');
      return { undo: undoable(() => (w.saved = before)) };
    },
    '/api/inbox/read/': () => {
      for (const n of w.notes) n.unread = false;
      return ok;
    },
    '/api/inbox/remove/': (b) => {
      w.notes = w.notes.filter((n) => n.id !== b.id);
      return ok;
    },
    '/api/inbox/answer/': (b) => {
      w.offers = w.offers.filter((x) => x.id !== b.id);
    },
    '/api/inbox/add-back/': (b) => {
      const note = w.notes.find((n) => n.id === b.id);
      if (!note) return { done: false };
      addFact(note.body.text!);
      w.notes = w.notes.filter((n) => n !== note);
      return { done: true };
    },
    '/api/inbox/plan/': () => {
      w.plan = null;
    },

    // Who picks the news. The pod passes over the AI step once an app is connected.
    '/api/ai/': () => {
      w.kind = 'ai';
    },
    '/api/ai/remove/': () => {
      w.kind = 'none';
    },
    '/api/agent/connect/': () => {
      if (w.kind === 'none') w.kind = 'agent';
      if (w.firstRun === 'ai') w.firstRun = 'login';
    },
    '/api/first-run/': (b) => {
      w.firstRun = b.step === 'ai' && w.kind === 'agent' ? 'login' : b.step;
      if (b.step === 'setup') w.setup = { done: false, step: 'live' };
      if (b.step === 'done') w.setup = { done: true, step: 'ending' };
      return { step: w.firstRun };
    },
    '/api/keep-running/': (b) => {
      w.atLogin = b.on;
      return all().get['/api/keep-running/'];
    },
    '/api/setup/go/': (b) => {
      w.setup = { done: false, step: b.step };
      return all().get['/api/setup/'];
    },
    '/api/setup/finish/': () => {
      w.setup = { done: true, step: 'ending' };
      w.firstRun = 'done';
    },
    '/api/prefs/': (b) => Object.assign(w.prefs, b),
    '/api/reading/': (b) => {
      if (b.paused !== undefined) reading.reading = b.paused ? 'paused' : 'on';
      if (b.everyMinutes !== undefined) reading.everyMinutes = b.everyMinutes;
      return status();
    },
    '/api/data/clear/': (b) => {
      if (b.what === 'profile') w.facts = [];
      if (b.what === 'history') w.opened.clear();
      return ok;
    },

    '/api/chat/open/': (b) => {
      if ('page' in b) chat().openedOn = { kind: 'page', page: b.page, ...(b.subject && { subject: b.subject }) };
      else if ('article' in b) {
        const a = view(w, article(b.article));
        chat().openedOn = { kind: 'article', article: a.id, title: a.titleEn ?? a.title, ...(factFor(w, a.id) && { pick: true as const }) };
      } else chat().openedOn = { kind: 'followStory', ...(b.draft !== undefined && { draft: b.draft }) };
      if (w.kind === 'ai' && 'note' in b && b.note) say(b.note);
      if (w.kind === 'ai' && 'follow' in b && b.follow) say('Follow this story');
      return chat();
    },
    '/api/chat/send/': (b) => ({ accepted: say(b.text), view: chat() }),
    '/api/chat/stop/': () => {
      stop();
      return chat();
    },
    '/api/chat/new/': () => {
      turn++;
      Object.assign(rest(), { messages: [], conversationId: next('c-') });
      return chat();
    },
    '/api/chat/act/': (b) => {
      act(b);
      return chat();
    },

    // The news server answers with the state it was in, then moves.
    '/api/news-server/download/': () => moving('/api/news-server/download/', ['downloading', 'unpacking', 'downloaded']),
    '/api/news-server/cancel/': () => moving('/api/news-server/cancel/', ['new']),
    '/api/news-server/remove/': () => moving('/api/news-server/remove/', ['mera']),
    '/api/news-server/restart/': () => moving('/api/news-server/restart/', ['starting', 'own']),
    '/api/news-server/settings/': (b) => {
      o.every = b.everyMinutes;
    },
    '/api/news-source/': (b) => moving('/api/news-source/', b.kind === 'own' ? ['starting', 'own-empty'] : [b.kind === 'other' ? 'other' : 'mera']),
    '/api/sources/change/': (b) => {
      const known = publicationList().rows;
      const had = all().get['/api/sources/'].feeds.map((f) => known.findIndex((row) => row[3] === f.url));
      const kept = had.filter((i) => !b.remove?.includes(known[i]![3]));
      const added = (b.add ?? []).filter((i) => !kept.includes(i));
      if (o.news === 'own-empty') play(['model', 'first-fetch', 'own']);
      o.rows = [...kept, ...added];
      return { added: added.length, removed: had.length - kept.length };
    },
    '/api/sources/fetch/': () => moving('/api/sources/fetch/', ['own-fetching', 'own']),
  };
  function moving<P extends keyof Writes>(route: P, scenes: NewsScene[]): Writes[P][1] {
    const before = all().post[route];
    play(scenes);
    return before;
  }

  const answer = (status: number, body: unknown, changed?: true): Answer => ({ status, body, changed });
  const unknown = (method: string, path: string) => answer(404, { error: 'unknown_route', message: `The samples have no ${method} ${path}.`, next: 'Add it to fixtures/replies.ts.' });
  const guard = (run: () => Answer): Answer => {
    try {
      return run();
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return answer(400, { error: e.code, message: e.message, next: 'Reload the page and try again.' });
    }
  };

  return {
    world: w,
    get: (path: string, query = new URLSearchParams()): Answer =>
      guard(() => {
        const s = all();
        const refused = s.refused[path as keyof typeof s.refused];
        if (refused) return answer(400, refused);
        const get = gets[path as keyof Reads];
        if (get) return answer(200, get(query));
        return path in s.get ? answer(200, s.get[path as keyof typeof s.get]) : unknown('GET', path);
      }),
    post: (path: string, body: Body = {}): Answer =>
      guard(() => {
        const s = all();
        if (!(path in s.post)) return unknown('POST', path);
        const sample = () => all().post[path as keyof Writes];
        const handler = (from: Posts) => from[path as keyof Writes] as ((b: Body) => unknown) | undefined;
        const read = handler(reads);
        if (read) return answer(200, read(body));
        const write = handler(writes);
        if (!write) return answer(200, sample());
        const reply = write(body);
        return answer(200, reply === undefined ? sample() : reply, true);
      }),
    /** Calls `fn` when the demo changes something by itself: a chat answer, a news server's next stage. */
    watch: (fn: () => void) => {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
    /** What the chat stream sends. */
    chat: () => w.chat,
  };
}
