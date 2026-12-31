import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { call, killAll, ok, startServicesPod, until, world } from './helpers';
import fs from 'node:fs';
import path from 'node:path';

after(killAll);
type Pod = Parameters<typeof ok>[0];

const profile = (pod: Pod, offset?: number) => ok(pod, 'profile.get', offset === undefined ? undefined : { offset });
const settled = (pod: Pod) => until(() => profile(pod), (p) => p.facts.every((f: any) => f.topicsStatus !== 'pending'), 'topic generation to finish');

test('a fact added through the services gets topics made, and profile.get shows them nested', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const added = await ok(pod, 'profile.addFacts', ['  Follows chess  ']);
    assert.deepEqual(added.added.map((a: any) => a.statement), ['Follows chess']);
    assert.deepEqual([added.already, added.refused], [[], []]);
    const view = await settled(pod);
    assert.equal(view.facts.length, 1);
    assert.equal(view.facts[0].topicsStatus, 'done');
    assert.ok(view.facts[0].topics.length >= 1);
    assert.deepEqual(new Set(view.facts[0].topics.map((t: any) => t.source)), new Set(['generated']));
    assert.equal(view.nextOffset, undefined);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a statement already saved goes to already, and one that is empty or too long saves nothing', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [{ text: 'chess' }] });
    const again = await ok(pod, 'profile.addFacts', ['follows   CHESS', 'follows chess']);
    assert.equal(again.already.length, 1);
    assert.deepEqual(again.added, []);

    for (const bad of ['   ', 'x'.repeat(301)]) {
      const reply = await call(pod, 'profile.addFacts', ['Follows sailing', bad]);
      assert.match(reply.error?.message ?? '', /1 to 300 characters. Nothing was saved/);
    }
    assert.equal((await profile(pod)).facts.length, 1);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a fact that contradicts a saved one is refused with a next step, and the rest are still saved', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const old = await pod.ask('plantFact', { statement: 'Works as a software engineer in Utrecht', status: 'done', topics: [{ text: 'software engineering' }] });
    const reply = await ok(pod, 'profile.addFacts', ['Works as a software engineer in Amsterdam', 'Follows chess']);
    assert.deepEqual(reply.refused, [
      {
        statement: 'Works as a software engineer in Amsterdam',
        code: 'conflict',
        conflictsWith: { id: old.id, statement: 'Works as a software engineer in Utrecht' },
        next: 'remove the fact it conflicts with first, or reword this one',
      },
    ]);
    assert.deepEqual(reply.added.map((a: any) => a.statement), ['Follows chess']);
    assert.equal((await profile(pod)).facts.length, 2, 'the refused fact was not saved');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a fact whose topics failed is retried when it is added again, and says so', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const failed = await pod.ask('plantFact', { statement: 'Follows chess', status: 'error' });
    const reply = await ok(pod, 'profile.addFacts', ['Follows chess']);
    assert.deepEqual(reply.added, [{ id: failed.id, statement: 'Follows chess', retried: true }]);
    assert.deepEqual(reply.already, []);
    const view = await settled(pod);
    assert.equal(view.facts[0].topicsStatus, 'done');
    assert.ok(view.facts[0].topics.length >= 1, 'the retry made topics');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a fact that finished with no topics is retried too', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const empty = await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [] });
    const reply = await ok(pod, 'profile.addFacts', ['Follows chess']);
    assert.deepEqual(reply.added.map((a: any) => [a.id, a.retried]), [[empty.id, true]]);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a home fact says local coverage is weaker only while the data server has no places loaded', async () => {
  // The news server on this computer has none to load, so there is nothing to tell the person to do.
  const own = await world();
  try {
    const pod = startServicesPod(own.home);
    assert.deepEqual(await pod.first, { ready: true });
    assert.deepEqual((await ok(pod, 'reading.status')).problems.map((p: any) => p.code).filter((c: string) => c === 'places_not_loaded'), []);
    assert.equal((await ok(pod, 'profile.addFacts', ['Lives in Utrecht'])).localCoverageWeaker, true);
    await pod.ask('stop');
  } finally {
    await own.close();
  }

  const w = await world();
  try {
    // Only http://127.0.0.1 is read as the store on this computer.
    const config = path.join(w.home, 'pod.json');
    fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace('//127.0.0.1:', '//localhost:'));
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const status = await ok(pod, 'reading.status');
    // The fake answers place lookups but holds no places: a reason, not a missing feature.
    assert.ok(!status.limits.includes('place lookup'));
    assert.deepEqual(status.problems.filter((p: any) => p.code === 'places_not_loaded').map((p: any) => p.who), ['person']);
    assert.equal(status.problems.find((p: any) => p.code === 'places_not_loaded').fix, 'The data server has no places loaded, so a place in a fact is not looked up. The one-computer setup has none; on the server setup, load them with its seed-places command.');
    assert.equal((await ok(pod, 'profile.addFacts', ['Follows chess'])).localCoverageWeaker, undefined);
    assert.equal((await ok(pod, 'profile.addFacts', ['Lives in Utrecht'])).localCoverageWeaker, true);
    await pod.ask('stop');
  } finally {
    await w.close();
  }

  const seeded = await world({ places: [{ city: 'Utrecht', countryCode: 'NL' }] });
  try {
    const pod = startServicesPod(seeded.home);
    assert.deepEqual(await pod.first, { ready: true });
    assert.deepEqual((await ok(pod, 'reading.status')).problems.map((p: any) => p.code).filter((c: string) => c === 'places_not_loaded'), []);
    assert.equal((await ok(pod, 'profile.addFacts', ['Lives in Utrecht'])).localCoverageWeaker, undefined);
    await pod.ask('stop');
  } finally {
    await seeded.close();
  }
});

