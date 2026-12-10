import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX, samePlace, push, pop, withoutRoot } from '../public/jumps.js';

const at = (root, path, index, offset = 0) => ({ root, path, place: index === null ? null : { index, offset } });

test('the same block of the same note is the same place, a few pixels apart or not', () => {
  assert.equal(samePlace(at('a', 'one.md', 3, 10), at('a', 'one.md', 3, 12)), true);
  assert.equal(samePlace(at('a', 'one.md', 3, 10), at('a', 'one.md', 3, 40)), false);
  assert.equal(samePlace(at('a', 'one.md', 3), at('a', 'one.md', 4)), false);
});

test('another note or another source is another place', () => {
  assert.equal(samePlace(at('a', 'one.md', 3), at('a', 'two.md', 3)), false);
  assert.equal(samePlace(at('a', 'one.md', 3), at('b', 'one.md', 3)), false);
});

test('the top of a note equals only the top', () => {
  assert.equal(samePlace(at('a', 'one.md', null), at('a', 'one.md', null)), true);
  assert.equal(samePlace(at('a', 'one.md', null), { root: 'a', path: 'one.md' }), true);
  assert.equal(samePlace(at('a', 'one.md', null), at('a', 'one.md', 0)), false);
});

test('nothing is no place', () => {
  assert.equal(samePlace(null, at('a', 'one.md', 1)), false);
  assert.equal(samePlace(at('a', 'one.md', 1), undefined), false);
});

test('a step goes on top and comes off first', () => {
  let stack = push([], at('a', 'one.md', 1));
  stack = push(stack, at('a', 'one.md', 9));
  stack = push(stack, at('a', 'two.md', null));
  let step;
  ({ step, rest: stack } = pop(stack));
  assert.deepEqual(step, at('a', 'two.md', null));
  ({ step, rest: stack } = pop(stack));
  assert.deepEqual(step, at('a', 'one.md', 9));
  assert.deepEqual(stack, [at('a', 'one.md', 1)]);
});

test('the same place is not kept twice in a row', () => {
  const stack = push([at('a', 'one.md', 1, 10)], at('a', 'one.md', 1, 11));
  assert.equal(stack.length, 1);
});

test('a step keeps a note and a place, nothing else', () => {
  const [step] = push([], { root: 'a', path: 'one.md', place: undefined, extra: 1 });
  assert.deepEqual(step, { root: 'a', path: 'one.md', place: null });
});

test('the stack is cut to MAX, the oldest dropped', () => {
  let stack = [];
  for (let i = 0; i < MAX + 5; i += 1) stack = push(stack, at('a', 'one.md', i));
  assert.equal(stack.length, MAX);
  assert.equal(stack[0].place.index, 5);
  assert.equal(stack.at(-1).place.index, MAX + 4);
});

test('an empty stack gives no step', () => {
  assert.deepEqual(pop([]), { step: undefined, rest: [] });
});

test('the steps of a removed source leave', () => {
  const stack = [at('a', 'one.md', 1), at('b', 'one.md', 2), at('a', 'two.md', 3)];
  assert.deepEqual(withoutRoot(stack, 'a'), [at('b', 'one.md', 2)]);
});
