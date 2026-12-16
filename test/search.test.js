import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_HITS, MAX_QUERY, cleanQuery, searchText, inScope, filePaths, pieces, pickMatch } from '../public/search.js';

test('cleanQuery: trimmed, not too short, not too long', () => {
  assert.deepEqual(cleanQuery('  ab '), { query: 'ab' });
  assert.ok(cleanQuery('a').error);
  assert.ok(cleanQuery('   ').error);
  assert.ok(cleanQuery(null).error);
  assert.ok(cleanQuery('x'.repeat(MAX_QUERY + 1)).error);
  assert.deepEqual(cleanQuery('x'.repeat(MAX_QUERY)), { query: 'x'.repeat(MAX_QUERY) });
});

test('searchText: one result for each line that holds the text, case ignored', () => {
  const source = '# A\n\nThe Needle is here.\r\nnothing\n  and a needle again, needle twice\n';
  assert.deepEqual(searchText(source, 'needle').hits, [
    { line: 3, text: 'The Needle is here.' },
    { line: 5, text: 'and a needle again, needle twice' },
  ]);
  assert.deepEqual(searchText(source, ' NEEDLE ').hits.map((h) => h.line), [3, 5]);
  assert.deepEqual(searchText(source, 'absent'), { hits: [], truncated: false });
  assert.deepEqual(searchText(source, ''), { hits: [], truncated: false });
  assert.deepEqual(searchText(null, 'x y'), { hits: [], truncated: false });
});

test('searchText: stops at the limit and says so', () => {
  const source = Array.from({ length: 300 }, (_, i) => `needle ${i}`).join('\n');
  const all = searchText(source, 'needle');
  assert.equal(all.hits.length, MAX_HITS);
  assert.equal(all.truncated, true);
  assert.deepEqual(searchText(source, 'needle', 3).hits.map((h) => h.line), [1, 2, 3]);
  assert.equal(searchText(source, 'needle 299', 1).truncated, false);
  assert.deepEqual(searchText(source, 'needle', 0), { hits: [], truncated: true });
});

test('searchText: a long line shows the part around the match', () => {
  const line = `${'a '.repeat(200)}needle${' b'.repeat(200)}`;
  const [hit] = searchText(`short\n${line}`, 'NEEDLE').hits;
  assert.equal(hit.line, 2);
  assert.ok(hit.text.startsWith('…') && hit.text.endsWith('…'));
  assert.equal(hit.text.length, 202);
  assert.ok(hit.text.includes('needle'));
  const start = searchText(`needle ${'x'.repeat(400)}`, 'needle').hits[0].text;
  assert.ok(start.startsWith('needle') && start.endsWith('…'));
});

test('inScope: every note, or the chosen folders and files, never a hidden one', () => {
  assert.equal(inScope('os/a.md'), true);
  assert.equal(inScope('os/a.md', ['os']), true);
  assert.equal(inScope('os/a.md', ['os/']), true);
  assert.equal(inScope('os/a.md', ['os/a.md']), true);
  assert.equal(inScope('os/a.md', ['o']), false);
  assert.equal(inScope('osx/a.md', ['os']), false);
  assert.equal(inScope('os/a.md', ['net', 'os/deep']), false);
  assert.equal(inScope('os/a.md', [], ['os']), false);
  assert.equal(inScope('os/a.md', ['os'], ['os/a.md']), false);
  assert.equal(inScope('os/b.md', ['os'], ['os/a.md']), true);
  assert.equal(inScope('os/a.md', ['']), false);
});

test('filePaths: the notes of a tree, in its order', () => {
  const tree = [
    { type: 'dir', path: 'os', children: [{ type: 'dir', path: 'os/deep', children: [{ type: 'file', path: 'os/deep/g.md' }] }, { type: 'file', path: 'os/a.md' }] },
    { type: 'file', path: 'README.md' },
  ];
  assert.deepEqual(filePaths(tree), ['os/deep/g.md', 'os/a.md', 'README.md']);
  assert.deepEqual(filePaths(undefined), []);
});

test('pieces: the parts of a line that are the text looked for', () => {
  assert.deepEqual(pieces('The Needle, needle.', 'needle'), [
    { text: 'The ', match: false },
    { text: 'Needle', match: true },
    { text: ', ', match: false },
    { text: 'needle', match: true },
    { text: '.', match: false },
  ]);
  assert.deepEqual(pieces('nothing', 'needle'), [{ text: 'nothing', match: false }]);
  assert.deepEqual(pieces('needle', 'needle'), [{ text: 'needle', match: true }]);
  assert.deepEqual(pieces('', 'needle'), []);
});

test('pickMatch: the match of the rendered note that is the chosen line', () => {
  const blocks = ['A needle in the title', 'First paragraph with a needle.', 'item with needle', 'Second paragraph, the needle again and more text after it.'];
  assert.equal(pickMatch(blocks, '# A needle in the title', 'needle'), 0);
  assert.equal(pickMatch(blocks, '- item with **needle**', 'needle'), 2);
  assert.equal(pickMatch(blocks, 'First paragraph with a `needle`.', 'needle'), 1);
  // one line of a paragraph written on several lines
  assert.equal(pickMatch(blocks, 'the needle again and', 'needle'), 3);
  // a long line, cut on both sides
  assert.equal(pickMatch(blocks, '…paragraph, the needle again and more…', 'needle'), 3);
  // a row of a table: each cell is a block
  assert.equal(pickMatch(['other needle text', 'needle cell', 'value'], '| needle cell | value |', 'needle'), 1);
  // only what is around the match is the same
  assert.equal(pickMatch(blocks, 'x x x Second paragraph, the needle again [link](http://e.x) y y y', 'needle'), 3);
  // nothing fits: the first match; no match in the note: none
  assert.equal(pickMatch(blocks, 'something else entirely needle', 'needle'), 0);
  assert.equal(pickMatch([], 'a needle', 'needle'), -1);
  // a query without a letter or a digit
  assert.equal(pickMatch(['a -- b', 'c -- d'], 'c -- d', '--'), 1);
});
