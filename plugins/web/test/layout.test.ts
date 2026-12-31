import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { columnsFor, visibleLevels } from '../site/components/shell/panes';
import { APPEARANCE_SCRIPT } from '../site/lib/appearance';
import { layoutFor } from '../site/lib/layout';

const at = (width: number, chat = false, setup = false) => {
  const l = layoutFor(width, { chat, setup });
  return `${l.panes} ${l.rail} ${l.docked}${l.phone ? ' phone' : ''}`;
};

test('the pane count follows the free area at each window of the table, with and without the chat', () => {
  assert.deepEqual(
    [1920, 1600, 1440, 1280, 1024, 768, 767, 390].map((w) => at(w)),
    ['3 wide null', '3 wide null', '3 narrow null', '3 narrow null', '2 narrow null', '1 narrow null', '2 none null phone', '1 none null phone'],
  );
  assert.deepEqual(
    [1920, 1440, 1280, 1024, 768, 390].map((w) => at(w, true)),
    ['3 wide chat', '2 narrow chat', '2 narrow chat', '1 narrow chat', '1 narrow null', '1 none null phone'],
  );
});

test('in setup the card takes its column from 1024 and at most two panes show', () => {
  assert.deepEqual(
    [1920, 1440, 1280, 1024, 768].map((w) => at(w, false, true)),
    ['2 wide setup', '2 narrow setup', '2 narrow setup', '1 narrow setup', '1 narrow null'],
  );
});

test('the last panes up to the deepest open level are drawn, for every depth', () => {
  const full = [false, false, false];
  assert.deepEqual([0, 1, 2].map((d) => visibleLevels(full, d, 1)), [[0], [1], [2]]);
  assert.deepEqual([0, 1, 2].map((d) => visibleLevels(full, d, 2)), [[0, 1], [0, 1], [1, 2]]);
  assert.deepEqual([0, 1, 2].map((d) => visibleLevels(full, d, 3)), [[0, 1, 2], [0, 1, 2], [0, 1, 2]]);
});

test('an empty level is not drawn, and the one before it takes its room', () => {
  assert.deepEqual(visibleLevels([false, false, true], 0, 3), [0, 1]);
  assert.deepEqual(visibleLevels([false, false, true], 2, 2), [0, 1]);
  assert.deepEqual(visibleLevels([false, true, true], 0, 3), [0]);
  assert.deepEqual(visibleLevels([false, true], 1, 1), [0]);
  assert.equal(columnsFor('settings', [1], 1), 'minmax(0,1fr)');
  assert.equal(columnsFor('settings', [0, 1], 2), '280px minmax(0,1fr)');
  // A list and its own page, the menu out of sight: 280 px would squeeze the list.
  assert.equal(columnsFor('settings', [1, 2], 2), columnsFor('default', [1, 2], 2));
  // Explore's list keeps its width when the third pane has nothing to show.
  assert.equal(columnsFor('explore', [0, 1], 3).split(' ')[0], columnsFor('explore', [0, 1, 2], 3).split(' ')[0]);
  assert.deepEqual([[0, 1], [0, 1, 2]].map((shown) => columnsFor('menu', shown, 3).split(' ')[0]), ['200px', '200px']);
});

test('before first paint the page is dark unless the reader chose, and stands still when asked', () => {
  const head = (stored: Record<string, string>, lightComputer = false, reduced = false) => {
    const root = { dataset: {} as Record<string, string>, style: { fontSize: '' } };
    const media = (q: string) => ({ matches: q.includes('light') ? lightComputer : reduced, addEventListener: () => {} });
    runInNewContext(APPEARANCE_SCRIPT, { document: { documentElement: root }, localStorage: { getItem: (k: string) => stored[k] ?? null }, matchMedia: media, addEventListener: () => {} });
    return [root.dataset.theme, root.dataset.motion, root.style.fontSize];
  };
  assert.deepEqual(head({}, true), ['dark', undefined, '']);
  assert.deepEqual(head({ 'mera-news-appearance': 'system' }, true), ['light', undefined, '']);
  assert.deepEqual(head({ 'mera-news-appearance': 'light', 'mera-lite': '1', 'mera-text-size': 'larger' }), ['light', 'off', '130%']);
  assert.deepEqual(head({}, false, true), ['dark', 'off', '']);
});

test('no effect returns a scroll: newer browsers answer it with a promise, and React calls that as a clean-up', () => {
  const site = path.join(__dirname, '../site');
  for (const dir of ['app', 'components', 'lib'])
    for (const name of fs.readdirSync(path.join(site, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)))
      assert.doesNotMatch(fs.readFileSync(path.join(site, dir, name), 'utf8'), /Effect\(\(\) => (?!void\b)[^{\n]*\.scroll(To|By|IntoView)\(/, name);
});

test('a pane keeps its room under a bar of its own wherever the Mera button stands', () => {
  const source = (file: string) => fs.readFileSync(path.join(__dirname, '..', 'site', 'components', file), 'utf8');
  assert.match(source('chat/button.tsx'), /data-mera/);
  // The room is given up for a bar only on a page with no Mera button, or the button covers the bar's own.
  const classes = source('shell/panes.tsx').match(/[^\s"']*has-data-bar:pb-[^\s"']+/g)!;
  assert.deepEqual(classes.map((c) => c.split('has-data-bar')[0]), ['[main:not(:has([data-mera]))_&]:', '[main:not(:has([data-mera]))_&]:max-md:']);
});
