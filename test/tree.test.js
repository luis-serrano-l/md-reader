import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean, setOpen, folderPaths, prune, ancestors } from '../public/tree.js';

const file = (path) => ({ type: 'file', name: path.split('/').pop(), path });
const dir = (path, children) => ({ type: 'dir', name: path.split('/').pop(), path, children });
const TREE = [
  dir('os', [dir('os/deep', [file('os/deep/gamma.md')]), file('os/alpha.md'), file('os/beta.md')]),
  dir('net', [file('net/delta.md'), file('net/Epsilon Notes.md')]),
  file('README.md'),
];

test('a stored list of open folders is cleaned: strings only, each once', () => {
  assert.deepEqual(clean(['a', 'a', '', 3, null, 'b']), ['a', 'b']);
  assert.deepEqual(clean('a'), []);
  assert.deepEqual(clean(undefined), []);
});

test('a folder is opened and closed; nothing is open to begin with', () => {
  assert.deepEqual(setOpen([], 'os', true), ['os']);
  assert.deepEqual(setOpen(['os'], 'os', true), ['os']);
  assert.deepEqual(setOpen(['os', 'net'], 'os', false), ['net']);
  assert.deepEqual(setOpen(['os'], 'net', false), ['os']);
  assert.deepEqual(setOpen(null, '', true), []);
});

test('folders that are gone leave the list', () => {
  assert.deepEqual(folderPaths(TREE), ['os', 'os/deep', 'net']);
  assert.deepEqual(prune(['os/deep', 'old', 'net'], TREE), ['os/deep', 'net']);
  assert.deepEqual(prune(['os'], []), []);
});

test('the folders above a note, the outermost first', () => {
  assert.deepEqual(ancestors('os/deep/gamma.md'), ['os', 'os/deep']);
  assert.deepEqual(ancestors('README.md'), []);
  assert.deepEqual(ancestors(''), []);
});
