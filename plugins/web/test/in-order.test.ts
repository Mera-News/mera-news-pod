import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inOrder } from '../site/lib/in-order';

test('an older answer never replaces a newer one, and a slow one still shows', () => {
  const order = inOrder();
  order.open('a');
  const [first, second, third] = [order.ask('a')!, order.ask('a')!, order.ask('a')!];
  assert.equal(order.take(second), true);
  assert.equal(order.take(first), false);
  assert.equal(order.take(third), true);
});

test('what was asked for the page before is dropped, and nothing more is asked for it', () => {
  const order = inOrder();
  order.open('a');
  const late = order.ask('a')!;
  order.open('b');
  const now = order.ask('b')!;
  assert.equal(order.take(now), true);
  assert.equal(order.ask('a'), null, 'a reload kept from the old page asks nothing');
  assert.equal(order.take(late), false);
});
