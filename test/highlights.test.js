import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, MAX, COMMENT_MAX, flatten, anchor, resolve, clean, add, update, remove } from '../public/highlights.js';

// The text that a resolved highlight covers, piece by piece.
const covered = (nodes, found) => found.pieces.map((p) => nodes[p.node].slice(p.start, p.end));
const at = (node, offset) => ({ node, offset });

test('a selection is found again where it was made', () => {
  const nodes = ['The run queue holds the tasks that are ready.'];
  const flat = flatten(nodes);
  const where = anchor(flat, at(0, 4), at(0, 13));
  assert.equal(where.quote, 'run queue');
  assert.deepEqual(covered(nodes, resolve(flat, where)), ['run queue']);
});

test('the spaces around a selection are not part of it', () => {
  const nodes = ['one  two three'];
  const flat = flatten(nodes);
  const where = anchor(flat, at(0, 3), at(0, 9));
  assert.equal(where.quote, 'two');
  assert.deepEqual(covered(nodes, resolve(flat, where)), ['two']);
});

test('a highlight may run over several text nodes and blocks', () => {
  const nodes = ['A ', 'bold', ' word.', '\n', 'Next paragraph.'];
  const flat = flatten(nodes);
  const where = anchor(flat, at(1, 0), at(4, 4));
  assert.equal(where.quote, 'bold word. Next');
  // The node of white space between the two blocks is not painted.
  assert.deepEqual(resolve(flat, where).pieces, [
    { node: 1, start: 0, end: 4 },
    { node: 2, start: 0, end: 6 },
    { node: 4, start: 0, end: 4 },
  ]);
});

test('two blocks are a space apart in the text that is kept', () => {
  // Pages view has no white space between a heading and the paragraph after it.
  const nodes = ['Token stream', 'Instead of an AST', ' we use tokens.'];
  const flat = flatten(nodes, [true, true, false]);
  const where = anchor(flat, at(0, 6), at(2, 7));
  assert.equal(where.quote, 'stream Instead of an AST we use');
  assert.deepEqual(covered(nodes, resolve(flatten(nodes), where)), ['stream', 'Instead of an AST', ' we use']);
});

test('a selection that ends at the start of the next node stops in the one before', () => {
  const nodes = ['first', 'second'];
  const where = anchor(flatten(nodes), at(0, 0), at(1, 0));
  assert.equal(where.quote, 'first');
});

test('an empty selection, or one of white space, is nothing', () => {
  const flat = flatten(['one   two']);
  assert.equal(anchor(flat, at(0, 2), at(0, 2)), null);
  assert.equal(anchor(flat, at(0, 3), at(0, 6)), null);
  assert.equal(anchor(flat, at(0, 5), at(0, 1)), null);
});

test('it is found again after a page cut split a node and trimmed its spaces', () => {
  const where = anchor(flatten(['The scheduler picks the next task to run on the CPU.']), at(0, 14), at(0, 37));
  assert.equal(where.quote, 'picks the next task to');
  const cut = ['The scheduler picks the', 'next task to run on the CPU.'];
  assert.deepEqual(covered(cut, resolve(flatten(cut), where)), ['picks the', 'next task to']);
});

test('of several places with the same text, the one with the same surroundings', () => {
  const nodes = ['a lock is held. ', 'then a lock is free. ', 'and a lock is gone.'];
  const flat = flatten(nodes);
  const where = anchor(flat, at(1, 5), at(1, 11));
  assert.equal(where.quote, 'a lock');
  assert.deepEqual(resolve(flat, where).pieces, [{ node: 1, start: 5, end: 11 }]);
  // Text added before it moves it; the surroundings still tell which one it is.
  const moved = ['Some new words first. ', ...nodes];
  assert.deepEqual(resolve(flatten(moved), where).pieces, [{ node: 2, start: 5, end: 11 }]);
});

test('with the same surroundings everywhere, the nearest to where it was', () => {
  const nodes = ['x x x x x x'];
  const flat = flatten(nodes);
  const where = anchor(flat, at(0, 6), at(0, 7));
  assert.equal(resolve(flat, where).at, 3);
  assert.deepEqual(resolve(flat, where).pieces, [{ node: 0, start: 6, end: 7 }]);
});

test('text that is no longer in the note is not found', () => {
  const where = anchor(flatten(['keep this sentence']), at(0, 5), at(0, 9));
  assert.equal(resolve(flatten(['another sentence entirely']), where), null);
  assert.equal(resolve(flatten([]), where), null);
});

test('highlights are in reading order by where they resolve', () => {
  const flat = flatten(['alpha beta gamma']);
  const beta = anchor(flat, at(0, 6), at(0, 10));
  const alpha = anchor(flat, at(0, 0), at(0, 5));
  assert.ok(resolve(flat, alpha).at < resolve(flat, beta).at);
});

test('clean keeps only well-formed highlights', () => {
  const good = { id: 'a', quote: 'some text', prefix: 'be', suffix: 'af', at: 4, color: 'green', comment: 'mine' };
  assert.deepEqual(clean([good]), [good]);
  assert.deepEqual(clean('no'), []);
  assert.deepEqual(clean([null, 3, {}, { ...good, id: '' }, { ...good, quote: '  ' }, { ...good, color: 'red' }, { ...good, quote: 4 }]), []);
  assert.deepEqual(clean([good, { ...good, quote: 'other' }]), [good]); // an id once
  const loose = clean([{ id: 'b', quote: 'q', color: 'pink', at: -3, comment: 7, prefix: null }])[0];
  assert.deepEqual(loose, { id: 'b', quote: 'q', prefix: '', suffix: '', at: 0, color: 'pink', comment: '' });
  assert.equal(clean([{ ...good, comment: 'x'.repeat(COMMENT_MAX + 50) }])[0].comment.length, COMMENT_MAX);
  const many = Array.from({ length: MAX + 20 }, (_, i) => ({ ...good, id: `m${i}` }));
  assert.equal(clean(many).length, MAX);
});

test('add, update and remove', () => {
  const flat = flatten(['alpha beta gamma']);
  const where = anchor(flat, at(0, 6), at(0, 10));
  const first = add([], where, 'yellow', 'one');
  assert.equal(first.id, 'one');
  assert.deepEqual(first.list, [{ id: 'one', ...where, color: 'yellow', comment: '' }]);
  // The same text again: the highlight changes colour, no second one.
  const again = add(first.list, where, 'blue', 'two');
  assert.equal(again.id, 'one');
  assert.deepEqual(again.list.map((m) => [m.id, m.color]), [['one', 'blue']]);
  const noted = update(again.list, 'one', { comment: '  why it matters  ' });
  assert.equal(noted[0].comment, 'why it matters');
  assert.equal(noted[0].color, 'blue');
  assert.equal(update(noted, 'one', { color: 'red' })[0].color, 'blue'); // not a colour
  assert.deepEqual(update(noted, 'other', { color: 'pink' }), noted);
  assert.deepEqual(remove(noted, 'one'), []);
  assert.deepEqual(clean(noted), noted);
});

test('a note takes no more than MAX highlights', () => {
  const full = Array.from({ length: MAX }, (_, i) => ({ id: `m${i}`, quote: 'q', prefix: '', suffix: '', at: i, color: COLORS[0], comment: '' }));
  const more = add(full, { quote: 'new', prefix: '', suffix: '', at: MAX + 5 }, 'green', 'x');
  assert.equal(more.id, null);
  assert.equal(more.list.length, MAX);
});
