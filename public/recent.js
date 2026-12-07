// Recent notes: the notes visited, the latest first. Pure, so the tests can run it; app.js
// keeps the list and shows it in the top bar.
export const MAX = 13;

const same = (a, root, path) => a.root === root && a.path === path;

// What was read from storage: only entries that name a source and a path are kept.
export function clean(value) {
  if (!Array.isArray(value)) return [];
  const list = [];
  for (const item of value) {
    if (!item || typeof item.root !== 'string' || typeof item.path !== 'string' || !item.root || !item.path) continue;
    if (!list.some((n) => same(n, item.root, item.path))) list.push({ root: item.root, path: item.path });
  }
  return list.slice(0, MAX);
}

// The list after a visit: that note first, once, and no more than MAX.
export function visit(list, { root, path }) {
  return [{ root, path }, ...list.filter((n) => !same(n, root, path))].slice(0, MAX);
}

// The list without one note, or without every note of a source when no path is given.
export function without(list, root, path) {
  return list.filter((n) => (path === undefined ? n.root !== root : !same(n, root, path)));
}
