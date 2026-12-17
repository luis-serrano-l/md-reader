// Find in note: where a string occurs in the text of a note. Pure, so the tests can run it;
// app.js collects the text and turns the answer into ranges.

// Lower case and plain spaces, one character for one, so a position in the folded text is the
// same position in the text itself. A letter whose lower case is longer stays as it is.
export function fold(text) {
  const spaced = text.replace(/\s/g, ' ');
  const lower = spaced.toLowerCase();
  if (lower.length === spaced.length) return lower;
  let out = '';
  for (const unit of spaced.split('')) {
    const low = unit.toLowerCase();
    out += low.length === 1 ? low : unit;
  }
  return out;
}

// `blocks`: for each block of the note (a paragraph, a list item, a code block...), the text of
// its text nodes in order. A match may run over several nodes of one block, never over two
// blocks. Returns, in reading order and without overlaps,
// [{ block, start: { node, offset }, end: { node, offset } }], indexes into `blocks`.
export function findMatches(blocks, query) {
  const needle = fold(String(query ?? ''));
  const matches = [];
  if (!needle.trim()) return matches;
  blocks.forEach((nodes, block) => {
    const starts = [];
    let text = '';
    for (const node of nodes) {
      starts.push(text.length);
      text += fold(node);
    }
    // The node that holds position `at`; an end sits at the end of a node, not before the next.
    const locate = (at, isEnd) => {
      let node = 0;
      while (node < nodes.length - 1 && (isEnd ? at > starts[node + 1] : at >= starts[node + 1])) node += 1;
      return { node, offset: at - starts[node] };
    };
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
      matches.push({ block, start: locate(at, false), end: locate(at + needle.length, true) });
    }
  });
  return matches;
}

// The match a new search starts at: the first one that begins in marked text (bold, where a
// note writes the term it defines). `marked` has the shape of `blocks`: true for a text node
// that is marked. -1 when no match begins in one.
export function firstMarked(matches, marked) {
  return matches.findIndex((match) => marked[match.block]?.[match.start.node] === true);
}
