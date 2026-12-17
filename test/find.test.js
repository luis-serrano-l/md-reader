import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMatches, firstMarked, fold } from '../public/find.js';

const spots = (blocks, query) =>
  findMatches(blocks, query).map((m) => [m.block, m.start.node, m.start.offset, m.end.node, m.end.offset]);

test('finds a string whatever its case', () => {
  assert.deepEqual(spots([['The Scheduler runs. the end']], 'the'), [[0, 0, 0, 0, 3], [0, 0, 20, 0, 23]]);
  assert.deepEqual(spots([['abc']], 'ABC'), [[0, 0, 0, 0, 3]]);
});

test('a match may run over several text nodes of one block', () => {
  assert.deepEqual(spots([['run ', 'queue', ' length']], 'n queue l'), [[0, 0, 2, 2, 2]]);
  // It starts in the node that holds its first character and ends where its last one is.
  assert.deepEqual(spots([['ab', 'cd']], 'cd'), [[0, 1, 0, 1, 2]]);
  assert.deepEqual(spots([['ab', 'cd']], 'ab'), [[0, 0, 0, 0, 2]]);
  assert.deepEqual(spots([['ab', '', 'cd']], 'bc'), [[0, 0, 1, 2, 1]]);
});

test('a match never runs over two blocks', () => {
  assert.deepEqual(spots([['ab'], ['cd']], 'bc'), []);
  assert.deepEqual(spots([['ab'], ['ab']], 'ab'), [[0, 0, 0, 0, 2], [1, 0, 0, 0, 2]]);
});

test('matches do not overlap', () => {
  assert.deepEqual(spots([['aaaa']], 'aa'), [[0, 0, 0, 0, 2], [0, 0, 2, 0, 4]]);
});

test('an empty query finds nothing', () => {
  assert.deepEqual(findMatches([['abc']], ''), []);
  assert.deepEqual(findMatches([['a b c']], '  '), []);
  assert.deepEqual(findMatches([['abc']], undefined), []);
  assert.deepEqual(findMatches([], 'a'), []);
});

test('a line break in the note counts as a space', () => {
  assert.deepEqual(spots([['run\nqueue']], 'run queue'), [[0, 0, 0, 0, 9]]);
});

test('positions hold after a letter whose lower case is longer', () => {
  assert.equal(fold('İx').length, 2);
  assert.deepEqual(spots([['İstanbul Is here']], 'is'), [[0, 0, 9, 0, 11]]);
});

test('characters of a regular expression are plain text', () => {
  assert.deepEqual(spots([['a.c abc (x)']], 'a.c'), [[0, 0, 0, 0, 3]]);
  assert.deepEqual(spots([['a.c abc (x)']], '(x)'), [[0, 0, 8, 0, 11]]);
});

test('a search starts at the first match in bold', () => {
  const blocks = [['a thread runs'], ['A ', 'thread', ' is a path; a ', 'thread pool', ' has many']];
  const marked = [[false], [false, true, false, true, false]];
  const matches = findMatches(blocks, 'thread');
  assert.equal(matches.length, 3);
  assert.equal(firstMarked(matches, marked), 1);
});

test('a match that only ends in bold does not count', () => {
  const blocks = [['run ', 'queue']];
  assert.equal(firstMarked(findMatches(blocks, 'run queue'), [[false, true]]), -1);
  assert.equal(firstMarked(findMatches(blocks, 'queue'), [[false, true]]), 0);
});

test('no match in bold, or no match at all, gives -1', () => {
  assert.equal(firstMarked(findMatches([['abc abc']], 'abc'), [[false]]), -1);
  assert.equal(firstMarked([], [[true]]), -1);
  assert.equal(firstMarked(findMatches([['abc']], 'abc'), []), -1);
});