test('a removed topic is declined, and generating topics again does not bring it back', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'profile.addFacts', ['Follows chess']);
    const before = (await settled(pod)).facts[0];
    const victim = before.topics[0];
    const result = await ok(pod, 'profile.editTopics', { remove: [victim.id, 'no-such-topic'] });
    assert.deepEqual(result.results, [
      { op: 'remove', index: 0, ok: true, id: victim.id },
      { op: 'remove', index: 1, ok: false, id: 'no-such-topic', error: 'no topic with this id' },
    ]);
    const after = (await profile(pod)).facts[0];
    assert.ok(!after.topics.some((t: any) => t.id === victim.id), 'the topic is gone at once');

    await pod.ask('regenerate', before.id);
    const regenerated = (await settled(pod)).facts[0];
    assert.ok(!regenerated.topics.some((t: any) => t.text === victim.text), 'the declined text did not come back');
    assert.ok(regenerated.topics.length >= 1);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('topic weights are set, kept inside -1 to 1, and a bad one is reported per entry', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const { topicIds } = await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [{ text: 'chess' }, { text: 'openings' }] });
    const result = await ok(pod, 'profile.editTopics', {
      weight: [{ topicId: topicIds[0], weight: 5 }, { topicId: topicIds[1], weight: -0.5 }, { topicId: 'missing', weight: 0.2 }, { topicId: topicIds[0], weight: Number.NaN }],
    });
    assert.deepEqual(result.results.map((r: any) => [r.index, r.ok]), [[0, true], [1, true], [2, false], [3, false]]);
    const topics = (await profile(pod)).facts[0].topics;
    assert.equal(topics.find((t: any) => t.id === topicIds[0]).weight, 1);
    assert.equal(topics.find((t: any) => t.id === topicIds[1]).weight, -0.5);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a topic says where it came from: generated, added or followed', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('plantFact', {
      statement: 'Follows chess',
      status: 'done',
      topics: [{ text: 'a', provenance: 'llm' }, { text: 'b', provenance: 'migration' }, { text: 'c', provenance: 'exploration' }, { text: 'd', provenance: 'user' }, { text: 'e', provenance: 'feedback' }, { text: 'f', provenance: 'tracked' }],
    });
    const bySource = Object.fromEntries((await profile(pod)).facts[0].topics.map((t: any) => [t.text, t.source]));
    assert.deepEqual(bySource, { a: 'generated', b: 'generated', c: 'generated', d: 'added', e: 'added', f: 'followed' });
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('removing facts returns what was removed with its topics, and names the ids it did not find', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const fact = await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [{ text: 'chess' }, { text: 'openings' }] });
    const result = await ok(pod, 'profile.removeFacts', [fact.id, 'gone']);
    assert.deepEqual(result.removed, [{ id: fact.id, statement: 'Follows chess', topics: ['chess', 'openings'] }]);
    assert.deepEqual(result.notFound, ['gone']);
    assert.deepEqual((await profile(pod)).facts, []);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('facts are paged by 50 with nextOffset until the last page', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    for (let i = 0; i < 52; i++) await pod.ask('plantFact', { statement: `Interest number ${i}`, status: 'done', topics: [] });
    const first = await profile(pod);
    assert.equal(first.facts.length, 50);
    assert.equal(first.nextOffset, 50);
    const second = await profile(pod, 50);
    assert.equal(second.facts.length, 2);
    assert.equal(second.nextOffset, undefined);
    const ids = new Set([...first.facts, ...second.facts].map((f: any) => f.id));
    assert.equal(ids.size, 52, 'no fact on two pages');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('facts that were ready before a restart start no read of their own', async () => {
  const w = await world();
  try {
    const first = startServicesPod(w.home);
    assert.deepEqual(await first.first, { ready: true });
    await first.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [{ text: 'chess' }] });
    await until(() => first.ask('lastTrigger'), (t) => t !== null, 'the read for the new fact');
    await first.ask('stop');
    const second = startServicesPod(w.home);
    assert.deepEqual(await second.first, { ready: true });
    await new Promise((r) => setTimeout(r, 2000));
    assert.equal(await second.ask('lastTrigger'), null, 'the restarted pod did not ask for a read');
    await second.ask('stop');
  } finally {
    await w.close();
  }
});

