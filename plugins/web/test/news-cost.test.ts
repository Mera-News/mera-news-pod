import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allLine, costOf, lighter, type CostView } from '../site/lib/news-cost';

const fresh: CostView = { bytes: 76_391_699, diskBytes: 290_414_108, modelBytes: 135_392_016, dataBytes: 0, state: 'not_downloaded' };

// The table "What the reader sees", every 30 minutes on a Mac, to the letter.
test('20 publications', () => {
  assert.deepEqual(costOf(20, 30, fresh), {
    firstNews: 'about 40 seconds after the program is here',
    firstAll: 'all of it 10 to 25 seconds later',
    eachFetch: 'about 5 seconds, then the computer rests',
    internet: 'about 60 to 180 MB a day',
    disk: 'about 450 MB',
    diskGrows: 'about 100 to 200 MB or more a month',
    memory: 'up to 1.4 GB during first setup',
    fits: null,
    basis: 'Worked out from tests on an Apple M1 Pro with a fast connection. Yours may differ.',
  });
});

test('100 publications', () => {
  const c = costOf(100, 30, fresh);
  assert.equal(c.firstAll, 'all of it 40 to 70 seconds later');
  assert.equal(c.eachFetch, 'about 20 seconds, then the computer rests');
  assert.equal(c.internet, 'about 430 MB to 1.5 GB a day');
  assert.equal(c.disk, 'about 490 MB');
  assert.equal(c.diskGrows, 'about 300 to 800 MB or more a month');
  assert.equal(c.memory, 'up to 1.4 GB during first setup');
});

test('500 publications', () => {
  const c = costOf(500, 30, fresh);
  assert.equal(c.firstAll, 'all of it 3.5 to 6 minutes later');
  assert.equal(c.eachFetch, 'about 2 minutes, then the computer rests');
  assert.equal(c.internet, 'about 2 to 7 GB a day');
  assert.equal(c.disk, 'about 710 MB');
  assert.equal(c.diskGrows, 'about 1.5 to 4 GB or more a month');
  assert.equal(c.memory, 'not measured');
  assert.equal(c.basis, 'Worked out from a test with 100 publications on an Apple M1 Pro. Yours can be far off.');
});

test('all 7,149', () => {
  const c = costOf(7149, 30, fresh);
  assert.equal(c.firstAll, 'all of it 50 minutes or more later');
  assert.equal(c.eachFetch, 'about 25 minutes or more, hardly rests');
  assert.equal(c.internet, 'about 20 to 100 GB a day');
  assert.equal(c.disk, 'about 2 GB');
  assert.equal(c.diskGrows, 'about 20 GB or more a month');
  assert.equal(c.fits, 'A fetch may not finish before the next one is due.');
  assert.equal(costOf(7149, 60, fresh).fits, null);
  assert.equal(costOf(7149, 60, fresh).eachFetch, 'busy for about 25 minutes or more of every hour');
  assert.equal(allLine(7149, 30), 'A fetch takes about 25 minutes or more and downloads 20 to 100 GB a day.');
});

test('the interval menu', () => {
  const internet = (n: number, every: number | null) => costOf(n, every, fresh).internet;
  assert.equal(internet(20, 60), 'about 30 to 110 MB a day');
  assert.equal(internet(100, 60), 'about 220 to 890 MB a day');
  assert.equal(internet(500, 60), 'about 1 to 4.5 GB a day');
  assert.equal(internet(7149, 60), 'about 10 to 65 GB a day');
  assert.equal(internet(7149, 360), 'about 1.5 to 10 GB a day');
  assert.equal(internet(20, null), 'about 1.5 to 4.5 MB each time');
  assert.equal(costOf(20, null, fresh).eachFetch, 'only when you ask');
  assert.equal(internet(40, 30), 'about 140 to 350 MB a day');
  assert.equal(internet(60, 30), 'about 240 to 450 MB a day');
});

test('a second country about doubles the cost, and under 20 it scales down', () => {
  const high = (n: number) => Number(/(\d+) MB a day/.exec(costOf(n, 30, fresh).internet)![1]);
  assert.ok(high(40) / high(20) >= 1.9 && high(40) / high(20) <= 3);
  assert.equal(costOf(10, 30, fresh).internet, 'about 30 to 90 MB a day');
});

test('what is already here changes the first news, and unknown sizes are never guessed', () => {
  assert.equal(costOf(20, 30, { ...fresh, state: 'downloaded', dataBytes: 149_000_000 }).firstNews, 'a few seconds');
  assert.equal(costOf(20, 30, { ...fresh, state: 'downloaded' }).firstNews, 'about 40 seconds');
  assert.equal(costOf(20, 30, { ...fresh, diskBytes: null }).disk, '');
});

test('what makes it lighter, each with its effect', () => {
  assert.deepEqual(lighter({ publications: 20, everyMinutes: 30, country: 'the Netherlands' }, fresh), [{ id: 'mera', label: 'Use the Mera News server', effect: 'nothing to fetch here' }]);
  const all = lighter({ publications: 7149, everyMinutes: 30, country: 'the Netherlands' }, fresh);
  assert.deepEqual(all.map((l) => l.id), ['only20', 'mera', 'ownMachine']);
  assert.deepEqual(all[0], { id: 'only20', label: 'Only 20 from the Netherlands', effect: 'about 60 to 180 MB a day' });
});
