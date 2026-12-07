import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX, clean, visit, without } from '../public/recent.js';

const n = (root, path) => ({ root, path });

test('a visit puts the note first', () => {
  let list = visit([], n('a', 'one.md'));
  list = visit(list, n('a', 'two.md'));
  list = visit(list, n('b', 'one.md'));
  assert.deepEqual(list, [n('b', 'one.md'), n('a', 'two.md'), n('a', 'one.md')]);
});

test('a note visited again moves to the front and is listed once', () => {
  const list = visit([n('a', 'two.md'), n('a', 'one.md')], n('a', 'one.md'));
  assert.deepEqual(list, [n('a', 'one.md'), n('a', 'two.md')]);
});

test('the list is cut to MAX, the oldest dropped', () => {
  let list = [];
  for (let i = 0; i < MAX + 5; i += 1) list = visit(list, n('a', `${i}.md`));
  assert.equal(list.length, MAX);
  assert.equal(list[0].path, `${MAX + 4}.md`);
  assert.equal(list.at(-1).path, '5.md');
});

test('visit does not change the list it was given and keeps only root and path', () => {
  const before = [n('a', 'one.md')];
  const list = visit(before, { root: 'a', path: 'two.md', hash: '#h-x' });
  assert.deepEqual(before, [n('a', 'one.md')]);
  assert.deepEqual(list[0], n('a', 'two.md'));
});

test('without drops one note, or a whole source', () => {
  const list = [n('a', 'one.md'), n('b', 'one.md'), n('a', 'two.md')];
  assert.deepEqual(without(list, 'a', 'one.md'), [n('b', 'one.md'), n('a', 'two.md')]);
  assert.deepEqual(without(list, 'a'), [n('b', 'one.md')]);
});

test('clean keeps only well-formed entries, once each', () => {
  assert.deepEqual(clean(null), []);
  assert.deepEqual(clean('x'), []);
  assert.deepEqual(clean({ root: 'a', path: 'b' }), []);
  assert.deepEqual(
    clean([n('a', 'one.md'), null, 3, { root: 'a' }, { root: 1, path: 'x' }, n('', 'x'), n('a', 'one.md'), { root: 'b', path: 'x.md', extra: 1 }]),
    [n('a', 'one.md'), n('b', 'x.md')],
  );
  assert.equal(clean(Array.from({ length: 40 }, (_, i) => n('a', `${i}.md`))).length, MAX);
});
