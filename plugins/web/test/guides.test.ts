import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import * as React from 'react';
import { Icon } from '../site/components/ui/icon';
import { GUIDES, getGuide, keysOf } from '../site/lib/guides/chapters';
import { menuModel } from '../site/lib/guides/menu';
import type { Placeholder } from '../site/lib/guides/types';
import { t } from '../site/lib/i18n';
import words from '../site/locales/web/guides.json';

// tsx compiles the site's own files with the classic JSX runtime: they look for React by name.
(globalThis as { React?: typeof React }).React = React;
const SITE = path.join(__dirname, '..', 'site');
// The buttons and hints of the guides themselves.
const CHROME = ['menuTitle', 'menuSubtitle', 'sectionBasic', 'sectionAdvanced', 'progress', 'advancedLockedTitle', 'advancedLockedBody', 'slideCount', 'completedBadge', 'empty', 'close', 'skip', 'back', 'next', 'done', 'continueAnyway', 'slideProgress', 'hintReveal', 'hintRevealSome', 'hintChoose', 'hintSort', 'hintSortPick', 'hintBeforeAfter', 'beforeLabel', 'afterLabel', 'sortDone'].map((k) => `tutorials.${k}`);
const used = [...CHROME, ...GUIDES.flatMap(keysOf)];

test('every word of every guide exists and is true of a computer', () => {
  for (const key of used) {
    const value = t(key, { count: 2 });
    assert.doesNotMatch(value, /\b(tap(s|ped|ping)?|click(s|ed|ing)?|phones?|device)\b|pull down|\u2014/i, `${key}: ${value}`);
  }
});

test('the site has no guide words that no guide shows', () => {
  const leaves = (tree: object, prefix = ''): string[] => Object.entries(tree).flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : leaves(v as object, `${prefix}${k}.`)));
  const shown = new Set(used.flatMap((k) => [k, `${k}_one`, `${k}_other`]));
  assert.deepEqual(leaves(words).filter((k) => !shown.has(k)), []);
});

test('every id a page links to is a guide', () => {
  const files = ['app', 'components', 'lib'].flatMap((dir) => readdirSync(path.join(SITE, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(SITE, dir, f)));
  const linked = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(?:guide: '|[?&]guide=)([a-z-]+)/g)].map((m) => m[1]!));
  for (const id of ['following', 'library', 'facts', 'article', ...linked]) assert.ok(getGuide(id), `no guide "${id}"`);
  assert.equal(getGuide('protocol'), undefined);
  assert.equal(getGuide(null), undefined);
});

test('eleven guides, and the three harder ones open after three basic ones', () => {
  assert.equal(GUIDES.length, 11);
  const none = menuModel(new Set());
  assert.deepEqual([none.sections.length, none.done, none.total, none.remaining], [1, 0, 11, 3]);
  assert.equal(none.sections[0]!.guides.length, 8);
  // An advanced guide read through a link does not open the others.
  assert.equal(menuModel(new Set(['chat', 'facts', 'feed'])).remaining, 1);
  const open = menuModel(new Set(['welcome', 'facts', 'feed', 'no-such']));
  assert.deepEqual([open.sections.length, open.done, open.remaining], [2, 3, 0]);
});

test('every icon a guide names is drawn', () => {
  // An unknown name falls back to a plain circle.
  const glyph = (name: string) => (Icon({ name }) as React.ReactElement).type;
  const named = (p: Placeholder) => ('name' in p ? [p.name] : []);
  for (const guide of GUIDES) {
    const names = guide.slides.flatMap((s) => {
      const i = s.interaction;
      return [...named(s.visual), ...(i?.kind === 'tap-to-reveal' ? i.targets.map((x) => x.icon) : []), ...(i?.kind === 'sort' ? i.buckets.map((x) => x.icon) : [])];
    });
    for (const name of [guide.icon, ...names]) assert.notEqual(glyph(name), glyph('no-such-icon'), `no icon "${name}"`);
  }
});
