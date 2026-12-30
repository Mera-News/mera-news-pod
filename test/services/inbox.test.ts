import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { killAll, ok, startServicesPod, world } from './helpers';

after(killAll);

const NOTES = 'database/services/notification-service';
const setting = (pod: any, key: string, value: unknown) => pod.ask('client', { file: 'database/services/setting-service', fn: 'setSetting', args: [key, JSON.stringify(value)] });
// The client answers the saved row itself, which cannot cross the channel; the write has happened.
const note = (pod: any, input: object) => pod.ask('client', { file: NOTES, fn: 'notify', args: [input] }).catch(() => {});

test('inbox: offers, accept deletes a fact, a note ends a fact once, the tune-up and the dots', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    assert.deepEqual(await ok(pod, 'inbox.list'), { offers: [], notes: [] });
    assert.equal(await ok(pod, 'inbox.plan'), null);
    assert.deepEqual(await ok(pod, 'nav.dots', null), { feed: false, stories: false, library: false });

    const a = await pod.ask('plantFact', { statement: 'Rides a bicycle', status: 'ready', topics: [{ text: 'cycling' }] });
    const b = await pod.ask('plantFact', { statement: 'Cycles to work', status: 'ready', topics: [{ text: 'bike lanes' }] });
    const offer = (id: string, kind: string, facts: string[], factId: string, ops: unknown[]) => ({ id, kind, subject: { facts, topics: [] }, targetFactIds: [factId], targetTopicIds: [], ops, invertible: false });
    await setting(pod, 'hygiene_pending_proposals', [
      offer(`duplicate_facts:${a.id}|${b.id}`, 'duplicate_facts', ['Cycles to work', 'Rides a bicycle'], b.id, [{ type: 'delete_fact', factId: b.id }]),
      offer(`too_broad_fact:${a.id}`, 'too_broad_fact', ['Rides a bicycle'], a.id, [{ type: 'persona_action', action: { action_type: 'set_fact_weight', factId: a.id, delta: -0.1 } }]),
    ]);
    let box = await ok(pod, 'inbox.list');
    assert.deepEqual(box.offers.map((o: any) => [o.kind, o.summary.key, o.takesFact]), [['duplicate', 'hygiene.summary.duplicate', true], ['broad', 'hygiene.summary.tooBroad', false]]);
    assert.equal((await ok(pod, 'nav.dots', null)).library, true, 'an open offer lights the dot');

    const [dup, broad] = box.offers;
    assert.deepEqual(await ok(pod, 'inbox.answer', dup.id, true), { done: true, needsAi: false, followed: null });
    assert.deepEqual((await ok(pod, 'profile.get')).facts.map((f: any) => f.statement), ['Rides a bicycle']);
    assert.deepEqual(await ok(pod, 'inbox.answer', broad.id, false), { done: true, needsAi: false, followed: null });
    assert.deepEqual(await ok(pod, 'inbox.answer', broad.id, true), { done: false, needsAi: false, followed: null }, 'gone');
    assert.deepEqual((await ok(pod, 'inbox.list')).offers, []);

    await note(pod, { type: 'feed_info', title: 'x', body: 'y', source: 's' });
    await note(pod, { type: 'fact_removed', title: 'notifications.factRemovedTitle', body: 'notifications.factRemovedBody', context: { statement: 'Likes jazz' }, actions: [{ id: 'add-fact-back' }], source: 's' });
    await new Promise((r) => setTimeout(r, 10));
    await note(pod, {
      type: 'facts_ended',
      title: 'notifications.factsEndedTitle',
      body: 'notifications.factsEndedBody',
      context: { statements: 'Visits Rome', count: 1, facts: [{ statement: 'Visits Rome', attribute: null, skillId: null }], undoUntil: Date.now() + 60_000 },
      source: 'fact-expiry',
    });
    box = await ok(pod, 'inbox.list');
    assert.deepEqual(box.notes.map((n: any) => n.type), ['facts_ended', 'fact_removed'], 'newest first, hidden kinds left out');
    const [ended, removed] = box.notes;
    assert.deepEqual(ended.title, { key: 'notifications.factsEndedTitle', vars: { statements: 'Visits Rome', count: 1, undoUntil: ended.title.vars.undoUntil } });
    assert.deepEqual(ended.opens, { ended: true });
    assert.deepEqual(removed.opens, { chat: 'profile', draft: 'Remember this about me: Likes jazz' });
    assert.equal(removed.unread, true);

    const added = await Promise.all([ok(pod, 'inbox.addBack', ended.id), ok(pod, 'inbox.addBack', ended.id)]);
    assert.deepEqual(added.map((r: any) => r.done).sort(), [false, true], 'two clicks add the fact once');
    assert.deepEqual((await ok(pod, 'profile.get')).facts.map((f: any) => f.statement).sort(), ['Rides a bicycle', 'Visits Rome']);

    // A try that brought nothing back leaves the button, and a note without an action opens the chat on its own words.
    await note(pod, { type: 'facts_ended', title: 'notifications.factsEndedTitle', body: 'x', context: { facts: [{ statement: 'Visits Oslo', attribute: null, skillId: null }], undoUntil: Date.now() - 1 }, source: 'late' });
    await note(pod, { type: 'calibration', title: 'T', body: 'Is this right?', context: { a: 1 }, source: 'ask' });
    await note(pod, { type: 'calibration_due', title: 'T', body: 'B', context: { a: 1 }, actions: [{ id: 'recalibrate' }], source: 'due' });
    const extra = (await ok(pod, 'inbox.list')).notes.filter((n: any) => ![ended.id, removed.id].includes(n.id));
    const of = (type: string) => extra.find((n: any) => n.type === type);
    assert.deepEqual(await ok(pod, 'inbox.addBack', of('facts_ended').id), { done: false });
    assert.notEqual((await ok(pod, 'inbox.list')).notes.find((n: any) => n.id === of('facts_ended').id), undefined);
    assert.deepEqual(of('calibration').opens, { chat: 'profile', note: { text: 'Is this right?' } });
    assert.deepEqual(of('calibration_due').opens, { chat: 'profile', note: { key: 'calibration.chatIntro', vars: { a: 1 } } });
    for (const n of extra) await ok(pod, 'inbox.remove', n.id);

    await ok(pod, 'inbox.read');
    assert.equal((await ok(pod, 'inbox.list')).notes.some((n: any) => n.unread), false);
    assert.equal((await ok(pod, 'nav.dots', null)).library, false);
    await ok(pod, 'inbox.remove', removed.id);
    assert.deepEqual((await ok(pod, 'inbox.list')).notes.map((n: any) => n.id), [ended.id]);

    const plan = {
      status: 'pending',
      allSourceRowIds: [],
      candidates: { one: { ops: [{ action_type: 'retire_topic', topicId: a.topicIds[0] }] } },
      autoChanges: [{ fingerprint: 'one', summary: 'Retire cycling' }],
      reviewItems: [{ fingerprint: 'two', question: 'Less sport?', rationale: 'You disliked three.', conflictsWith: [{ title: 'Derby won' }], defaultIndex: 1, options: [{ label: 'Apply', action: 'apply' }, { label: 'Keep it', action: 'skip' }] }],
    };
    await setting(pod, 'optimisation_pending_plan', plan);
    assert.deepEqual(await ok(pod, 'inbox.plan'), {
      changes: [{ id: 'one', text: 'Retire cycling' }],
      questions: [{ id: 'two', question: 'Less sport?', why: 'You disliked three.', conflicts: ['Derby won'], options: [{ key: 'optimisationPlan.optionApply' }, { text: 'Keep it' }], picked: 1 }],
    });
    assert.deepEqual(await ok(pod, 'inbox.applyPlan', { leaveOut: ['one'], answers: { two: 1 } }), { applied: true });
    assert.equal(await ok(pod, 'inbox.plan'), null);
    await setting(pod, 'optimisation_pending_plan', plan);
    await ok(pod, 'inbox.dropPlan');
    assert.equal(await ok(pod, 'inbox.plan'), null);

    // The dots of the Feed and of Stories.
    const before = Date.now() - 1000;
    await pod.ask('plant', [{ id: 'n1' }]);
    assert.equal((await ok(pod, 'nav.dots', before)).feed, true);
    assert.equal((await ok(pod, 'nav.dots', Date.now() + 1000)).feed, false, 'nothing since the person left');
    await ok(pod, 'followed.follow', { text: 'Utrecht tram line' });
    assert.equal((await ok(pod, 'nav.dots', null)).stories, true, 'followed and never looked at');
    await ok(pod, 'followed.seen');
    assert.equal((await ok(pod, 'nav.dots', null)).stories, false);
  } finally {
    await w.close();
  }
});
