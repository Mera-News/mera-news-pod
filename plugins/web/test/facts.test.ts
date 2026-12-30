import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { PodServices, PodStatus } from 'mera-news-pod/plugin-api';
import { samples } from './fixtures/replies';
import { sampleServices, signedIn as start, STATUS, type Running } from './helpers';

const signedIn = (services: Partial<PodServices>, before?: (dataDir: string) => void) => start({ services, before });
const withMcp = (dataDir: string) => fs.mkdirSync(path.join(dataDir, '..', 'mcp'), { recursive: true });

async function using<T>(r: Running, fn: () => Promise<T>) {
  try {
    return await fn();
  } finally {
    await r.stop();
  }
}

test('adding a fact sends it as the person confirmed it and answers what happened, never more', async () => {
  const sent: string[][] = [];
  const answers: Record<string, Awaited<ReturnType<PodServices['profile']['addFacts']>>> = {
    'Lives in Utrecht': { added: [{ id: '1', statement: 'Lives in Utrecht' }], already: [], refused: [], localCoverageWeaker: true },
    'Works as a nurse': { added: [], already: [{ id: '2', statement: 'Works as a nurse' }], refused: [] },
    'Lives in Delft': { added: [], already: [], refused: [{ statement: 'Lives in Delft', code: 'conflict', conflictsWith: { id: '1', statement: 'Lives in Utrecht' }, next: 'call remove_facts' }] },
    'Follows chess': { added: [{ id: '3', statement: 'Follows chess', retried: true }], already: [], refused: [] },
  };
  const { r, post } = await signedIn({ profile: { addFacts: async (s: string[]) => (sent.push(s), answers[s[0]]) } as unknown as PodServices['profile'] });
  await using(r, async () => {
    assert.deepEqual((await post('/api/facts/', { statement: '  Lives \n in   Utrecht ' })).body, { result: 'added', localCoverageWeaker: true });
    assert.deepEqual(sent[0], ['Lives in Utrecht']);
    assert.deepEqual((await post('/api/facts/', { statement: 'Works as a nurse' })).body, { result: 'already' });
    assert.deepEqual((await post('/api/facts/', { statement: 'Lives in Delft' })).body, { result: 'conflict', conflictsWith: 'Lives in Utrecht' });
    assert.deepEqual((await post('/api/facts/', { statement: 'Follows chess' })).body, { result: 'retried' });
    for (const statement of ['', '   ', 'x'.repeat(301), 42, undefined]) {
      const res = await post('/api/facts/', { statement });
      assert.equal(res.status, 400, String(statement));
      assert.equal(res.body.error, 'bad_input');
      assert.ok(res.body.next);
    }
    assert.equal(sent.length, 4, 'a refused fact never reaches the pod');
  });
});

test('removing a fact answers only whether it went, without the fact or its topics', async () => {
  const { r, post } = await signedIn({
    profile: { removeFacts: async (ids: string[]) => ({ removed: ids.filter((i) => i === 'a').map((id) => ({ id, statement: 'Lives in Utrecht', topics: ['Utrecht news'] })), notFound: ids.filter((i) => i !== 'a') }) } as unknown as PodServices['profile'],
  });
  await using(r, async () => {
    const gone = await post('/api/facts/remove/', { id: 'a' });
    assert.deepEqual(gone.body, { removed: true });
    assert.deepEqual((await post('/api/facts/remove/', { id: 'zz' })).body, { removed: false });
    assert.equal((await post('/api/facts/remove/', { id: '../x' })).status, 400);
  });
});

