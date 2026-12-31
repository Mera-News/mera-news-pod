// The demo server's pod: what a designer clicks must answer for that thing, and keep what was changed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ArticleReply, ChatView, ExploreTabs, FeedPage, FollowedStoryView, SavedPage, SetupState } from 'mera-news-pod/plugin-api';
import { STORIES } from './fixtures/catalog';
import { demoPod } from './fixtures/demo-pod';
import { samples } from './fixtures/replies';

type Pod = ReturnType<typeof demoPod>;
const q = (o: Record<string, string>) => new URLSearchParams(o);
const body = <T>(a: { status: number; body: unknown }, status = 200) => {
  assert.equal(a.status, status, JSON.stringify(a.body));
  return a.body as T;
};
const feed = (p: Pod) => body<FeedPage>(p.post('/api/feed/', { session: null, sort: 'picked' }));
const cards = (p: Pod) => feed(p).rows.flatMap((r) => (r.kind === 'card' ? [r] : []));
const chatView = (p: Pod) => body<ChatView>(p.get('/api/chat/'));

test('every card opens its own article, with its own related list', () => {
  const p = demoPod();
  assert.ok(new Set(STORIES.map((s) => s.title)).size === STORIES.length && STORIES.length >= 40);
  for (const card of cards(p)) {
    const reply = body<ArticleReply>(p.get('/api/article/', q({ id: card.article.id })));
    assert.deepEqual(reply.article, card.article);
    assert.equal(reply.kind === 'pick' ? reply.moreReports.length || null : null, card.moreReports);
    const related = body<{ items: { id: string }[] }>(p.get('/api/article/related/', q({ id: card.article.id, sort: 'best' })));
    assert.ok(related.items.every((a) => a.id !== card.article.id));
    assert.equal(body<{ title: string }>(p.get('/api/feedback/', q({ id: card.article.id }))).title, card.article.titleEn ?? card.article.title);
  }
  body(p.get('/api/article/', q({ id: 'nothing' })), 400);
});

test('the new stories the Feed announces arrive when it starts over', () => {
  const p = demoPod();
  const first = feed(p);
  assert.equal(first.held, 2);
  p.post('/api/feed/refresh/');
  assert.deepEqual([feed(p).held, feed(p).picks], [0, first.picks + 2]);
});

test('with no AI service the Feed has no ratings, and empty stays empty', () => {
  for (const kind of ['agent', 'none'] as const) {
    const p = demoPod({ case: kind });
    assert.deepEqual([feed(p).state, feed(p).rows], ['ready', []]);
    assert.equal(body<ArticleReply>(p.get('/api/article/', q({ id: 'a1' }))).kind, 'plain');
  }
  const empty = demoPod({ empty: true });
  assert.equal(feed(empty).state, 'noProfile');
  for (const [route, key] of [['/api/facts/', 'facts'], ['/api/followed/', 'stories'], ['/api/inbox/', 'notes']]) assert.deepEqual(body<Record<string, unknown[]>>(empty.get(route!))[key!], [], route);
  assert.equal(chatView(empty).messages.length, 0);
});

test('order, a followed story, a saved article, a fact and a chat turn stay changed', () => {
  const waiting: (() => void)[] = [];
  const p = demoPod({}, (fn) => waiting.push(fn));
  const tabs = () => body<ExploreTabs>(p.get('/api/explore/')).places.map((t) => t.id);
  const ids = tabs().reverse();
  p.post('/api/explore/order/', { side: 'places', ids });
  assert.deepEqual(tabs(), ids);

  const { id } = body<{ id: string }>(p.post('/api/followed/follow/', { text: 'bridge' }));
  const stories = () => body<{ stories: FollowedStoryView[] }>(p.get('/api/followed/')).stories;
  assert.ok(stories().find((s) => s.id === id)!.articles > 0);
  p.post('/api/followed/unfollow/', { id });
  assert.ok(!stories().some((s) => s.id === id));

  const saved = () => body<SavedPage>(p.get('/api/library/', q({ list: 'later' }))).groups.flatMap((g) => g.articles.map((a) => a.id));
  const { undo } = body<{ undo: string }>(p.post('/api/library/save/', { id: 'a9', list: 'later' }));
  assert.equal(saved()[0], 'a9');
  assert.equal(cards(p).find((c) => c.key === 'a9')!.article.saved, 'later');
  p.post('/api/undo/', { undo });
  assert.ok(!saved().includes('a9'));

  p.post('/api/chat/send/', { text: 'I keep bees' });
  assert.equal(chatView(p).busy, true);
  waiting.shift()!();
  const card = chatView(p).messages.at(-1)!.cards[0]!;
  p.post('/api/chat/act/', { card: card.id, type: 'saveFacts', option: 0 });
  const facts = body<{ facts: { id: string; statement: string }[] }>(p.get('/api/facts/')).facts;
  const mine = facts.find((f) => f.statement === 'I keep bees')!;
  p.post('/api/fact/edit/', { id: mine.id, change: { level: 'high' } });
  assert.equal(body<{ card: { level: string } }>(p.get('/api/fact/', q({ id: mine.id }))).card.level, 'high');
});

test('setup stands at its step with what the earlier steps added, and the chat scene has every card', () => {
  const trust = demoPod({ setup: 'trust' });
  const state = body<SetupState>(trust.get('/api/setup/'));
  assert.deepEqual([state.done, state.step, state.added], [false, 'trust', { live: 2, trust: 0, follow: 0, facts: 0 }]);
  trust.post('/api/explore/add/', { kind: 'publication', publisherId: 'p4', name: 'Die Gezeitenpost', country: 'DEU', star: true });
  assert.equal(body<SetupState>(trust.get('/api/setup/')).added.trust, 1);
  assert.equal(samples({ firstRun: 'welcome' }).get['/api/facts/'].facts.length, 0, 'a new install holds nothing');
  const connected = demoPod({ case: 'agent', firstRun: 'login' });
  const { cardId } = body<{ cardId: string }>(connected.post('/api/fact/read/', { text: 'I keep bees' }));
  connected.post('/api/fact/add/', { card: cardId, option: 0, mode: 'keep-both' });
  assert.equal(body<{ facts: unknown[] }>(connected.get('/api/facts/')).facts.length, 1, 'a fact without topics breaks nothing');

  const kinds = new Set(chatView(demoPod({ chat: true })).messages.flatMap((m) => m.cards.map((c) => c.kind)));
  assert.deepEqual([...kinds].sort(), ['choice', 'delete', 'factChange', 'facts', 'follow', 'proposal']);
});
