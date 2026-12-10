// Jump back: the places the reader left by a jump (a link, a section, a search), the latest
// last. Pure, so the tests can run it; app.js keeps the stack and shows the arrow.
// A step is { root, path, place }: a note and a reading place in it (null: its top, else
// { index, offset } as readingPlace() in app.js gives it).
export const MAX = 20;
const NEAR = 4; // px: a place this close to another is the same place

// Whether two steps are the same place of the same note.
export function samePlace(a, b) {
  if (!a || !b || a.root !== b.root || a.path !== b.path) return false;
  const p = a.place ?? null;
  const q = b.place ?? null;
  if (!p || !q) return p === q;
  return p.index === q.index && Math.abs((Number(p.offset) || 0) - (Number(q.offset) || 0)) <= NEAR;
}

// The stack with one more step on top: not twice the same in a row, and no more than MAX.
export function push(stack, step) {
  if (samePlace(stack.at(-1), step)) return stack;
  return [...stack, { root: step.root, path: step.path, place: step.place ?? null }].slice(-MAX);
}

// The step on top (undefined when there is none) and the stack without it.
export function pop(stack) {
  return { step: stack.at(-1), rest: stack.slice(0, -1) };
}

// The stack without the steps of a source.
export function withoutRoot(stack, root) {
  return stack.filter((step) => step.root !== root);
}
