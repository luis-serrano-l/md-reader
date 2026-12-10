// Highlights: passages of a note that the reader marked. Pure, so the tests can run it; app.js
// collects the note's text nodes, keeps the list and paints the answer.
//
// A layout makes new text nodes, and a page cut splits them and trims spaces, so a highlight
// is not kept as positions. It is kept as its text and a little of what stands before and
// after, and looked for again in the text of the note with every white space left out.
export const COLORS = ['yellow', 'green', 'pink', 'blue'];
export const MAX = 500;          // highlights in one note
export const QUOTE_MAX = 8000;   // characters of one highlight, white space left out
export const COMMENT_MAX = 2000;
const CONTEXT = 32;

const SPACE = /\s/;
const squeeze = (text) => text.replace(/\s+/g, '');

// The text of the note without white space, and for each of its characters the text node it
// is in and where. `nodes`: the text of the note's text nodes, in reading order. `starts`:
// for each of them, whether it begins another block (a paragraph, a list item...) than the
// node before it is in.
export function flatten(nodes, starts = []) {
  const node = [];
  const offset = [];
  let text = '';
  nodes.forEach((data, index) => {
    for (let at = 0; at < data.length; at += 1) {
      if (SPACE.test(data[at])) continue;
      node.push(index);
      offset.push(at);
      text += data[at];
    }
  });
  return { nodes, starts, text, node, offset };
}

// How many characters of `flat.text` stand before a place in the note.
function before(flat, { node, offset }) {
  let low = 0;
  let high = flat.text.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (flat.node[mid] < node || (flat.node[mid] === node && flat.offset[mid] < offset)) low = mid + 1;
    else high = mid;
  }
  return low;
}

// What is kept of a selection from `start` to `end` (each `{ node, offset }`, indexes into the
// nodes given to flatten()): { quote, prefix, suffix, at }. `quote` reads as the note does,
// with single spaces, one between two blocks too. null when it holds no text, or too much.
export function anchor(flat, start, end) {
  const from = before(flat, start);
  const to = before(flat, end);
  if (to <= from || to - from > QUOTE_MAX) return null;
  let quote = '';
  for (let index = flat.node[from]; index <= flat.node[to - 1]; index += 1) {
    const data = flat.nodes[index];
    if (flat.starts[index]) quote += ' ';
    quote += data.slice(index === flat.node[from] ? flat.offset[from] : 0, index === flat.node[to - 1] ? flat.offset[to - 1] + 1 : data.length);
  }
  return {
    quote: quote.replace(/\s+/g, ' ').trim(),
    prefix: flat.text.slice(Math.max(0, from - CONTEXT), from),
    suffix: flat.text.slice(to, to + CONTEXT),
    at: from,
  };
}

// How many characters two strings share, counted from the end (`back`) or from the start.
function shared(a, b, back) {
  const most = Math.min(a.length, b.length);
  let count = 0;
  while (count < most && (back ? a[a.length - 1 - count] === b[b.length - 1 - count] : a[count] === b[count])) count += 1;
  return count;
}

// Where a highlight is in the note now: { at, pieces: [{ node, start, end }] }, one piece for
// each text node it covers, or null when its text is no longer there. Of several places with
// that text, the one whose surroundings fit best, then the nearest to where it was.
export function resolve(flat, mark) {
  const needle = squeeze(mark.quote);
  if (!needle) return null;
  let best = -1;
  let bestScore = -1;
  for (let at = flat.text.indexOf(needle); at >= 0; at = flat.text.indexOf(needle, at + 1)) {
    const score = shared(flat.text.slice(Math.max(0, at - CONTEXT), at), mark.prefix, true)
      + shared(flat.text.slice(at + needle.length, at + needle.length + CONTEXT), mark.suffix, false);
    if (score > bestScore || (score === bestScore && Math.abs(at - mark.at) < Math.abs(best - mark.at))) {
      best = at;
      bestScore = score;
    }
  }
  if (best < 0) return null;
  const last = best + needle.length - 1;
  const pieces = [];
  for (let at = best; at <= last;) {
    const node = flat.node[at];
    let end = at;
    while (end < last && flat.node[end + 1] === node) end += 1;
    // A node in the middle is covered whole, with its spaces; the first and the last from and
    // to the highlight's own characters.
    pieces.push({
      node,
      start: at === best ? flat.offset[at] : 0,
      end: end === last ? flat.offset[end] + 1 : flat.nodes[node].length,
    });
    at = end + 1;
  }
  return { at: best, pieces };
}

// What was read from storage: only well-formed highlights are kept, each id once.
export function clean(value) {
  if (!Array.isArray(value)) return [];
  const list = [];
  for (const item of value) {
    if (!item || typeof item.id !== 'string' || !item.id || typeof item.quote !== 'string') continue;
    const length = squeeze(item.quote).length;
    if (!length || length > QUOTE_MAX || !COLORS.includes(item.color)) continue;
    if (list.some((mark) => mark.id === item.id)) continue;
    list.push({
      id: item.id,
      quote: item.quote,
      prefix: typeof item.prefix === 'string' ? item.prefix.slice(-CONTEXT) : '',
      suffix: typeof item.suffix === 'string' ? item.suffix.slice(0, CONTEXT) : '',
      at: Number.isFinite(item.at) && item.at >= 0 ? Math.floor(item.at) : 0,
      color: item.color,
      comment: typeof item.comment === 'string' ? item.comment.slice(0, COMMENT_MAX) : '',
    });
    if (list.length === MAX) break;
  }
  return list;
}

// The list with a new highlight. One over exactly the same text takes its colour instead.
// Returns { list, id }: the id of the highlight that now covers that text.
export function add(list, where, color, id) {
  const same = list.find((mark) => mark.at === where.at && squeeze(mark.quote) === squeeze(where.quote));
  if (same) return { list: update(list, same.id, { color }), id: same.id };
  if (list.length >= MAX) return { list, id: null };
  return { list: [...list, { id, ...where, color, comment: '' }], id };
}

// The list with the colour or the comment of one highlight changed.
export function update(list, id, { color, comment }) {
  return list.map((mark) => {
    if (mark.id !== id) return mark;
    return {
      ...mark,
      color: COLORS.includes(color) ? color : mark.color,
      comment: typeof comment === 'string' ? comment.trim().slice(0, COMMENT_MAX) : mark.comment,
    };
  });
}

export const remove = (list, id) => list.filter((mark) => mark.id !== id);