test('saving a fact removes the topics turned down and records the review; the rest stay', async () => {
  const edits: unknown[] = [];
  let pending = false;
  const { r, post } = await signedIn({
    profile: {
      editTopics: async (e) => {
        edits.push(e);
        if (pending) throw Object.assign(new Error('Topics for this fact are still being made.'), { code: 'topics_pending', next: 'wait until its topics are ready, then review them' });
        return { results: (e.remove ?? []).map((id, index) => ({ op: 'remove' as const, index, ok: id !== 'gone', id })) };
      },
    } as PodServices['profile'],
  });
  await using(r, async () => {
    assert.deepEqual((await post('/api/topics/', { factId: 'a', remove: ['t1', 'gone'] })).body, { saved: true, notRemoved: 1 });
    assert.deepEqual((await post('/api/topics/', { factId: 'a', remove: [] })).body, { saved: true, notRemoved: 0 });
    assert.deepEqual(edits, [
      { remove: ['t1', 'gone'], reviewed: ['a'] },
      { remove: [], reviewed: ['a'] },
    ]);
    pending = true;
    const refused = await post('/api/topics/', { factId: 'a', remove: [] });
    assert.equal(refused.status, 400);
    // In the page's words, not the assistant's.
    assert.deepEqual(refused.body, { error: 'topics_pending', message: 'Topics for this fact are still being made.', next: 'Wait until they appear here, then save.' });
    for (const body of [{ factId: 'a' }, { factId: 'a', remove: [1] }, { factId: '', remove: [] }, { factId: 'a', remove: Array(101).fill('t') }]) {
      assert.equal((await post('/api/topics/', body)).status, 400, JSON.stringify(body).slice(0, 60));
    }
    assert.equal(edits.length, 3);
  });
});

test('a change to the facts or their topics refreshes the session hint the assistant reads, with counts only', async () => {
  let facts = 0;
  let toReview: string[] = [];
  const status = async () => ({ ...STATUS, counts: { ...STATUS.counts, facts }, ...(toReview.length ? { setup: { complete: false, findingTopics: [], toReview, noTopics: [] } } : {}) }) as PodStatus;
  const services = {
    reading: { status } as unknown as PodServices['reading'],
    profile: {
      addFacts: async () => ((facts = 1), (toReview = ['Lives in Utrecht']), { added: [{ id: '1', statement: 'Lives in Utrecht' }], already: [], refused: [] }),
      editTopics: async () => ((toReview = []), { results: [] }),
      removeFacts: async () => ((facts = 0), { removed: ['1'], notFound: [] }),
    } as unknown as PodServices['profile'],
  };
  const { r, post } = await signedIn(services, withMcp);
  await using(r, async () => {
    const hint = () => JSON.parse(fs.readFileSync(path.join(r.dataDir, '..', 'mcp', 'hint.json'), 'utf8'));
    await post('/api/facts/', { statement: 'Lives in Utrecht' });
    assert.deepEqual(hint(), { facts: 1, toReview: 1, findingTopics: 0, noTopics: 0 });
    assert.doesNotMatch(fs.readFileSync(path.join(r.dataDir, '..', 'mcp', 'hint.json'), 'utf8'), /Utrecht/);
    await post('/api/topics/', { factId: '1', remove: [] });
    assert.deepEqual(hint(), { facts: 1, toReview: 0, findingTopics: 0, noTopics: 0 });
    await post('/api/facts/remove/', { id: '1' });
    assert.deepEqual(hint(), { facts: 0, toReview: 0, findingTopics: 0, noTopics: 0 });
  });
});

const podError = (code: string) => Object.assign(new Error('Mentions SECRET TYPED'), { code, next: 'call something' });

/** Facts and onboarding that note what they were asked. */
function fake() {
  const calls: unknown[][] = [];
  const { get, post } = samples();
  const rec = <T>(name: string, reply: T) => async (...args: unknown[]) => (calls.push([name, ...args]), reply);
  const services = sampleServices({
    facts: { cards: rec('cards', get['/api/facts/']), page: rec('page', get['/api/fact/']), topicArticles: rec('topicArticles', get['/api/fact/topic/']), edit: rec('edit', post['/api/fact/edit/']) },
    onboarding: { factCard: rec('factCard', post['/api/fact/read/']), addFact: rec('addFact', post['/api/fact/add/']) },
  });
  return { services, calls };
}

