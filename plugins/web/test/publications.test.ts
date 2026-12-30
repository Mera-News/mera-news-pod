import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleServices, signedIn } from './helpers';

const REF = { publisherId: 'p1', name: 'The Harbour Lantern', country: 'GBR' };

test('Publications: each route passes its checked arguments, a bad one reaches no service', async () => {
  const calls: unknown[][] = [];
  const sample = sampleServices();
  const note = (name: keyof typeof sample.publications) => async (...args: any[]) => (calls.push([name, ...args]), (sample.publications[name] as (...a: any[]) => Promise<any>)(...args));
  const { r, get, post } = await signedIn({
    services: sampleServices({
      publications: { mine: note('mine'), find: note('find'), ofCountry: note('ofCountry'), set: note('set'), keep: note('keep'), notYet: note('notYet'), dropCountry: note('dropCountry') },
    }),
  });
  try {
    assert.equal((await get('/api/publications/')).status, 200);
    const sent: [string, object][] = [
      ['find', { text: 'lantern' }],
      ['country', { alpha3: 'NLD', after: 'c1' }],
      ['set', { ...REF, choice: 'hidden', flag: 'x' }],
      ['set', { publisherId: null, name: 'Quay Notes', country: null, choice: 'preferred' }],
      ['keep', { undo: 'undo-1' }],
      ['not-yet', REF],
      ['drop-country', { alpha3: 'NLD' }],
    ];
    for (const [route, body] of sent) assert.equal((await post(`/api/publications/${route}/`, body)).status, 200, route);
    assert.deepEqual(calls, [
      ['mine'],
      ['find', 'lantern'],
      ['ofCountry', 'NLD', 'c1'],
      ['set', REF, 'hidden'],
      ['set', { publisherId: null, name: 'Quay Notes', country: null }, 'preferred'],
      ['keep', 'undo-1'],
      ['notYet', REF],
      ['dropCountry', 'NLD'],
    ]);
    for (const [route, body] of [
      ['country', { alpha3: 'XXX' }],
      ['set', { ...REF, choice: 'muted' }],
      ['set', { ...REF, name: '', choice: 'none' }],
      ['keep', {}],
      ['not-yet', { publisherId: 'a b', name: 'x', country: null }],
      ['drop-country', { alpha3: 'nl' }],
    ] as const) {
      assert.equal((await post(`/api/publications/${route}/`, body)).body.error, 'bad_input', `${route} ${JSON.stringify(body)}`);
    }
    assert.equal(calls.length, 8);
  } finally {
    await r.stop();
  }
});

test('Publications: the pod errors are said in the page’s words', async () => {
  const fail = (code: string) => async (): Promise<never> => Promise.reject(Object.assign(new Error('for an assistant'), { code, next: 'do something' }));
  const { r, post } = await signedIn({ services: sampleServices({ publications: { set: fail('unknown_publication'), dropCountry: fail('write_failed') } }) });
  try {
    const no = await post('/api/publications/set/', { ...REF, choice: 'subscribed' });
    assert.deepEqual([no.body.error, no.body.next], ['unknown_publication', 'Find it by searching its name.']);
    const lost = await post('/api/publications/drop-country/', { alpha3: 'NLD' });
    assert.deepEqual([lost.body.error, lost.body.message], ['write_failed', "Couldn't save that."]);
  } finally {
    await r.stop();
  }
});
