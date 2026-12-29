import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { awaitFirstStories, firstReadPending, type ReadState } from '../site/lib/first-read';

const read = (lastIngestAt: string | null, feeds: string[], model = 'ready'): ReadState => ({ feeds: feeds.map((status) => ({ status })), status: { lastIngestAt, model: { state: model } } });
const AT = '2026-12-29T10:00:00.000Z';
const fetching = read(null, ['not_fetched']);
const done = read(AT, ['ok']);

test('the first read is pending until every source was fetched and a fetch finished', () => {
  assert.ok(firstReadPending(fetching));
  assert.ok(firstReadPending(read(null, ['ok'], 'downloading')));
  assert.ok(firstReadPending(read(AT, ['ok', 'not_fetched'])), 'a run that finished before the sources were added does not count');
  assert.ok(!firstReadPending(done));
  assert.ok(!firstReadPending(read(AT, ['failed'])));
  assert.ok(!firstReadPending(read(null, [])), 'no sources, nothing to wait for');
  assert.ok(!firstReadPending(read(null, ['not_fetched'], 'failed')), 'a model that did not load finishes no read');
});

/** Answers in turn (the last one for good), and a page that can be hidden. */
function waiting(answers: [ReadState | Error, stories: boolean][], shown = false) {
  const page = Object.assign(new EventTarget(), { hidden: false }) as unknown as Document & { hidden: boolean };
  const seen: string[] = [];
  let asked = 0;
  let now = answers[0]!;
  const stop = awaitFirstStories({
    async sources() {
      now = answers[Math.min(asked++, answers.length - 1)]!;
      if (now[0] instanceof Error) throw now[0];
      return now[0];
    },
    list: async () => (now[1] ? () => void seen.push('stories') : null),
    onState: (reading) => void seen.push(reading ? 'reading' : 'empty'),
    shown,
    page,
    every: 1,
  });
  const hide = (hidden: boolean) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return { seen, asked: () => asked, hide, stop };
}

test('an empty list is asked for again until the stories arrive, and once more when the read is over', async () => {
  const w = waiting([[fetching, false], [fetching, true], [fetching, true], [fetching, true], [done, true]]);
  await sleep(80);
  assert.deepEqual(w.seen, ['reading', 'reading', 'stories', 'reading', 'reading', 'stories', 'empty']);
  assert.equal(w.asked(), 5);
});

test('a list that already has stories is asked for once more, when the read is over', async () => {
  const w = waiting([[fetching, true], [fetching, true], [done, true]], true);
  await sleep(60);
  assert.deepEqual(w.seen, ['reading', 'reading', 'stories', 'empty']);
  assert.equal(w.asked(), 3);
});

test('a finished read that brought nothing says so and stops', async () => {
  const w = waiting([[fetching, false], [done, false]]);
  await sleep(60);
  assert.deepEqual(w.seen, ['reading', 'empty']);
  assert.equal(w.asked(), 2);
});

test('a hidden page asks nothing, and asks again when it is shown', async () => {
  const w = waiting([[fetching, false]]);
  await sleep(10);
  w.hide(true);
  await sleep(10);
  const before = w.asked();
  await sleep(40);
  assert.equal(w.asked(), before);
  w.hide(false);
  await sleep(40);
  assert.ok(w.asked() > before);
  w.stop();
});

test('leaving the page stops the asking', async () => {
  const w = waiting([[fetching, false]]);
  await sleep(10);
  w.stop();
  const before = w.asked();
  await sleep(40);
  assert.equal(w.asked(), before);
});

test('a store that does not answer is asked again, and after a few tries the list reads as empty', async () => {
  const w = waiting([[new Error('down'), false]]);
  await sleep(60);
  assert.deepEqual(w.seen, ['empty']);
  assert.ok(w.asked() > 3);
  w.stop();
});