test('each fact route calls the pod with checked arguments', async () => {
  const { services, calls } = fake();
  const { r, get, post } = await signedIn(services);
  await using(r, async () => {
    const cases: [string, unknown, unknown[]][] = [
      ['/api/facts/', undefined, ['cards']],
      ['/api/fact/?id=f1', undefined, ['page', 'f1', 'priority']],
      ['/api/fact/?id=f1&sort=newest', undefined, ['page', 'f1', 'newest']],
      ['/api/fact/topic/?id=f1&topic=t1', undefined, ['topicArticles', 'f1', 't1']],
      ['/api/fact/read/', { text: '  run \n marathons ' }, ['factCard', 'run marathons']],
      ['/api/fact/add/', { card: 'c1', option: 0, mode: 'keep-both' }, ['addFact', 'c1', 0, 'keep-both', {}]],
      ['/api/fact/add/', { card: 'c1', option: 1, mode: 'replace-or-add', startsAt: null, endsAt: '2031-05-20' }, ['addFact', 'c1', 1, 'replace-or-add', { startsAt: null, endsAt: '2031-05-20' }]],
      ...[
        { topicsAuto: false },
        { addTopic: 'endgames' },
        { showLess: 'cheating' },
        { undoShowLess: 'd:1' },
        { level: 'high' },
        { startsAt: '2031-05-10' },
        { endsAt: null },
        { addPlace: 'NLD' },
        { removePlace: 'North America' },
        { anywhere: true },
      ].map((change): [string, unknown, unknown[]] => ['/api/fact/edit/', { id: 'f1', change }, ['edit', 'f1', change]]),
    ];
    for (const [p, body, expected] of cases) {
      calls.length = 0;
      const res = body === undefined ? await get(p) : await post(p, body as object);
      assert.deepEqual([res.status, p], [200, p], JSON.stringify(body));
      assert.deepEqual(calls, [expected], p);
    }
  });
});

test('bad fact input answers 400 and asks the pod nothing', async () => {
  const { services, calls } = fake();
  const { r, get, post } = await signedIn(services);
  await using(r, async () => {
    for (const p of ['/api/fact/', '/api/fact/?id=a/b', '/api/fact/?id=f1&sort=oldest', '/api/fact/topic/?id=f1']) assert.deepEqual([(await get(p)).status, p], [400, p]);
    const bodies: [string, object][] = [
      ['/api/fact/read/', { text: 'a' }],
      ['/api/fact/read/', { text: 'x'.repeat(301) }],
      ['/api/fact/add/', { card: 'c1', option: -1, mode: 'keep-both' }],
      ['/api/fact/add/', { card: 'c1', option: 0, mode: 'both' }],
      ['/api/fact/add/', { card: 'c1', option: 0, mode: 'keep-both', endsAt: 'soon' }],
      ...[{}, { level: 'urgent' }, { level: 'low', anywhere: true }, { topicsAuto: 'yes' }, { addTopic: 'x'.repeat(81) }, { addPlace: 'nl' }, { anywhere: false }, { constructor: 1 }, { startsAt: 5 }].map(
        (change): [string, object] => ['/api/fact/edit/', { id: 'f1', change }],
      ),
      ['/api/fact/edit/', { change: { level: 'low' } }],
    ];
    for (const [p, b] of bodies) assert.deepEqual([(await post(p, b)).status, p, JSON.stringify(b)], [400, p, JSON.stringify(b)]);
    assert.deepEqual(calls, []);
  });
});

test('a fact error is said in the page words, and nothing typed reaches the log', async () => {
  const fail = async (): Promise<never> => Promise.reject(podError('bad_day'));
  const { r, post } = await signedIn(sampleServices({ facts: { edit: fail }, onboarding: { factCard: async () => Promise.reject(podError('write_failed')) } }));
  await using(r, async () => {
    const day = await post('/api/fact/edit/', { id: 'f1', change: { endsAt: '2020-01-01' } });
    assert.deepEqual([day.status, day.body], [400, { error: 'bad_day', message: 'Pick a later day.', next: 'Choose today or a day after it.' }]);
    assert.equal((await post('/api/fact/read/', { text: 'SECRET TYPED' })).body.error, 'write_failed');
    assert.doesNotMatch(r.logs.join('\n'), /SECRET|TYPED/);
  });
});
