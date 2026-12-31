import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';
import type { Child } from '../boot/helpers';
import type { FeedbackLevel, FeedbackView } from '../../src/plugin-api';

after(killAll);

const client = (p: Child, file: string, fn: string, ...args: unknown[]) => p.ask('client', { file, fn, args });
const rows = (level: FeedbackLevel) => level.rows.map((r) => r.id);
const under = (level: FeedbackLevel, id: string) => level.rows.find((r) => r.id === id)!.opens!;

test('each answer writes what the app writes, and one undo takes back the changes and the answers', async () => {
  const w = await world();
  try {
    const p = startServicesPod(w.home);
    assert.deepEqual(await p.first, { ready: true });
    await p.ask('holdReads', true);
    await until(() => p.ask('readsRunning'), (running) => running === false, 'the first read to end');
    const fact = await p.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [{ text: 'chess' }] });
    const [topicId] = fact.topicIds;
    await p.ask('plant', [{ id: 'a', relevance: 0.85, factIds: [fact.id] }, { id: 'b', relevance: 0.65 }]);
    await p.ask('patchRow', { id: 'a', patch: { matchedTopicsJson: JSON.stringify([{ topicId, text: 'chess' }]), matchedTopicTextsJson: JSON.stringify(['chess']) } });

    const topics = async () => (await client(p, 'database/services/topic-service', 'getActiveTopicSnapshots')) as { weight: number }[];
    const record = () => client(p, 'database/services/article-feedback-service', 'getArticleVerdict', 'a') as Promise<{ verdict: string | null; path: string[]; committed?: boolean }>;
    const [{ weight }] = await topics();

    const view: FeedbackView = await ok(p, 'feedback.open', 'a');
    assert.equal(view.because, 'Follows chess');
    assert.deepEqual(rows(view.root), ['profile_change', 'not_about_fact', 'wrong_place', 'publication_issue', 'tell-mera']);
    assert.deepEqual(rows(under(view.root, 'profile_change')), ['matters_less', 'details_wrong', 'tell-mera']);
    assert.deepEqual(rows(under(under(view.root, 'profile_change'), 'matters_less')), ['too_many', 'not_important', 'stop_news', 'tell-mera']);
    assert.deepEqual(under(view.root, 'profile_change').rows[1].does, 'openFact');
    // No country is saved, so the reader can pick one.
    assert.deepEqual(rows(under(view.root, 'wrong_place')), ['choose-country', 'GLOBAL', 'tell-mera']);
    assert.ok(under(under(view.root, 'publication_issue'), 'not_factual').rows[0].confirm);
    assert.deepEqual(view.answers, []);

    // The country stands in a sentence.
    await p.ask('patchRow', { id: 'a', patch: { countryCode: 'GBR' } });
    assert.equal(under((await ok(p, 'feedback.open', 'a')).root, 'wrong_place').note?.vars?.country, 'the United Kingdom');
    assert.equal(await ok(p, 'feedback.close', 'a'), null);

    // A story with no fact keeps only what is about its publisher.
    assert.deepEqual(rows((await ok(p, 'feedback.open', 'b')).root), ['publication_issue', 'tell-mera']);
    assert.equal(await ok(p, 'feedback.close', 'b'), null);
    assert.equal((await call(p, 'feedback.answer', 'b', { leaf: 'too_many', path: ['too_many'] })).error?.code, 'unknown_answer');

    const answer = (leaf: string, path: string[], value?: string) => ok(p, 'feedback.answer', 'a', { leaf, path, ...(value ? { value } : {}) });
    assert.equal((await answer('too_many', ['profile_change', 'matters_less', 'too_many'])).said.key, 'feedbackTree.menu.answerLess');
    assert.ok((await topics())[0].weight < weight, 'the topic weighs less');
    assert.equal((await answer('not_about_fact', ['not_about_fact'])).said.key, 'feedbackTree.menu.answerMistake');
    assert.equal((await answer('wrong_place', ['wrong_place'])).said.key, 'feedbackTree.menu.willRecheck');
    assert.deepEqual((await answer('wrong_place', ['wrong_place', 'NL'])).said, { text: 'The Netherlands' });
    // The country picker answers a three-letter code.
    assert.deepEqual((await answer('wrong_place', ['wrong_place', 'choose-country'], 'DEU')).said, { text: 'Germany' });
    const facts = (await p.ask('factRows')) as { _raw?: unknown; metadata?: { places?: string[] } }[];
    assert.ok(JSON.stringify(facts).includes('DE'), 'the fact holds the last place picked');
    assert.equal((await answer('paywall', ['publication_issue', 'paywall'])).said.key, 'feedbackTree.menu.answerPaywalled');
    assert.equal((await answer('stop_news', ['profile_change', 'matters_less', 'stop_news'])).said.key, 'feedbackTree.menu.answerStopped');
    assert.deepEqual(await topics(), [], 'no more news for this fact');

    assert.equal(((await ok(p, 'feedback.open', 'a')) as FeedbackView).answers.length, 7);
    assert.deepEqual(await record(), { verdict: 'dislike', path: ['profile_change', 'matters_less', 'too_many'], committed: true });
    const mistakes = (await client(p, 'database/services/article-feedback-service', 'getRecentSystemMistakes')) as { factId?: string }[];
    assert.deepEqual(mistakes.map((m) => m.factId), [fact.id]);
    assert.equal((await ok(p, 'article.get', 'a')).article.opened, true, 'answering opens it');

    const done = await ok(p, 'feedback.close', 'a');
    assert.deepEqual([done.changed, done.mistakes], [5, 1]);
    assert.equal(await ok(p, 'feedback.close', 'a'), null);
    await ok(p, 'undo.run', done.undo);
    assert.deepEqual(await record(), { verdict: 'dislike', path: [], committed: false });
    assert.deepEqual((await topics()).map((t) => t.weight), [weight], 'the topic is as it was');
    assert.equal((await ok(p, 'article.get', 'a')).article.opened, true);
    await p.ask('stop');
  } finally {
    await w.close();
  }
});
