import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clean, setOpen, folderPaths, prune, ancestors, filterTree, setHidden, pruneHidden, withoutHidden, hiddenAmong,
  GESTURE, gestureStep, gestureEnd,
} from '../public/tree.js';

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

const names = (nodes) => nodes.flatMap((n) => (n.type === 'dir' ? [`${n.path}/`, ...names(n.children)] : [n.path]));

test('the list is narrowed to the notes whose name contains what was typed, case ignored', () => {
  assert.deepEqual(names(filterTree(TREE, 'gam')), ['os/', 'os/deep/', 'os/deep/gamma.md']);
  assert.deepEqual(names(filterTree(TREE, 'EPSILON n')), ['net/', 'net/Epsilon Notes.md']);
  assert.deepEqual(names(filterTree(TREE, ' a ')).length, 8); // every note with an "a", and their folders
  assert.deepEqual(filterTree(TREE, 'nothing like it'), []);
});

test('the name of a folder and the ".md" of a file do not count; no text is no filter', () => {
  assert.deepEqual(filterTree(TREE, 'deep'), []);
  assert.deepEqual(filterTree(TREE, 'md'), []);
  assert.deepEqual(filterTree(TREE, '.md'), []);
  assert.equal(filterTree(TREE, '  '), TREE);
  assert.equal(filterTree(TREE, ''), TREE);
});

test('a folder or a file is hidden and brought back', () => {
  assert.deepEqual(setHidden([], 'os/alpha.md', true), ['os/alpha.md']);
  assert.deepEqual(setHidden(['os/alpha.md', 'net'], 'os/alpha.md', false), ['net']);
  assert.deepEqual(setHidden(['net'], 'net', true), ['net']);
});

test('what is hidden leaves the tree; a hidden folder takes what is below it along', () => {
  assert.deepEqual(names(withoutHidden(TREE, ['os/alpha.md', 'net'])), ['os/', 'os/deep/', 'os/deep/gamma.md', 'os/beta.md', 'README.md']);
  assert.deepEqual(names(withoutHidden(TREE, ['os'])), ['net/', 'net/delta.md', 'net/Epsilon Notes.md', 'README.md']);
  assert.equal(withoutHidden(TREE, []), TREE);
  // a hidden note is not found by its name either
  assert.deepEqual(filterTree(withoutHidden(TREE, ['os/deep']), 'gamma'), []);
});

test('a folder knows how many of its rows are hidden, and gone paths leave the list', () => {
  assert.equal(hiddenAmong(TREE, ['os', 'README.md', 'os/alpha.md']), 2);
  assert.equal(hiddenAmong(TREE[0].children, ['os', 'README.md', 'os/alpha.md']), 1);
  assert.equal(hiddenAmong(TREE, []), 0);
  assert.deepEqual(pruneHidden(['os/alpha.md', 'gone.md', 'net'], TREE), ['os/alpha.md', 'net']);
});

test('the hide gesture: a swipe to the left past the threshold hides', () => {
  const state = gestureStep('waiting', -20, 2);
  assert.equal(state, 'dragging');
  assert.equal(gestureEnd(state, -GESTURE.far), 'toggle');
  assert.equal(gestureEnd(state, -GESTURE.far + 1), 'none'); // let go before the threshold
  assert.equal(gestureEnd(state, GESTURE.far + 40), 'none'); // back and out to the right
  // once it follows the finger, drifting up or down does not drop it
  assert.equal(gestureStep('dragging', -100, 60), 'dragging');
});

test('the show gesture: a hidden row is swiped to the right', () => {
  const state = gestureStep('waiting', 20, 2, 1);
  assert.equal(state, 'dragging');
  assert.equal(gestureEnd(state, GESTURE.far, 1), 'toggle');
  assert.equal(gestureEnd(state, GESTURE.far - 1, 1), 'none');
  assert.equal(gestureEnd(state, -200, 1), 'none');
  // the other way is no gesture for either kind of row
  assert.equal(gestureStep('waiting', -20, 2, 1), 'off');
  assert.equal(gestureStep('waiting', 20, 2), 'off');
});

test('a scroll, a tap or a slanted move is never the gesture', () => {
  assert.equal(gestureStep('waiting', 0, 30), 'off');
  assert.equal(gestureStep('waiting', -12, 14), 'off'); // more down than sideways
  assert.equal(gestureStep('waiting', 2, 3), 'waiting');
  assert.equal(gestureEnd('waiting', -200), 'none');
  // up or down first lets go, and a later move to the left does not take it back
  assert.equal(gestureStep('off', -200, 20), 'off');
  assert.equal(gestureEnd('off', -200), 'none');
});
