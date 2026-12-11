// Checkboxes ticked in the reader. Pure, so the tests can run it; app.js collects the boxes of
// the note, keeps the list and sets the boxes.
//
// The reader never writes the note, so a box changed here is a reminder of what to change in
// the file: it is kept only while it differs from the file. A box is known by the text of its
// item, white space left out, and its number among the items with that same text
// (`{ text, nth, checked }`, `checked` being what the reader wants), so a new layout, a page
// cut or a change elsewhere in the file does not lose it.
export const MAX = 2000;      // reminders in one note
const TEXT_MAX = 200;         // characters of an item that tell it from the others

const squeeze = (text) => String(text).replace(/\s+/g, '').slice(0, TEXT_MAX);
const same = (a, b) => a.nth === b.nth && a.text === b.text;

// Only well-formed reminders, once each.
export function clean(list) {
  if (!Array.isArray(list)) return [];
  const kept = [];
  for (const mark of list) {
    if (!mark || typeof mark.text !== 'string' || mark.text.length > TEXT_MAX) continue;
    if (!Number.isInteger(mark.nth) || mark.nth < 0 || typeof mark.checked !== 'boolean') continue;
    if (kept.some((other) => same(other, mark))) continue;
    kept.push({ text: mark.text, nth: mark.nth, checked: mark.checked });
    if (kept.length === MAX) break;
  }
  return kept;
}

// `items`: the boxes of the note in reading order, `{ text, checked }`, `checked` as the file
// has it. Gives each what it is known by.
export function identify(items) {
  const seen = new Map();
  return items.map((item) => {
    const text = squeeze(item.text);
    const nth = seen.get(text) ?? 0;
    seen.set(text, nth + 1);
    return { text, nth, checked: Boolean(item.checked) };
  });
}

// What each box shows, and the list that is still needed: a reminder that the file now agrees
// with, or whose item is no longer in the note, is dropped.
export function apply(items, list) {
  const marks = clean(list);
  const kept = [];
  const shown = identify(items).map((item) => {
    const mark = marks.find((other) => same(other, item));
    if (!mark || mark.checked === item.checked) return item.checked;
    kept.push(mark);
    return mark.checked;
  });
  return { shown, list: kept };
}

// The list after the box at `index` was clicked: a box that differs from the file goes back to
// what the file says, any other gets a reminder.
export function toggle(items, list, index) {
  const kept = apply(items, list).list;
  const item = identify(items)[index];
  if (!item) return kept;
  const rest = kept.filter((mark) => !same(mark, item));
  if (rest.length < kept.length || kept.length >= MAX) return rest;
  return [...rest, { text: item.text, nth: item.nth, checked: !item.checked }];
}
