import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX, clean, identify, apply, toggle } from '../public/checks.js';

const box = (text, checked = false) => ({ text, checked });
const note = [box('Read the paper'), box('Watch lecture 3', true), box('Do the quiz')];

test('with no reminders every box shows what the file says', () => {
  assert.deepEqual(apply(note, []), { shown: [false, true, false], list: [] });
});

test('a tick in the reader is kept and shown', () => {
  const list = toggle(note, [], 0);
  assert.deepEqual(list, [{ text: 'Readthepaper', nth: 0, checked: true }]);
  assert.deepEqual(apply(note, list).shown, [true, true, false]);
});

test('a box checked in the file can be unticked in the reader', () => {
  const list = toggle(note, [], 1);
  assert.deepEqual(list, [{ text: 'Watchlecture3', nth: 0, checked: false }]);
  assert.deepEqual(apply(note, list).shown, [false, false, false]);
});

test('a second click goes back to the file and keeps nothing', () => {
  assert.deepEqual(toggle(note, toggle(note, [], 0), 0), []);
  assert.deepEqual(toggle(note, toggle(note, [], 1), 1), []);
});

test('once the file agrees, the reminder is dropped', () => {
  const list = toggle(note, toggle(note, [], 0), 1);
  const edited = [box('Read the paper', true), box('Watch lecture 3', false), box('Do the quiz')];
  assert.deepEqual(apply(edited, list), { shown: [true, false, false], list: [] });
});

test('a reminder stays while the file differs, whatever else changed', () => {
  const list = toggle(note, [], 2);
  const edited = [box('A new first item'), box('Do  the\n quiz'), box('Read the paper', true)];
  assert.deepEqual(apply(edited, list), { shown: [false, true, true], list });
});

test('a reminder whose item is gone is dropped', () => {
  const list = toggle(note, [], 0);
  assert.deepEqual(apply([box('Read the papers'), box('Do the quiz')], list), { shown: [false, false], list: [] });
});

test('items with the same text are told apart by their number', () => {
  const twins = [box('Review'), box('Review'), box('Review', true)];
  assert.deepEqual(identify(twins).map((item) => item.nth), [0, 1, 2]);
  const list = toggle(twins, [], 1);
  assert.deepEqual(apply(twins, list).shown, [false, true, true]);
  assert.deepEqual(toggle(twins, list, 0).length, 2);
});

test('toggle does not change the list it was given, and ignores a box that is not there', () => {
  const before = toggle(note, [], 0);
  const copy = structuredClone(before);
  toggle(note, before, 2);
  assert.deepEqual(before, copy);
  assert.deepEqual(toggle(note, before, 7), before);
});

test('clean keeps only well-formed reminders, once each', () => {
  const good = { text: 'a', nth: 0, checked: true };
  const list = [good, { ...good, checked: false }, null, 'x', { text: 1, nth: 0, checked: true }, { text: 'b', nth: -1, checked: true },
    { text: 'b', nth: 0.5, checked: true }, { text: 'b', nth: 0, checked: 'yes' }, { text: 'c', nth: 2, checked: false, extra: 1 }];
  assert.deepEqual(clean(list), [good, { text: 'c', nth: 2, checked: false }]);
  assert.deepEqual(clean('nonsense'), []);
  assert.deepEqual(clean(null), []);
});

test('no more than MAX reminders are kept', () => {
  const many = Array.from({ length: MAX + 3 }, (_, i) => ({ text: `t${i}`, nth: 0, checked: true }));
  assert.equal(clean(many).length, MAX);
});
