// The first pages of a new reader, drawn: what they say without an AI service, and what the Feed sends
// after an answer that had no profile.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { t } from '../site/lib/i18n';
import type * as Step from '../site/components/follow/step';
import type * as Shortcut from '../site/components/feed/shortcuts';
import type * as Feed from '../site/components/feed/use-feed';
import type * as Page from '../site/components/feed/page';
import type * as Article from '../site/lib/article';
import type * as Facts from '../site/components/facts/articles';

// tsx compiles the site's own files with the classic JSX runtime: they look for React by name.
(globalThis as { React?: typeof React }).React = React;

const status = { ai: null as object | null, agent: false, lastRunAt: null };
const sent: { path: string; body: { session?: unknown } }[] = [];
let answer: object = {};
const post = async (path: string, body: { session?: unknown }) => (sent.push({ path, body }), answer);
/** Stands in for a module before any page asks for it. */
const fake = (name: string, exports: object) => {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports } as unknown as NodeJS.Module;
};
fake('../site/components/session', { useConnection: () => ({ kind: 'ready', status }), useApi: () => () => new Promise(() => {}), usePost: () => post, ApiError: class extends Error {}, sessionToken: () => null });
fake('../site/lib/address', { useAddress: () => ({ path: '/', get: () => null, go: () => {} }), tabOf: () => null, TAB_PATHS: {} });
fake('next/navigation', { useRouter: () => ({ push: () => {}, replace: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() });

// The icon set sits beside a second copy of React; one build of the site has one.
const hoisted = require.resolve('react', { paths: [path.dirname(require.resolve('lucide-react'))] });
if (hoisted !== require.resolve('react')) fake(hoisted, require('react'));
const html = (el: React.ReactElement) => renderToStaticMarkup(el).replace(/&#x27;/g, "'");
const AI = { host: '127.0.0.1', model: 'm', relevanceModel: 'm' };

test('the follow step says that without an AI service nothing is added, and promises nothing else', async () => {
  const { FollowStep } = require('../site/components/follow/step') as typeof Step;
  const draw = () => html(React.createElement(FollowStep, { host: 'pane', onClose: () => {}, onFollowed: () => {} }));
  status.ai = null;
  assert.ok(draw().includes(t('web.stories.needsAi')));
  assert.ok(!draw().includes(t('onboarding.v2.follow.hint')));
  status.ai = AI;
  assert.ok(draw().includes(t('onboarding.v2.follow.hint')));
  assert.ok(!draw().includes(t('web.stories.needsAi')));
});

test('the Feed does not invite a follow that would never fill', async () => {
  const { Shortcuts } = require('../site/components/feed/shortcuts') as typeof Shortcut;
  const draw = () => html(React.createElement(Shortcuts, { reading: false }));
  status.ai = null;
  assert.ok(!draw().includes(t('feedShortcuts.storiesInvite')));
  status.ai = AI;
  assert.ok(draw().includes(t('feedShortcuts.storiesInvite')));
});

test('a Feed with no profile still has the way to Profile', () => {
  status.ai = null;
  const { kept } = require('../site/components/feed/use-feed') as typeof Feed;
  const { FeedPage } = require('../site/components/feed/page') as typeof Page;
  kept.page = { state: 'noProfile', session: '', rows: [] } as unknown as typeof kept.page;
  const page = html(React.createElement(FeedPage));
  assert.ok(page.includes(t('web.feed.addAi')));
  assert.ok(page.includes(t('tabs.profile')));
  kept.page = null;
});

test('after an answer with no profile the next ask starts a new session, so the Feed fills by itself', async () => {
  const { kept, useFeed } = require('../site/components/feed/use-feed') as typeof Feed;
  // Effects run as the page is drawn, which a server drawing otherwise never does.
  const patched = require('react') as { useEffect: unknown };
  const { useEffect } = patched;
  patched.useEffect = (run: () => void) => void run();
  const realDocument = (globalThis as { document?: unknown }).document;
  Object.assign(globalThis, { document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'hidden' }, window: { addEventListener() {}, removeEventListener() {} } });
  try {
    answer = { state: 'noProfile', session: '', reset: false, rows: [], progress: null };
    let feed!: ReturnType<typeof useFeed>;
    html(React.createElement(() => ((feed = useFeed()), null)));
    await new Promise((r) => setImmediate(r));
    feed.retry();
    await new Promise((r) => setImmediate(r));
    const asks = sent.filter((s) => s.path === '/api/feed/');
    assert.equal(asks.length, 2);
    assert.equal(asks[1]!.body.session, null);
  } finally {
    patched.useEffect = useEffect;
    delete (globalThis as { window?: unknown }).window;
    (globalThis as { document?: unknown }).document = realDocument;
    kept.page = null;
  }
});

test('without an AI service a fact page says who can pick its stories, never that there are none', () => {
  const { FactArticles } = require('../site/components/facts/articles') as typeof Facts;
  const card = { id: 'f1', statement: 'Follows sailing', topics: 1, stats: null, step: null, work: null, startsAt: null, endsAt: null, level: 'low' };
  const page = { card, articles: [], addedAt: {}, discarded: [], topics: [{ id: 't1', text: 'Sailing', stories: 0 }], next: null } as unknown as Facts.FactArticlesProps['page'];
  const draw = () => html(React.createElement(FactArticles, { page, sort: 'newest', onSort: () => {}, three: false, preview: null, onNext: () => {}, lastVisit: 0 }));
  const none = t('facts.page.impactfulEmpty');
  status.ai = null;
  assert.deepEqual([draw().includes(t('web.feed.addAiLine')), draw().includes(none)], [true, false]);
  status.agent = true;
  assert.deepEqual([draw().includes(t('web.feed.agentAsk')), draw().includes(none)], [true, false]);
  status.agent = false;
  status.ai = AI;
  assert.ok(draw().includes(none));
});

test('an article no fact matched has no empty "Discarded" box', async () => {
  const { noteView } = require('../site/lib/article') as typeof Article;
  assert.deepEqual([noteView({ state: 'discarded', text: null, facts: [] }).box, noteView({ state: 'discarded', text: null, facts: ['Plays chess'] }).box], [false, true]);
});