test('a fact whose topics are ready starts a read at once, once, and not while reading is paused', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    assert.equal(await pod.ask('lastTrigger'), null);
    // The fact is written straight to the database, so only the pod's own watcher can notice it. The
    // schedule would pick it up within seconds anyway, which is why this looks at who asked.
    await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', topics: [{ text: 'chess' }] });
    const asked = await until(() => pod.ask('lastTrigger'), (t) => t !== null, 'the pod to ask for a read');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(await pod.ask('lastTrigger'), asked, 'asked once for this fact');

    await until(() => ok(pod, 'reading.status'), (s) => !s.readingNow, 'that read to end');
    await ok(pod, 'reading.set', { paused: true });
    const reads = () => w.data.requests.length;
    const before = reads();
    await pod.ask('plantFact', { statement: 'Follows sailing', status: 'done', topics: [{ text: 'sailing' }] });
    await new Promise((r) => setTimeout(r, 2000));
    assert.equal(await pod.ask('lastTrigger'), asked, 'a paused pod is not asked to read');
    assert.equal(reads(), before, 'and makes no request');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a home fact is saved with the residence attribute, and another fact without it', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'profile.addFacts', ['Lives in Utrecht', 'Follows chess']);
    const rows: { statement: string; questionnaireAttribute?: string }[] = await pod.ask('factRows');
    const attribute = (statement: string) => rows.find((r) => r.statement === statement)?.questionnaireAttribute;
    assert.equal(attribute('Lives in Utrecht'), 'location: neighborhood/area, city, and country (preserve specifics)');
    assert.equal(attribute('Follows chess'), undefined);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('topics written for a fact are saved and mark it done; removed and repeated ones are skipped; bad input saves nothing', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const fact = await pod.ask('plantFact', { statement: 'Follows sailing', status: 'pending', topics: [{ text: 'sailing' }, { text: 'regattas' }] });
    await ok(pod, 'profile.editTopics', { remove: [fact.topicIds[1]] });

    const reply = await ok(pod, 'profile.addTopics', fact.id, ['  Ocean   racing ', 'SAILING', 'regattas', 'ocean racing', 'America\'s Cup']);
    assert.deepEqual(reply.added.map((t: any) => t.text), ['Ocean racing', "America's Cup"]);
    assert.deepEqual(reply.skipped, ['SAILING', 'regattas', 'ocean racing']);
    assert.match(reply.note, /also makes its own topics/, 'a pod with an AI service says so');
    const view = (await profile(pod)).facts[0];
    assert.equal(view.topicsStatus, 'done');
    assert.deepEqual(view.topics.map((t: any) => t.text).sort(), ["America's Cup", 'Ocean racing', 'sailing']);

    for (const [id, texts, code] of [
      [fact.id, Array.from({ length: 13 }, (_, i) => `topic ${i}`), 'bad_topics'],
      [fact.id, ['x'.repeat(81)], 'bad_topics'],
      [fact.id, [], 'bad_topics'],
      ['no-such-fact', ['chess'], 'unknown_fact'],
    ] as const) {
      const bad = await call(pod, 'profile.addTopics', id, texts);
      assert.equal(bad.error?.code, code);
    }
    assert.equal((await profile(pod)).facts[0].topics.length, 3, 'nothing more was saved');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

// --- Reviewing a fact's topics, and where setup stands ---------------------------------------------

const MARK = { reviewRequired: true };
const factOf = async (pod: Pod, statement: string) => (await profile(pod)).facts.find((f: any) => f.statement === statement);

test('a fact saved through addFacts needs review; one saved any other way, or added again, counts as reviewed', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('plantFact', { statement: 'Follows sailing', status: 'done', topics: [{ text: 'sailing' }] });
    const failed = await pod.ask('plantFact', { statement: 'Follows tennis', status: 'error' });
    await ok(pod, 'profile.addFacts', ['Follows chess', 'Follows tennis']);
    const view = await settled(pod);
    const by = (s: string) => view.facts.find((f: any) => f.statement === s);
    assert.equal(by('Follows chess').needsReview, true);
    assert.ok(by('Follows chess').topics.every((t: any) => t.reviewed === false));
    assert.equal(by('Follows sailing').needsReview, false);
    assert.ok(by('Follows sailing').topics.every((t: any) => t.reviewed === true));
    assert.equal(by('Follows tennis').id, failed.id);
    assert.equal(by('Follows tennis').needsReview, false, 'a retried fact gets no mark');
    assert.deepEqual(view.setup, { complete: false, findingTopics: [], toReview: ['Follows chess'], noTopics: [] });
    assert.deepEqual((await ok(pod, 'reading.status')).setup, view.setup, 'status carries it while it is not complete');
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a review after the removes stamps the fact and its topics read reviewed; a topic made later reads unreviewed', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await ok(pod, 'profile.addFacts', ['Follows chess']);
    const fact = (await settled(pod)).facts[0];
    const removed = fact.topics[0];
    const edit = await ok(pod, 'profile.editTopics', { remove: [removed.id], reviewed: [fact.id] });
    assert.deepEqual(edit.results, [{ op: 'remove', index: 0, ok: true, id: removed.id }]);

    const after = await profile(pod);
    assert.ok(Date.parse(after.facts[0].reviewedAt) > 0);
    assert.ok(!after.facts[0].topics.some((t: any) => t.id === removed.id));
    assert.ok(after.facts[0].topics.every((t: any) => t.reviewed === true));
    assert.equal(after.setup.complete, true);
    assert.equal((await ok(pod, 'reading.status')).setup, undefined, 'a complete setup is not in status');

    await new Promise((r) => setTimeout(r, 5));
    await ok(pod, 'profile.addTopics', fact.id, ['Chess olympiad']);
    const later = await profile(pod);
    assert.equal(later.facts[0].topics.find((t: any) => t.text === 'Chess olympiad').reviewed, false);
    assert.deepEqual(later.setup.toReview, ['Follows chess']);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a review of a fact still finding topics, or of an unknown fact, is refused and changes nothing', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    const pending = await pod.ask('plantFact', { statement: 'Follows sailing', status: 'pending', metadata: MARK, topics: [{ text: 'sailing' }] });
    for (const [id, code] of [[pending.id, 'topics_pending'], ['no-such-fact', 'unknown_fact']]) {
      const reply = await call(pod, 'profile.editTopics', { remove: [pending.topicIds[0]], reviewed: [id] });
      assert.equal(reply.error?.code, code);
    }
    const view = await factOf(pod, 'Follows sailing');
    assert.equal(view.topics.length, 1, 'the remove in the refused call did not run');
    assert.equal(view.reviewedAt, undefined);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('setup counts a fact past the first page of 50', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    for (let i = 0; i < 50; i++) await pod.ask('plantFact', { statement: `Interest number ${i}`, status: 'done', topics: [{ text: `topic ${i}` }] });
    // Facts made in one millisecond are listed by their random ids, so the last one is planted only once the clock is past the others.
    const newest = Math.max(...(await pod.ask('factRows')).map((f: any) => Date.parse(f.createdAt)));
    await until(async () => Date.now(), (now) => now > newest, 'the clock to pass the newest fact');
    await pod.ask('plantFact', { statement: 'Follows sailing', status: 'pending', metadata: MARK });
    const first = await profile(pod);
    assert.equal(first.nextOffset, 50);
    assert.ok(!first.facts.some((f: any) => f.statement === 'Follows sailing'));
    assert.deepEqual(first.setup, { complete: false, findingTopics: ['Follows sailing'], toReview: [], noTopics: [] });
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a combination topic made after the review does not reopen setup', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const fact = await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', metadata: MARK, topics: [{ text: 'chess' }] });
    assert.deepEqual((await profile(pod)).setup.toReview, ['Follows chess']);
    await ok(pod, 'profile.editTopics', { reviewed: [fact.id] });
    await new Promise((r) => setTimeout(r, 5));
    await pod.ask('plantTopic', { factId: fact.id, text: 'chess in Utrecht', provenance: 'combo' });
    const view = await profile(pod);
    assert.equal(view.facts[0].topics.length, 2);
    assert.equal(view.setup.complete, true);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('a fact needing review with no topics keeps setup open until it gets topics or is removed', async () => {
  const w = await world();
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    await pod.ask('holdReads', true);
    const empty = await pod.ask('plantFact', { statement: 'Follows chess', status: 'done', metadata: MARK, topics: [] });
    const failed = await pod.ask('plantFact', { statement: 'Follows sailing', status: 'error', metadata: MARK, topics: [{ text: 'sailing', provenance: 'combo' }] });
    assert.deepEqual((await profile(pod)).setup, { complete: false, findingTopics: [], toReview: [], noTopics: ['Follows chess', 'Follows sailing'] });

    await ok(pod, 'profile.addTopics', empty.id, ['Chess']);
    await ok(pod, 'profile.editTopics', { reviewed: [empty.id] });
    await ok(pod, 'profile.removeFacts', [failed.id]);
    assert.deepEqual((await profile(pod)).setup, { complete: true, findingTopics: [], toReview: [], noTopics: [] });
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});

test('in a pod with no AI service a fact saved without topics is not finding topics: it has none until topics are written for it', async () => {
  const w = await world({ config: { ai: undefined } });
  try {
    const pod = startServicesPod(w.home);
    assert.deepEqual(await pod.first, { ready: true });
    const [added] = (await ok(pod, 'profile.addFacts', ['Follows chess'])).added;
    assert.equal((await factOf(pod, 'Follows chess')).topicsStatus, 'pending', 'nothing makes its topics');
    const none = { complete: false, findingTopics: [], toReview: [], noTopics: ['Follows chess'] };
    assert.deepEqual((await profile(pod)).setup, none);
    assert.deepEqual((await ok(pod, 'reading.status')).setup, none);

    await ok(pod, 'profile.addTopics', added.id, ['Chess olympiad']);
    assert.deepEqual((await profile(pod)).setup.toReview, ['Follows chess']);
    await pod.ask('stop');
  } finally {
    await w.close();
  }
});
