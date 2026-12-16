// The list of notes: which folders of a source are open. Pure, so the tests can run it;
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
