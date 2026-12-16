// The list of notes: which folders of a source are open, which folders and files are hidden,
// and the notes whose name holds what was typed. Pure, so the tests can run it;
// app.js ("List of sources") keeps one list for each source in localStorage
// (`mdr:open:<source>`) and draws the tree. A tree is what backend.tree() gives:
// [{ type: 'dir', name, path, children } | { type: 'file', name, path }].

const MAX = 2000;

// A stored list as it may be used: paths, each once.
export function clean(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((path) => typeof path === 'string' && path))].slice(0, MAX);
}

// The list with the folder `path` open or closed.
export function setOpen(list, path, open) {
  const rest = clean(list).filter((p) => p !== path);
  return open && path ? [...rest, path].slice(-MAX) : rest;
}

// The paths of every folder of a tree.
export function folderPaths(nodes, out = []) {
  for (const node of nodes || []) {
    if (node.type !== 'dir') continue;
    out.push(node.path);
    folderPaths(node.children, out);
  }
  return out;
}

// The list without the folders that the tree no longer has.
export function prune(list, nodes) {
  const there = new Set(folderPaths(nodes));
  return clean(list).filter((path) => there.has(path));
}

// The folders above a note or a folder, the outermost first: 'a/b/c.md' -> ['a', 'a/b'].
export function ancestors(path) {
  const parts = String(path || '').split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

// The tree narrowed to the notes whose file name, without ".md", contains `query` (case
// ignored), with the folders that lead to them. An empty query gives the tree as it is.
export function filterTree(nodes, query) {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle) return nodes || [];
  const out = [];
  for (const node of nodes || []) {
    if (node.type === 'dir') {
      const children = filterTree(node.children, needle);
      if (children.length) out.push({ ...node, children });
    } else if (node.name.replace(/\.md$/i, '').toLowerCase().includes(needle)) out.push(node);
  }
  return out;
}

// Hidden folders and files: a list of paths for each source (`mdr:hidden:<source>`), cleaned
// by clean() like the open folders.

// The list with the folder or file `path` hidden or not.
export const setHidden = (list, path, hidden) => setOpen(list, path, hidden);

// The paths of every folder and file of a tree.
export function allPaths(nodes, out = []) {
  for (const node of nodes || []) {
    out.push(node.path);
    if (node.type === 'dir') allPaths(node.children, out);
  }
  return out;
}

// The list without what the tree no longer has.
export function pruneHidden(list, nodes) {
  const there = new Set(allPaths(nodes));
  return clean(list).filter((path) => there.has(path));
}

// The tree without what is hidden; a hidden folder takes everything below it along.
export function withoutHidden(nodes, hidden) {
  const set = hidden instanceof Set ? hidden : new Set(clean(hidden));
  if (!set.size) return nodes || [];
  const out = [];
  for (const node of nodes || []) {
    if (set.has(node.path)) continue;
    out.push(node.type === 'dir' ? { ...node, children: withoutHidden(node.children, set) } : node);
  }
  return out;
}

// How many of these rows (the children of one folder, or the top of a source) are hidden.
export function hiddenAmong(nodes, hidden) {
  const set = hidden instanceof Set ? hidden : new Set(clean(hidden));
  return (nodes || []).filter((node) => set.has(node.path)).length;
}

// The hide gesture on a touch screen, as a function of what the finger did, so the rules can
// be tested: a long press grabs the row, a drag to the left past `far` hides it.
//   before the press is long enough: a move further than `slop` is a scroll or a swipe
//   after it: up or down first lets go; sideways first, the row follows the finger
export const GESTURE = { press: 450, slop: 8, far: 89 };
export function gestureStep(state, dx, dy) {
  if (state === 'waiting') return Math.hypot(dx, dy) > GESTURE.slop ? 'off' : 'waiting';
  if (state === 'grabbed') {
    if (Math.abs(dy) > GESTURE.slop && Math.abs(dy) >= Math.abs(dx)) return 'off';
    return Math.abs(dx) > GESTURE.slop ? 'dragging' : 'grabbed';
  }
  return state; // 'dragging' stays until the finger lifts; 'off' is over
}
// What lifting the finger does: 'toggle' (hide, or bring back) or nothing.
export const gestureEnd = (state, dx) => (state === 'dragging' && dx <= -GESTURE.far ? 'toggle' : 'none');
