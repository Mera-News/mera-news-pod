import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

const podError = (code: string) => Object.assign(new Error('for an assistant'), { code, next: 'do something' });
const AMSTERDAM = { countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', normalized: 'amsterdam' };
const TOWN_ID = 'place:NL|north holland|amsterdam';

test('Explore: each route passes its checked arguments to the pod', async () => {
  const calls: unknown[][] = [];
  const sample = sampleServices();
  const note = (name: keyof typeof sample.explore) => async (...args: any[]) => (calls.push([name, ...args]), (sample.explore[name] as (...a: any[]) => Promise<any>)(...args));
  const { r, get, post } = await signedIn({
    services: sampleServices({
      explore: { tabs: note('tabs'), add: note('add'), remove: note('remove'), order: note('order'), list: note('list'), findPlaces: note('findPlaces'), findPublications: note('findPublications') },
    }),
  });
  try {
    assert.equal((await get('/api/explore/')).status, 200);
    const sent: [string, object][] = [
      ['add', { kind: 'country', alpha2: 'NL', extra: 1 }],
      ['add', { kind: 'place', place: AMSTERDAM, setup: true }],
      ['add', { kind: 'publication', publisherId: 'p1', name: 'Paper', country: null, star: true }],
      ['remove', { side: 'places', id: TOWN_ID }],
      ['order', { side: 'places', ids: ['world', TOWN_ID] }],
      ['list', { id: TOWN_ID, sort: 'latest' }],
      ['find-place', { text: 'Amst' }],
      ['find-publication', { text: '' }],
    ];
    for (const [route, body] of sent) assert.equal((await post(`/api/explore/${route}/`, body)).status, 200, route);
    assert.deepEqual(calls, [
      ['tabs'],
      ['add', { kind: 'country', alpha2: 'NL' }, {}],
      ['add', { kind: 'place', place: AMSTERDAM }, { setup: true }],
      ['add', { kind: 'publication', publisherId: 'p1', name: 'Paper', country: null, star: true }, {}],
      ['remove', 'places', TOWN_ID],
      ['order', 'places', ['world', TOWN_ID]],
      ['list', { id: TOWN_ID, sort: 'latest', after: null }],
      ['findPlaces', 'Amst'],
      ['findPublications', ''],
    ]);
  } finally {
    await r.stop();
  }
});

test('Explore: a bad request reaches no service, and a refusal or a log never holds a town', async () => {
  const fail = async (): Promise<never> => {
    throw podError('not_found');
  };
  const { r, post } = await signedIn({ services: sampleServices({ explore: { remove: fail, list: fail, findPlaces: async () => Promise.reject(podError('search_failed')) } }) });
  try {
    const replies = [];
    for (const [route, body] of [
      ['add', { kind: 'town', place: AMSTERDAM }],
      ['add', { kind: 'place', place: { ...AMSTERDAM, countryCode: 'ZZ' } }],
      ['add', { kind: 'place', place: { ...AMSTERDAM, city: 'Amsterdam'.repeat(20) } }],
      ['add', { kind: 'publication', publisherId: 'a b', name: 'Paper', country: null }],
      ['remove', { side: 'towns', id: TOWN_ID }],
      ['order', { side: 'places', ids: 'world' }],
      ['list', { id: TOWN_ID, sort: 'oldest' }],
      ['find-place', { text: 'x'.repeat(81) }],
    ] as const) {
      const res = await post(`/api/explore/${route}/`, body);
      assert.deepEqual([res.status, res.body.error], [400, 'bad_input'], `${route} ${JSON.stringify(body)}`);
      replies.push(res.body);
    }
    const gone = await post('/api/explore/remove/', { side: 'places', id: TOWN_ID });
    assert.deepEqual([gone.body.error, gone.body.message], ['not_found', 'That tab is not there any more.']);
    const failed = await post('/api/explore/find-place/', { text: 'Amsterdam' });
    assert.deepEqual([failed.body.error, failed.body.message, failed.body.next], ['search_failed', 'Search is unavailable right now.', 'Try again.']);
    assert.doesNotMatch(JSON.stringify([...replies, gone.body, failed.body]) + r.logs.join('\n'), /amsterdam|north holland/i);
  } finally {
    await r.stop();
  }
});
