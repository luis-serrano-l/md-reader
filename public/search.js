// Search a text in all notes: what is pure of it, so the tests can run it. app.js ("Search in
// all notes") reads the notes and shows the results. A local source is searched by the desktop
// back end (`search_notes`, src-tauri/src/roots.rs), which follows the same rules: one result
// for each line that holds the text, case ignored, the same limits.

import { fold } from './find.js';

export const MAX_HITS = 200;   // results of one search
export const MIN_QUERY = 2;    // characters
export const MAX_QUERY = 200;
export const MAX_NOTES = 300;  // notes of one GitHub source read by one search
const LINE = 200;              // characters of a long line that a result shows
const LEAD = 55;               // of them, before the match

// What is looked for, or why it cannot be: { query } or { error }.
export function cleanQuery(text) {
  const query = String(text ?? '').trim();
  if ([...query].length < MIN_QUERY) return { error: 'Type at least two characters.' };
  if ([...query].length > MAX_QUERY) return { error: 'That is too long to look for.' };
  return { query };
}

// A line as a result shows it: whole, or the part of a long one around the match at `at`.
function snippet(line, at) {
  const lead = line.length - line.trimStart().length;
  const end = line.trimEnd().length;
  if (end <= lead) return '';
  const from = end - lead > LINE && at > lead + LEAD ? at - LEAD : lead;
  const to = Math.min(end, from + LINE);
  return (from > lead ? '…' : '') + line.slice(from, to) + (to < end ? '…' : '');
}

// The lines of a note that hold `query`: { hits: [{ line, text }], truncated }, `line` from 1,
// at most `limit` of them.
export function searchText(source, query, limit = MAX_HITS) {
  const needle = fold(String(query ?? '').trim());
  const out = { hits: [], truncated: false };
  if (!needle) return out;
  const lines = String(source ?? '').split(/\r\n|\n|\r/);
  for (let index = 0; index < lines.length; index += 1) {
    const at = fold(lines[index]).indexOf(needle);
    if (at < 0) continue;
    if (out.hits.length >= limit) {
      out.truncated = true;
      break;
    }
    out.hits.push({ line: index + 1, text: snippet(lines[index], at) });
  }
  return out;
}

// Whether `list` names this path or a folder above it.
const named = (list, path) =>
  list.some((item) => {
    const base = String(item).replace(/\/+$/, '');
    return base !== '' && (path === base || path.startsWith(`${base}/`));
  });
// Whether a note is searched: `scope` empty means every note; `skip` (the hidden ones) never.
export const inScope = (path, scope = [], skip = []) => (scope.length === 0 || named(scope, path)) && !named(skip, path);

// The paths of the notes of a tree (`{ type, path, children }`), in the order of the list.
export function filePaths(nodes, out = []) {
  for (const node of nodes ?? []) {
    if (node.type === 'dir') filePaths(node.children, out);
    else out.push(node.path);
  }
  return out;
}

// A result's line cut into the parts that are the text looked for and the parts between:
// [{ text, match }].
export function pieces(text, query) {
  const needle = fold(String(query ?? '').trim());
  const folded = fold(text);
  const out = [];
  let from = 0;
  if (needle) {
    for (let at = folded.indexOf(needle); at >= 0; at = folded.indexOf(needle, at + needle.length)) {
      if (at > from) out.push({ text: text.slice(from, at), match: false });
      out.push({ text: text.slice(at, at + needle.length), match: true });
      from = at + needle.length;
    }
  }
  if (from < text.length) out.push({ text: text.slice(from), match: false });
  return out;
}

// Letters and digits only, lower case: what a line of Markdown and its rendered text share.
const squeeze = (text) => fold(String(text ?? '')).replace(/[^\p{L}\p{N}]/gu, '');

// Which match of "Find in note" is the result that was chosen. `blocks`: for each match in
// the rendered note, in order, the text of the block it is in. `line`: the result's line of
// Markdown. The first block that is the line, holds it or is a part of it (a cell of a table
// row); else the first that holds what is around the match; else the first match. -1 when
// the rendered note has no match (the text is in an address or in markup).
export function pickMatch(blocks, line, query) {
  if (!blocks.length) return -1;
  const want = squeeze(String(line ?? '').replace(/^…|…$/g, ''));
  const needle = squeeze(query);
  const texts = blocks.map(squeeze);
  if (want) {
    const same = texts.indexOf(want);
    if (same >= 0) return same;
    const holds = texts.findIndex((text) => text.includes(want));
    if (holds >= 0) return holds;
    const part = texts.findIndex((text) => text.length >= Math.max(needle.length, 1) && want.includes(text));
    if (part >= 0) return part;
    const at = needle ? want.indexOf(needle) : -1;
    if (at >= 0) {
      for (const around of [13, 5]) {
        const context = want.slice(Math.max(0, at - around), at + needle.length + around);
        const near = texts.findIndex((text) => text.includes(context));
        if (near >= 0) return near;
      }
    }
  }
  return 0;
}
