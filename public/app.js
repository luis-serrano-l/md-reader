// md-reader front end. Everything that fetches notes goes through backend.js, which is Tauri
// commands for the disk (desktop app only) and GitHub's API in both versions. Markdown is rendered here.
import { backend } from './backend.js';
import { createRenderer } from './render.js';
import { paginate, currentPage } from './pages.js';
import { icon, setIcon, fillIcons } from './icons.js';
import { isRef } from './github-url.js'; // `sourceAddress` too, when Print comes back (noteAddress)
import { findMatches, firstMarked } from './find.js';
import { MAX_HITS, MAX_NOTES, cleanQuery, searchText, inScope, filePaths, pieces, pickMatch } from './search.js';
import { clean, visit, without } from './recent.js';
import {
  clean as cleanFolders, setOpen, prune as pruneFolders, filterTree, setHidden, pruneHidden, withoutHidden, hiddenAmong,
  gestureStep, gestureEnd,
} from './tree.js';
import { samePlace, push as pushJump, pop as popJump, withoutRoot } from './jumps.js';
import { COLORS as MARK_COLORS, flatten, anchor, resolve as resolveMark, clean as cleanMarks, add as addMark, update as updateMark, remove as removeMark } from './highlights.js';
import { clean as cleanChecks, apply as applyChecked, toggle as toggleCheck } from './checks.js';
import { PRESETS, FONTS, SIZE, MARGINS, LEADING, COLORS, DEFAULTS, normalize, variables, shownColor, shownLeading } from './settings.js';

const render = createRenderer({
  MarkdownIt: window.markdownit,
  hljs: window.hljs,
  taskLists: window.markdownitTaskLists,
});
const enc = encodeURIComponent;
// Relative, so the hosted version also works below a sub-path of its site.
const docUrl = (root, path) => `?root=${enc(root)}&path=${enc(path)}`;
const $ = (id) => document.getElementById(id);
const app = $('mdr-app');
const rootsEl = $('mdr-roots');
const desk = $('mdr-desk');
const sheet = $('mdr-sheet');
const notice = $('mdr-notice');
const outline = $('mdr-outline');
const sections = $('mdr-sections');
const crumb = $('mdr-crumb');
// Below these widths a panel lies over the note instead of beside it (see app.css): the list
// of notes on a tablet held upright or a phone, the outline already on a tablet on its side.
const NARROW = window.matchMedia('(max-width: 1154px)');
const OUTLINE_OVER = window.matchMedia('(max-width: 1387px)');
const isNarrow = () => NARROW.matches;
const outlineOverlays = () => OUTLINE_OVER.matches;
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// Full screen (`reading`): the note alone. With pages view it is also `book`: the pages lie
// side by side and are turned sideways. See "Full screen" below.
const isFull = () => app.classList.contains('reading');
const isBook = () => app.classList.contains('book') && sheet.classList.contains('paged');

const state = { roots: [], current: null, stopWatch: null, headings: [], html: '', toc: [], paged: false, layoutRun: 0, folds: new Map() };

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(`mdr:${key}`);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`mdr:${key}`, JSON.stringify(value));
    } catch {
      /* storage unavailable: the app works without it */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(`mdr:${key}`);
    } catch {
      /* nothing was kept */
    }
  },
  // Every key that starts with `prefix`.
  removeAll(prefix) {
    try {
      const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
      for (const key of keys) if (key.startsWith(`mdr:${prefix}`)) localStorage.removeItem(key);
    } catch {
      /* nothing was kept */
    }
  },
};

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// ---------- Recent notes ----------
// The notes visited on this device, the latest first, behind a button in the top bar.
const recentBtn = $('mdr-recent');
const recentList = $('mdr-recent-list');
state.recent = clean(store.get('recent', []));

function setRecent(list) {
  state.recent = list;
  store.set('recent', list);
  renderRecent();
}

// The open note is left out, so the first line is the note before it; so is a note whose
// source is no longer in the list.
function renderRecent() {
  const shown = state.recent.filter(
    (n) => !(n.root === state.current?.root && n.path === state.current?.path) && state.roots.some((r) => r.id === n.root),
  );
  recentBtn.disabled = !shown.length;
  if (!shown.length && recentList.matches(':popover-open')) recentList.hidePopover();
  recentList.replaceChildren(
    ...shown.map((n) => {
      const source = state.roots.find((r) => r.id === n.root);
      const parts = n.path.split('/');
      const name = parts.pop();
      // A single file is its own source: its name is not repeated.
      const where = source.kind === 'file' ? sourceLine(source) : [source.name, ...parts].join(' / ');
      const title = name.replace(/\.md$/i, '');
      const open = el('button', { type: 'button', className: 'recent-open' }, [
        el('b', { textContent: title }),
        el('span', { textContent: where }),
      ]);
      const label = `Remove ${title} from the recent notes`;
      const remove = el('button', { type: 'button', className: 'icon-btn recent-remove', title: label }, [icon('close')]);
      remove.setAttribute('aria-label', label);
      const row = el('div', { className: 'recent-row' }, [open, remove]);
      row.dataset.root = n.root;
      row.dataset.path = n.path;
      return row;
    }),
  );
}

recentList.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const row = button.closest('.recent-row');
  const { root, path } = row.dataset;
  if (button.classList.contains('recent-remove')) {
    // The list stays open, and the keyboard stays on it: the row that took this one's place.
    const index = [...recentList.children].indexOf(row);
    setRecent(without(state.recent, root, path));
    const next = recentList.children[Math.min(index, recentList.children.length - 1)];
    next?.querySelector('.recent-remove').focus();
    return;
  }
  recentList.hidePopover();
  clearJumps(); // a note chosen from a list is a new start
  openDoc(root, path, { push: true });
  if (isNarrow()) showPanel('sidebar', false);
  app.classList.remove('list');
});
recentList.addEventListener('toggle', (event) => {
  const open = event.newState === 'open';
  recentBtn.setAttribute('aria-expanded', String(open));
  if (!open || CSS.supports('position-area', 'bottom')) return;
  // No anchor positioning (an older WebKit): under the button, kept inside the window.
  const at = recentBtn.getBoundingClientRect();
  recentList.style.top = `${at.bottom + 5}px`;
  recentList.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - recentList.offsetWidth - 8))}px`;
});

const shortPath = (p) => p.replace(/^\/home\/[^/]+/, '~');

// ---------- List of sources (folders and single files) ----------

async function loadRoots() {
  state.roots = await backend.listRoots();
  renderRecent();
  const closed = new Set(store.get('closed', []));
  rootsEl.replaceChildren();
  if (!state.roots.length) {
    rootsEl.append(el('p', { className: 'roots-empty', textContent: 'Nothing added yet. Add a folder or a file to see its Markdown notes here.' }));
    return;
  }
  await Promise.all(
    state.roots.map(async (root) => {
      const body = el('div');
      const details = el('details', { open: filtering() || !closed.has(root.id) }, [
        el('summary', { title: root.path }, [
          el('span', { className: 'root-name', textContent: root.name }),
          ...(kindLabel(root) ? [el('span', { className: 'root-kind', textContent: kindLabel(root) })] : []),
          el('span', { className: 'root-path', textContent: sourceLine(root) }),
        ]),
        body,
      ]);
      details.addEventListener('toggle', () => {
        if (filtering()) return; // shown open for the matches, whatever was chosen
        const set = new Set(store.get('closed', []));
        details.open ? set.delete(root.id) : set.add(root.id);
        store.set('closed', [...set]);
      });
      const actions = el('div', { className: 'root-actions' });
      const action = (name, className, title, run) => {
        const button = el('button', { type: 'button', className: `icon-btn ${className}`, title }, [icon(name)]);
        button.setAttribute('aria-label', title);
        button.addEventListener('click', () => run(button));
        actions.append(button);
      };
      if (hasFolders(root)) action('folders', 'root-folders', `Add or remove folders of ${root.github.repo}`, () => openFolders(root));
      if (root.github) action('refresh', 'root-update', `Update ${root.name} from GitHub`, (button) => updateRoot(root, button));
      action('trash', 'root-remove', `Remove ${root.name} from md-reader (nothing is deleted from where it came from)`, () => removeRoot(root));
      const wrap = el('div', { className: 'root' }, [details, actions]);
      wrap.style.setProperty('--actions', actions.children.length); // room for them on a touch screen
      wrap.dataset.root = root.id;
      root.el = wrap;
      root.details = details;
      root.body = body;
      await fillTree(root);
    }),
  );
  rootsEl.append(...state.roots.map((r) => r.el));
  showFilterNone();
  markActive();
}

// Reads the notes of a source and shows them below its name. Returns false when the list is
// the one already shown, which is then left alone.
async function fillTree(root) {
  let tree = null;
  let error = '';
  try {
    tree = await backend.tree(root.id);
  } catch (err) {
    error = err.message;
  }
  const key = JSON.stringify(tree || error);
  if (key === root.treeKey) return false;
  root.treeKey = key;
  root.tree = tree;
  root.treeError = error;
  // A folder that is gone is no longer remembered as open (a list cut short may only hide it).
  if (tree && !tree.truncated) {
    const kept = openDirs(root.id);
    const still = pruneFolders(kept, tree.nodes);
    if (still.length !== kept.length) store.set(openKey(root.id), still);
    const hidden = hiddenPaths(root.id);
    const there = pruneHidden(hidden, tree.nodes);
    if (there.length !== hidden.length) store.set(hiddenKey(root.id), there);
  }
  showTree(root);
  return true;
}

// Folders are closed until they are opened; the opened ones are kept for each source, on
// this device (`mdr:open:<source>`, tree.js). The folders of the open note are shown open
// too (markActive), which is not remembered.
const openKey = (id) => `open:${id}`;
const openDirs = (id) => cleanFolders(store.get(openKey(id), []));

// Draws the notes of a source as they were last read. While the field above the list has
// text, only the notes whose name contains it, with their folders open; a source without
// one is not shown.
function showTree(root) {
  const note = (textContent) => el('p', { className: 'root-note', textContent });
  const tree = root.tree;
  const narrowed = filtering();
  const hidden = new Set(hiddenPaths(root.id));
  // A hidden note is not found by its name either.
  const nodes = !tree ? [] : narrowed ? filterTree(withoutHidden(tree.nodes, hidden), noteFilter.value) : tree.nodes;
  root.el.hidden = narrowed && !nodes.length;
  if (!tree) return root.body.replaceChildren(note(root.treeError));
  const view = { open: narrowed ? null : new Set(openDirs(root.id)), hidden, shown: shownHidden(root.id) };
  root.body.replaceChildren(tree.nodes.length ? renderTree(root.id, nodes, view, '') : note('No .md files in this folder.'));
  if (tree.truncated) root.body.append(note('Large folder: list cut short.'));
}

// ---------- Find a note by its name ----------
// The field above the list narrows it to the notes whose file name contains what was typed
// (tree.js: case ignored, ".md" left out). The folders of the matches are shown open while
// the field has text; which folders the reader opened is neither used nor changed meanwhile.
const noteFilter = $('mdr-note-filter');
const filtering = () => !!noteFilter.value.trim();
function showFilterNone() {
  $('mdr-note-filter-none').hidden = !filtering() || state.roots.some((root) => root.el && !root.el.hidden);
}
function applyNoteFilter() {
  const closed = new Set(store.get('closed', []));
  for (const root of state.roots) {
    if (!root.el) continue;
    showTree(root);
    root.details.open = filtering() || !closed.has(root.id);
  }
  showFilterNone();
  markActive();
}
// The field is there only once its button (or Ctrl+E) asked for it; putting it away empties it.
const noteFilterBox = $('mdr-note-filter-box');
const noteFilterOpen = $('mdr-note-filter-open');
function showNoteFilter(shown) {
  const inside = noteFilterBox.contains(document.activeElement);
  noteFilterBox.hidden = !shown;
  noteFilterOpen.setAttribute('aria-expanded', String(shown));
  if (shown) {
    noteFilter.focus();
    noteFilter.select();
    return;
  }
  if (noteFilter.value) {
    noteFilter.value = '';
    applyNoteFilter();
  }
  if (inside) noteFilterOpen.focus();
}
noteFilterOpen.addEventListener('click', () => showNoteFilter(noteFilterBox.hidden));
$('mdr-note-filter-close').addEventListener('click', () => showNoteFilter(false));
noteFilter.addEventListener('input', applyNoteFilter);
noteFilter.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation(); // not also out of full screen
    showNoteFilter(false);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (filtering()) rootsEl.querySelector('.root:not([hidden]) .file')?.click(); // the first match
  }
});

// ---------- Local sources follow the disk (desktop app) ----------
// A note added to a folder, removed from it or renamed shows in the list without a click. The
// open note is not touched here: its own watch says when it changed or went.

const treeTimers = new Map();
async function refreshTree(id) {
  const root = state.roots.find((r) => r.id === id);
  if (!root?.body || root.github) return;
  if (!(await fillTree(root))) return;
  markActive();
}
if (backend.watchTrees) {
  // Saving many files makes many events: the list is read once, after the last of them.
  backend.watchTrees((id) => {
    clearTimeout(treeTimers.get(id));
    treeTimers.set(id, setTimeout(() => refreshTree(id), 300));
  });
  // For what no watch tells (a folder too large to watch all of it, or one that came back).
  window.addEventListener('focus', () => state.roots.forEach((root) => refreshTree(root.id)));
}

// What kind of source an entry is, shown next to its name. A plain folder needs no label.
const kindLabel = (root) => (root.github ? 'GitHub' : root.kind === 'file' ? 'file' : '');
// A folder of a repository, on a branch whose name an address can carry: its repository can
// be listed again, to add other folders of it or to remove some.
const hasFolders = (root) => !!root.github && root.kind !== 'file' && isRef(root.github.ref);
const sourceLine = (root) =>
  root.github ? [root.github.repo, root.github.ref, root.github.sub].filter(Boolean).join(' · ') : shortPath(root.path);

// One level of the list: the rows of a folder (`parent`), or of the top of a source ('').
// `view` is { open: the folders the reader opened (null while the list is narrowed by name:
// all open), hidden: the hidden paths, shown: the folders whose hidden rows are shown }.
function renderTree(rootId, nodes, view, parent) {
  const list = el('ul', { className: 'tree' });
  const showing = view.shown.has(parent);
  for (const node of nodes) {
    const hidden = view.hidden.has(node.path);
    if (hidden && !showing) continue;
    const row = el('li', { className: hidden ? 'row hidden-row' : 'row' });
    row.dataset.root = rootId;
    row.dataset.path = node.path;
    if (node.type === 'dir') {
      const dir = el('details', { className: 'dir', open: !view.open || view.open.has(node.path) }, [
        el('summary', { textContent: node.name }),
        renderTree(rootId, node.children, view, node.path),
      ]);
      dir.dataset.path = node.path;
      dir.addEventListener('toggle', () => {
        // Opened to show the open note (markActive): not the reader's choice, so not kept.
        if (dir.dataset.byNote) return void delete dir.dataset.byNote;
        if (!view.open) return; // the list is narrowed by name: every folder is shown open
        store.set(openKey(rootId), setOpen(openDirs(rootId), node.path, dir.open));
      });
      row.append(dir);
    } else {
      const stem = node.name.replace(/\.md$/i, '');
      const button = el('button', { type: 'button', className: 'file' }, [
        stem,
        el('span', { className: 'ext', textContent: node.name.slice(stem.length) }),
      ]);
      button.dataset.root = rootId;
      button.dataset.path = node.path;
      button.addEventListener('click', () => {
        clearJumps(); // a note chosen from a list is a new start
        openDoc(rootId, node.path, { push: true });
        if (isNarrow()) showPanel('sidebar', false);
        app.classList.remove('list'); // the list shown over a note in full screen
      });
      row.append(button);
    }
    // With a mouse: a button at the end of the row, shown while the pointer is on it. On a
    // touch screen the row is pressed long and dragged to the left instead (below).
    const label = hidden ? `Show ${node.name} again` : `Hide ${node.name} (it stays hidden until you show it again)`;
    const hide = el('button', { type: 'button', className: 'icon-btn row-hide', title: label, ariaLabel: label }, [icon(hidden ? 'eye' : 'eye-off')]);
    hide.addEventListener('click', () => toggleHidden(rootId, node.path));
    row.append(hide);
    list.append(row);
  }
  // A folder that hides something says so, and can show it. Not while the list is narrowed.
  const count = view.open ? hiddenAmong(nodes, view.hidden) : 0;
  if (count) {
    const toggle = el('button', { type: 'button', className: 'show-hidden', textContent: showing ? `Hide hidden (${count})` : `Show hidden (${count})` });
    toggle.setAttribute('aria-pressed', String(showing));
    toggle.addEventListener('click', () => {
      if (showing) view.shown.delete(parent);
      else view.shown.add(parent);
      redrawTree(rootId);
    });
    list.append(el('li', {}, [toggle]));
  }
  return list;
}

// ---------- Hidden folders and files ----------
// A folder or a file can be hidden: it leaves the list (and the search by name) until it is
// shown again. Kept for each source on this device (`mdr:hidden:<source>`, tree.js); a
// removed source takes its list along. A folder that hides something ends with a "Show
// hidden" row: with it on (in memory only, `shownHiddenOf`) the hidden rows are there,
// dimmed, and the same button or gesture brings one back.
const hiddenKey = (id) => `hidden:${id}`;
const hiddenPaths = (id) => cleanFolders(store.get(hiddenKey(id), []));
const shownHiddenOf = new Map(); // source -> the folders ('' is its top) whose hidden rows are shown
function shownHidden(id) {
  if (!shownHiddenOf.has(id)) shownHiddenOf.set(id, new Set());
  return shownHiddenOf.get(id);
}
function redrawTree(rootId) {
  const root = state.roots.find((r) => r.id === rootId);
  if (!root?.body) return;
  showTree(root);
  showFilterNone();
  markActive();
}
function toggleHidden(rootId, path) {
  const list = hiddenPaths(rootId);
  store.set(hiddenKey(rootId), setHidden(list, path, !list.includes(path)));
  redrawTree(rootId);
}

// The gesture on a touch screen (rules in tree.js: gestureStep, gestureEnd). Swipe a row to
// the left: it follows the finger, the space it leaves says "Hide", and past the threshold
// it is hidden when the finger lifts. A hidden row is brought back the same way to the
// right ("Show"). Let go before that and the row goes back; up or down first is a scroll.
// The click that would follow a swipe is not acted on.
let grab = null; // { face, row, id, x, y, dir, state, hint }
let swallowClick = 0; // until when a click on the list is the end of a swipe, not a choice
function letGo(settle = true) {
  if (!grab) return;
  const { face, id, hint } = grab;
  grab = null;
  if (!hint) return;
  hint.remove();
  face.classList.remove('swiping');
  face.classList.toggle('settling', settle); // glides back (app.css)
  face.style.translate = '';
  try { face.releasePointerCapture(id); } catch { /* it was not captured, or is already let go */ }
}
// What shows in the space the row leaves: the way to go on, and what letting go will do.
function swipeHint(row, face, dir) {
  const hint = document.createElement('span');
  hint.className = `swipe-hint ${dir < 0 ? 'to-hide' : 'to-show'}`;
  hint.setAttribute('aria-hidden', 'true');
  hint.append(icon(dir < 0 ? 'eye-off' : 'eye'), dir < 0 ? '\u2039 Hide' : 'Show \u203a');
  hint.style.top = `${face.offsetTop}px`;
  hint.style.height = `${face.offsetHeight}px`;
  row.append(hint);
  return hint;
}
rootsEl.addEventListener('pointerdown', (event) => {
  letGo(false);
  if (event.pointerType === 'mouse' || !event.isPrimary) return;
  const face = event.target.closest('.tree .dir > summary, .tree .file');
  const row = face?.closest('.row');
  if (!row) return;
  face.classList.remove('settling');
  const dir = row.classList.contains('hidden-row') ? 1 : -1;
  grab = { face, row, id: event.pointerId, x: event.clientX, y: event.clientY, dir, state: 'waiting', hint: null };
});
rootsEl.addEventListener('pointermove', (event) => {
  if (!grab || event.pointerId !== grab.id) return;
  const dx = event.clientX - grab.x;
  const dy = event.clientY - grab.y;
  grab.state = gestureStep(grab.state, dx, dy, grab.dir);
  if (grab.state === 'off') return letGo();
  if (grab.state !== 'dragging') return;
  if (!grab.hint) {
    grab.hint = swipeHint(grab.row, grab.face, grab.dir);
    grab.face.classList.add('swiping');
    try { grab.face.setPointerCapture(grab.id); } catch { /* the finger is already gone */ }
  }
  grab.face.style.translate = `${grab.dir < 0 ? Math.min(0, dx) : Math.max(0, dx)}px 0`;
  grab.hint.classList.toggle('ready', gestureEnd('dragging', dx, grab.dir) === 'toggle');
});
rootsEl.addEventListener('pointerup', (event) => {
  if (!grab || event.pointerId !== grab.id) return;
  const { state: how, row, dir } = grab;
  const act = gestureEnd(how, event.clientX - grab.x, dir);
  if (how === 'dragging') swallowClick = performance.now() + 150; // it was a swipe, not a tap: its click follows at once
  letGo(act !== 'toggle');
  if (act === 'toggle') toggleHidden(row.dataset.root, row.dataset.path);
});
// The browser took the touch for itself (the list is being scrolled): the row goes back.
rootsEl.addEventListener('pointercancel', (event) => { if (grab && event.pointerId === grab.id) letGo(); });
rootsEl.addEventListener('click', (event) => {
  if (performance.now() > swallowClick) return;
  swallowClick = 0;
  event.preventDefault();
  event.stopPropagation();
}, true);
// While a row follows the finger the page does not scroll under it (iOS, where touch-action is not enough).
rootsEl.addEventListener('touchmove', (event) => {
  if (grab?.state === 'dragging' && event.cancelable) event.preventDefault();
}, { passive: false });

function markActive() {
  for (const button of rootsEl.querySelectorAll('.file')) {
    const active =
      !!state.current && button.dataset.root === state.current.root && button.dataset.path === state.current.path;
    button.classList.toggle('active', active);
    if (active) {
      button.setAttribute('aria-current', 'page');
      for (let d = button.closest('details'); d; d = d.parentElement.closest('details')) {
        if (!d.open && d.classList.contains('dir')) d.dataset.byNote = '1'; // see renderTree
        d.open = true;
      }
    } else button.removeAttribute('aria-current');
  }
}

async function removeRoot(root) {
  const what = root.github
    ? 'The repository on GitHub is not touched.'
    : root.kind === 'file' ? 'The file stays on disk.' : 'The folder and its files stay on disk.';
  const yes = await ask(`Remove "${root.name}" from md-reader?`, what, 'Remove');
  if (!yes) return;
  try {
    await backend.removeRoot(root.id);
  } catch (err) {
    await ask('It could not be removed', err.message);
    return;
  }
  if (state.current?.root === root.id) {
    closeDoc();
    history.replaceState(null, '', location.pathname);
  }
  dropKept(root.id);
  setRecent(without(state.recent, root.id));
  dropJumps(root.id);
  store.removeAll(`marks:${root.id}:`); // the highlights of its notes
  store.removeAll(`checks:${root.id}:`); // and the boxes ticked in them
  store.remove(openKey(root.id)); // and which of its folders were open
  store.remove(hiddenKey(root.id)); // or hidden
  shownHiddenOf.delete(root.id);
  await loadRoots();
  if (!state.current) showWelcome();
}

// A small in-page message box. With okLabel it asks a yes/no question; without, it only informs.
let askQueue = Promise.resolve();
function ask(title, text, okLabel) {
  // One box at a time: a second question waits for the first to close.
  const next = askQueue.then(() => showAsk(title, text, okLabel));
  askQueue = next.catch(() => {});
  return next;
}
function showAsk(title, text, okLabel) {
  const dialog = $('mdr-ask');
  $('mdr-ask-title').textContent = title;
  $('mdr-ask-text').textContent = text;
  $('mdr-ask-ok').textContent = okLabel || 'OK';
  $('mdr-ask-cancel').hidden = !okLabel;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
  });
}
$('mdr-ask-ok').addEventListener('click', () => $('mdr-ask').close('ok'));
$('mdr-ask-cancel').addEventListener('click', () => $('mdr-ask').close(''));

// ---------- Opening a note ----------

function showNotice(title, text, { error = false, action } = {}) {
  sheet.hidden = true;
  notice.className = error ? 'notice error' : 'notice';
  notice.replaceChildren(el('h2', { textContent: title }), el('p', { textContent: text }));
  if (action) notice.append(action);
}

function showWelcome() {
  if (!state.roots.length) {
    const add = el('button', { type: 'button', className: 'btn primary', textContent: 'Add notes' });
    add.addEventListener('click', () => $('mdr-sources').showModal());
    showNotice('Choose what to read', 'md-reader opens only the Markdown (.md) files of the folders and files you add.', { action: add });
  } else showNotice('Pick a note', 'Choose a Markdown file from the list on the left.');
}

function closeDoc() {
  state.stopWatch?.();
  state.stopWatch = null;
  state.current = null;
  state.folds = new Map();
  state.headings = [];
  state.html = '';
  state.toc = [];
  closeFind();
  sheet.hidden = true;
  sheet.replaceChildren();
  sheet.classList.remove('paged');
  sections.replaceChildren();
  applyMarks();
  crumb.replaceChildren();
  document.title = 'md-reader';
  markActive();
  renderRecent();
  syncTouch(); // a touch screen: the shell is back, with the list of notes
}

const scrollKey = (root, path) => `scroll:${root}:${path}`;

// Notes read in this session, by source and path (memory only, the last KEPT_MAX). A note
// that is kept shows at once when it is chosen again; it is then read again behind the note,
// and laid out again only if its text changed. The recent notes are read ahead (warmRecent),
// so the first change to one of them is as fast.
const KEPT_MAX = 34;
const keptDocs = new Map();
const warmed = new Set(); // read ahead once, also when that failed
const keptKey = (root, path) => `${root}\n${path}`;
function keepDoc(root, path, file) {
  for (const key of new Set([keptKey(root, path), keptKey(root, file.path)])) {
    keptDocs.delete(key); // last used, last to go
    keptDocs.set(key, file);
  }
  while (keptDocs.size > KEPT_MAX) keptDocs.delete(keptDocs.keys().next().value);
}
function dropKept(root) {
  for (const key of [...keptDocs.keys()]) if (key.startsWith(`${root}\n`)) keptDocs.delete(key);
  dropSearched(root);
}
// `keep`: false for a note that is only read (the search in all notes): it does not push the
// notes that were opened out of the kept ones, but a kept copy of it is brought up to date.
async function readFresh(root, path, { keep = true } = {}) {
  const file = await backend.readDoc(root, path);
  if (!keep && !keptDocs.has(keptKey(root, path))) return file;
  if (state.roots.some((r) => r.id === root)) keepDoc(root, path, file); // not of a source removed meanwhile
  return file;
}
// The kept copy was shown: the note as it is now, behind it. A note that is gone (GitHub
// says so; on this computer, any failure) is no longer kept and says so in place of its text;
// another failure changes nothing (the network may only be down).
async function refreshKept(root, path, shown) {
  const open = () => state.current?.root === root && state.current?.path === shown.path;
  let file;
  try {
    file = await readFresh(root, path);
  } catch (err) {
    if (!err?.notFound && state.roots.find((r) => r.id === root)?.github) return;
    for (const key of [keptKey(root, path), keptKey(root, shown.path)]) keptDocs.delete(key);
    if (open()) openDoc(root, path);
    return;
  }
  if (file.source === shown.source && file.path === shown.path) return;
  await layoutQueue; // the kept copy is on the sheet, at its place
  if (open()) openDoc(root, path, { keepScroll: true, file });
}
// Reads the recent notes that are not kept yet, one after the other, when the page is idle.
let warming = false;
async function warmRecent() {
  if (warming) return;
  warming = true;
  try {
    for (;;) {
      const next = state.recent.find((n) => {
        const key = keptKey(n.root, n.path);
        return !keptDocs.has(key) && !warmed.has(key) && state.roots.some((r) => r.id === n.root);
      });
      if (!next) break;
      warmed.add(keptKey(next.root, next.path));
      await new Promise((resolve) => (window.requestIdleCallback ? requestIdleCallback(resolve, { timeout: 2000 }) : setTimeout(resolve, 200)));
      await readFresh(next.root, next.path).catch(() => {});
    }
  } finally {
    warming = false;
  }
}

// `place`: the reading place to show, instead of the one kept for the note ("Jump back").
// `file`: the note as it was just read, instead of reading it (refreshKept).
async function openDoc(root, path, { push = false, hash = '', keepScroll = false, place, file: given } = {}) {
  let doc;
  try {
    // A live reload reads the note again; a note that was chosen shows its kept copy first.
    const known = given || keepScroll ? null : keptDocs.get(keptKey(root, path));
    const file = given ?? known ?? await readFresh(root, path);
    if (known) refreshKept(root, path, known);
    doc = {
      path: file.path,
      ...render(file.source, {
        docRel: file.path,
        assetUrl: (rel) => backend.assetUrl(root, rel),
        docUrl: (rel) => docUrl(root, rel),
      }),
    };
  } catch (err) {
    if (keepScroll) return; // a failed live reload leaves the note on screen
    closeDoc();
    showNotice('This note cannot be opened', err.message, { error: true });
    return;
  }
  const sameDoc = state.current?.root === root && state.current?.path === doc.path;
  const kept = keepScroll && sameDoc ? readingPlace() : null;
  if (!sameDoc) state.folds = new Map(); // which folded text is open belongs to the note
  state.current = { root, path: doc.path };
  state.html = doc.html;
  state.toc = doc.toc;

  sheet.hidden = false;
  syncTouch({ again: false }); // a touch screen: full screen, before the note is laid out for it
  notice.replaceChildren();
  document.title = `${doc.title} · md-reader`;
  const rootInfo = state.roots.find((r) => r.id === root);
  // A single file is its own entry: its name is not repeated.
  crumb.replaceChildren(
    el('span', { className: 'crumb-root', textContent: rootInfo && rootInfo.kind !== 'file' ? `${rootInfo.name} / ` : '' }),
    el('b', { textContent: doc.path }),
  );
  crumb.title = !rootInfo ? doc.path : rootInfo.kind === 'file' ? rootInfo.path : `${rootInfo.path}/${doc.path}`;
  markActive();
  labelJumpBack();
  store.set('last', state.current);
  if (!keepScroll) setRecent(visit(state.recent, state.current)); // a live reload is not a visit
  else renderRecent();
  warmRecent();

  const url = docUrl(root, doc.path) + hash;
  if (push) history.pushState(null, '', url);
  else if (!keepScroll) history.replaceState(null, '', url);

  await layout({
    after() {
      if (state.html !== doc.html) return; // another note was opened meanwhile
      const id = hash && decodeURIComponent(hash.slice(1));
      const target = id && document.getElementById(id);
      if (keepScroll && sameDoc) showPlace(kept);
      else if (target) showRevealed(target, id);
      else showPlace(place !== undefined ? place : store.get(scrollKey(root, doc.path), null));
    },
  });
  if (state.current?.root !== root || state.current?.path !== doc.path) return;
  if (!sameDoc || !state.stopWatch) watch(root, doc.path);
}

function watch(root, path) {
  state.stopWatch?.();
  state.stopWatch = backend.watch(root, path, () => {
    if (state.current?.root === root && state.current?.path === path) openDoc(root, path, { keepScroll: true });
  });
}

// ---------- Continuous view and pages view ----------
// The note is always laid out from the rendered HTML: as one sheet, or cut into pages.

// The blocks that exist once in both views (the second half of a block cut by a page is `.cont`).
const PLACES = ['p', 'li', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'summary'].map((tag) => `${tag}:not(.cont)`).join(', ') + ', tbody > tr, img';
const places = () => [...sheet.querySelectorAll(PLACES)];

// The first block on screen and how far its top is from the top of the desk, so the same block
// can be shown at the same height after a new layout, in either view. null: the top of the note.
// In book mode it is the first block of the first page on screen.
function readingPlace() {
  const box = desk.getBoundingClientRect();
  const all = places();
  if (isBook()) {
    if (desk.scrollLeft < 4) return null;
    const index = all.findIndex((node) => node.getBoundingClientRect().right > box.left + 1);
    return index < 0 ? null : { index, offset: 0 };
  }
  if (desk.scrollTop < 4) return null;
  const index = all.findIndex((node) => node.getBoundingClientRect().bottom > box.top + 1);
  return index < 0 ? null : { index, offset: Math.round(all[index].getBoundingClientRect().top - box.top) };
}

function showPlace(place) {
  const book = isBook();
  // The desk moves one way only: whatever the other view left behind is undone.
  if (book) desk.scrollTop = 0;
  else desk.scrollLeft = 0;
  if (typeof place === 'number' && !book) desk.scrollTop = place; // stored by an older version
  const there = place && typeof place === 'object' && places()[place.index];
  const node = there && seenFor(there); // folded away since: the line that opens it
  if (!node) {
    if (!place) desk.scrollTo(0, 0);
    return;
  }
  if (book) return showPageOf(node);
  const box = node.getBoundingClientRect();
  // A long block may have been cut by a page since: never scroll past its own end.
  const offset = Math.max(Number(place.offset) || 0, 24 - box.height);
  desk.scrollTop += box.top - desk.getBoundingClientRect().top - offset;
}

// Book mode: brings the page that holds `node` on screen.
function showPageOf(node) {
  const page = node.closest('.page');
  if (page) desk.scrollLeft += page.getBoundingClientRect().left - desk.getBoundingClientRect().left;
}

const showNode = (node) => (isBook() ? showPageOf(node) : node.scrollIntoView());

function whenImagesLoaded(within, limit) {
  const images = [...within.querySelectorAll('img')];
  for (const img of images) img.loading = 'eager';
  const loaded = images
    .filter((img) => !img.complete)
    .map((img) => new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
    }));
  return Promise.race([Promise.all(loaded), new Promise((resolve) => setTimeout(resolve, limit))]);
}

// Images of a private GitHub repository, where the page itself has to fetch them (backend.js).
// Resolves when they have their addresses, or after `limit` ms.
function fillImages(root, limit = 4000) {
  const filled = backend.fillImages?.(root);
  return filled ? Promise.race([filled, new Promise((resolve) => setTimeout(resolve, limit))]) : Promise.resolve();
}

// ---------- Folded text ----------
// <details class="fold"> in the note (render.js). Which ones the reader opened or closed is
// kept while the note is open (`state.folds`, by their order in the note; memory only), and
// put back by every layout: applyFolds() runs on the sheet, and on the copy the pages are cut
// from, so an open fold is cut with its text. In pages view a fold that opens or closes
// changes the height of the note: the pages are cut again.
const folds = () => [...sheet.querySelectorAll('details.fold')];
function applyFolds(root) {
  root.querySelectorAll('details.fold').forEach((fold, index) => {
    if (state.folds.has(index)) fold.open = state.folds.get(index);
    fold.dataset.was = String(fold.open); // tells the reader's own toggle from this one
  });
}
function foldChanged() {
  if (sheet.classList.contains('paged')) return relayout();
  updateSpy();
  placeJumpBack();
  return null;
}
// In pages view the app opens and closes a fold itself: the browser would open it at once,
// spill it over its page, and only then say so. Here the pages are cut first and the fold
// shows open with them. Enter and Space on the line come as a click too.
sheet.addEventListener('click', (event) => {
  if (!sheet.classList.contains('paged') || event.defaultPrevented) return;
  const line = event.target.closest?.('details.fold > summary');
  if (!line || event.target.closest('a, button, input')) return;
  event.preventDefault();
  const fold = line.parentElement;
  state.folds.set(folds().indexOf(fold), !fold.open);
  relayout();
});
// `toggle` does not bubble: it is caught on the way down.
sheet.addEventListener('toggle', (event) => {
  const fold = event.target;
  if (!fold.matches?.('details.fold') || fold.dataset.was === String(fold.open)) return;
  fold.dataset.was = String(fold.open);
  state.folds.set(folds().indexOf(fold), fold.open);
  foldChanged();
}, true);
// The closed folds a node is folded away in, the outermost first. The line that opens a fold
// is not inside it.
function closedFolds(node) {
  const out = [];
  let from = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  for (let fold = from?.closest('details.fold'); fold; fold = from?.closest('details.fold')) {
    if (!fold.open && from.closest('summary')?.parentElement !== fold) out.unshift(fold);
    from = fold.parentElement;
  }
  return out;
}
// What is seen of a node: itself, or the line that opens the fold it is folded away in.
const seenFor = (node) => closedFolds(node)[0]?.querySelector(':scope > summary') ?? node;
// Opens the folds around a node (a match of the search, a highlight, a heading that was
// asked for). Returns null when the node can be shown now, or, in pages view, a promise for
// the new layout: the node is then no longer in the note and has to be found again.
function reveal(node) {
  const shut = closedFolds(node);
  if (!shut.length) return null;
  const all = folds();
  const paged = sheet.classList.contains('paged');
  for (const fold of shut) {
    state.folds.set(all.indexOf(fold), true);
    if (paged) continue; // the new pages show it open (see the click on a fold's line)
    fold.open = true;
    fold.dataset.was = 'true';
  }
  return foldChanged();
}
// Shows the element with this id, out of its fold if it is in one.
function showRevealed(target, id) {
  const again = reveal(target);
  if (!again) return showNode(target);
  return again.then(() => {
    const now = document.getElementById(id);
    if (now) showNode(now);
  });
}
// A link to a heading of this note, in the note or in the outline. The browser follows it
// itself; one into folded text is opened first, and in pages view shown by hand, after the
// pages are cut again. Returns whether it was shown by hand.
function followHash(link, event) {
  const id = decodeURIComponent(link.getAttribute('href').slice(1));
  const target = id && document.getElementById(id);
  const again = target && sheet.contains(target) ? reveal(target) : null;
  if (!again) return false;
  event.preventDefault();
  const from = here();
  again.then(() => {
    const now = document.getElementById(id);
    if (now) showNode(now);
    noteJump(from);
  });
  return true;
}

function showContinuous() {
  // The HTML comes from render.js, which does not pass a note's raw HTML through.
  sheet.innerHTML = state.html;
  sheet.classList.remove('paged');
  applyFolds(sheet);
  addCopyButtons(sheet);
  fillImages(sheet);
  renderOutline(state.toc);
}

// Cuts the pages in a copy of the sheet that is laid out but not shown, then swaps them in, so
// the note on screen does not flash while pictures load.
async function showPages() {
  const html = state.html;
  const work = sheet.cloneNode(false);
  work.removeAttribute('id');
  work.hidden = false;
  work.classList.remove('paged');
  work.innerHTML = html;
  applyFolds(work);
  addCopyButtons(work);
  const holder = el('div', { className: 'measure' }, [work]);
  desk.append(holder);
  try {
    // A page can only be cut right once the height of every picture is known.
    await fillImages(work);
    await whenImagesLoaded(work, 4000);
    if (document.fonts?.status === 'loading') await document.fonts.ready;
    if (state.html !== html) return; // closed, or another note was opened meanwhile
    paginate(work);
    sheet.replaceChildren(...work.childNodes);
    sheet.classList.add('paged');
  } finally {
    holder.remove();
  }
  renderOutline(state.toc);
  // A picture that arrives after the wait above changes the height of its page.
  for (const img of sheet.querySelectorAll('img')) {
    if (!img.complete) img.addEventListener('load', () => relayoutSoon(), { once: true });
  }
}

// Code blocks: a button in the corner copies the code. It floats at the start of the block, so
// the first lines of code end before it instead of running under it. That changes where
// lines break: it is added before the pages are cut. Print hides it (app.css).
function addCopyButtons(root) {
  for (const pre of root.querySelectorAll('pre')) {
    const button = el('button', { type: 'button', className: 'copy-btn', title: 'Copy the code' }, [icon('copy')]);
    button.setAttribute('aria-label', 'Copy the code');
    pre.prepend(button);
  }
}
const pieceText = (pre) => [...pre.childNodes].filter((node) => !node.classList?.contains('copy-btn')).map((node) => node.textContent).join('');
// The text of a code block. In pages view a block cut by a page goes on at the top of the next.
function codeText(pre) {
  let text = pieceText(pre);
  for (let piece = pre; ;) {
    const body = piece.parentElement;
    const next = body.matches('.page-body') && piece === body.lastElementChild && body.closest('.page').nextElementSibling?.querySelector('.page-body > :first-child');
    if (!next || !next.matches('pre.cont')) break;
    text += (text.endsWith('\n') ? '' : '\n') + pieceText(next);
    piece = next;
  }
  return text.replace(/\n$/, '');
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // No clipboard access for the page (an older web view): copy a selection instead.
    const area = el('textarea', { value: text, className: 'copy-area', readOnly: true });
    document.body.append(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    if (!done) throw new Error('The code could not be copied.');
  }
}
sheet.addEventListener('click', (event) => {
  const button = event.target.closest('.copy-btn');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation(); // not a tap on the note
  copyText(codeText(button.parentElement)).then(
    () => {
      button.replaceChildren(icon('check'));
      button.classList.add('done');
      setTimeout(() => {
        button.replaceChildren(icon('copy'));
        button.classList.remove('done');
      }, 1500);
    },
    (err) => ask('The code could not be copied', err.message),
  );
});

// One layout at a time. `keepPlace` stays at the block being read, `place` goes to one read
// earlier; `after` runs once the note is on the sheet (to scroll). `paged` can be forced
// (printing uses one sheet).
let layoutQueue = Promise.resolve();
function layout({ paged = state.paged, keepPlace = false, place, after } = {}) {
  const task = layoutQueue.then(async () => {
    const at = place !== undefined ? place : keepPlace ? readingPlace() : undefined;
    if (paged && state.html) await showPages();
    else showContinuous();
    if (at !== undefined) showPlace(at);
    after?.();
    applyMarks(); // the note's text is new nodes
    applyChecks(); // and its boxes new ones
    if (find.open) runFind({ keep: true });
    lastWidth = sheet.getBoundingClientRect().width;
    updateSpy();
    placeJumpBack();
  });
  layoutQueue = task.catch(() => {});
  return task;
}

const relayout = () => (state.current ? layout({ keepPlace: true }) : Promise.resolve());
// Cuts the pages again in a moment. `ifResized`: only if the sheet still has another width
// than at the last layout (a layout that ran meanwhile has dealt with it).
let relayoutTimer = null;
let relayoutAnyway = false;
function relayoutSoon(ifResized = false) {
  relayoutAnyway ||= !ifResized;
  clearTimeout(relayoutTimer);
  relayoutTimer = setTimeout(() => {
    const anyway = relayoutAnyway;
    relayoutAnyway = false;
    if (!sheet.classList.contains('paged')) return;
    if (anyway || Math.abs(sheet.getBoundingClientRect().width - lastWidth) >= 1) relayout();
  }, 300);
}

// A narrower or wider sheet (small window, zoom) wraps the text differently: cut the pages again.
// Not in book mode, where the pages have the size of the screen (fit() below sees to it).
let lastWidth = 0;
new ResizeObserver(() => {
  if (!sheet.classList.contains('paged') || isBook()) return;
  if (Math.abs(sheet.getBoundingClientRect().width - lastWidth) >= 1) relayoutSoon(true);
}).observe(sheet);

// Book mode: the page on screen, counted from 0. A page counts once half of it is in.
function shownPage() {
  const box = desk.getBoundingClientRect();
  return currentPage(sheet, box.left + box.width / 2, true) - 1;
}

function setView(paged) {
  const place = readingPlace();
  state.paged = paged;
  if (!trying) store.set('view', paged ? 'pages' : 'continuous'); // else kept by "Save" only
  showView();
  fit(); // in full screen, pages view is book mode
  return state.current ? layout({ place }) : Promise.resolve();
}
// The choice sits in the "View, fonts and colours" panel.
function showView() {
  $('mdr-view-continuous').setAttribute('aria-pressed', String(!state.paged));
  $('mdr-view-pages').setAttribute('aria-pressed', String(state.paged));
}
$('mdr-view-continuous').addEventListener('click', () => state.paged && setView(false));
$('mdr-view-pages').addEventListener('click', () => state.paged || setView(true));

// One page further or back. In book mode: the next or the previous page, sideways.
// Otherwise one page down or up, or one screen when a page is taller than the
// window (large zoom), so no part of a page is skipped.
let turning = null; // book mode: where a turn that is still gliding will end
let turnTimer = null;
function turnPage(step) {
  if (isBook()) {
    const pages = [...sheet.children];
    const index = Math.min(Math.max((turning ?? shownPage()) + step, 0), pages.length - 1);
    turning = index;
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => (turning = null), 500);
    const left = desk.scrollLeft + pages[index].getBoundingClientRect().left - desk.getBoundingClientRect().left;
    desk.scrollTo({ left, behavior: calm() ? 'auto' : 'smooth' });
    return;
  }
  const top = desk.getBoundingClientRect().top + 12;
  const screen = desk.clientHeight - 40;
  const tops = [...sheet.children].map((page) => page.getBoundingClientRect().top);
  if (step > 0) {
    const next = tops.find((t) => t > top + 4);
    desk.scrollTop += next === undefined ? screen : Math.min(screen, next - top);
  } else {
    const previous = tops.findLast((t) => t < top - 4);
    desk.scrollTop -= previous === undefined ? screen : Math.min(screen, top - previous);
  }
}
// Page Up and Page Down in pages view; in book mode also the arrows and the space bar.
document.addEventListener('keydown', (event) => {
  if (!sheet.classList.contains('paged') || event.ctrlKey || event.metaKey || event.altKey) return;
  if (document.querySelector('dialog[open]') || event.target.closest?.('input, textarea, select, button, a')) return;
  const keys = { PageDown: 1, PageUp: -1 };
  if (isBook()) Object.assign(keys, { ArrowRight: 1, ArrowLeft: -1, ' ': event.shiftKey ? -1 : 1 });
  const step = keys[event.key];
  if (!step) return;
  event.preventDefault();
  turnPage(step);
});

// ---------- Outline ----------

function renderOutline(toc) {
  const items = toc.filter((h) => h.level <= 3);
  sections.replaceChildren();
  state.headings = [];
  if (items.length < 2) return void sections.append(el('p', { className: 'outline-empty', textContent: 'This note has no sections.' }));
  for (const h of items) {
    const link = el('a', { href: `#${h.id}`, className: `lvl-${h.level}`, textContent: h.text });
    sections.append(link);
    const target = document.getElementById(h.id);
    if (target) state.headings.push({ target, link });
  }
}

function updateSpy() {
  if (!state.headings.length) return;
  const box = desk.getBoundingClientRect();
  const book = isBook();
  // Passed: above a line near the top of the desk; in book mode, on a page that is on screen
  // or before it.
  const passed = (node) => (book ? node.getBoundingClientRect().left < box.right - 1 : node.getBoundingClientRect().top <= box.top + 60);
  let current = state.headings[0];
  for (const h of state.headings) {
    if (passed(h.target)) current = h;
    else break;
  }
  for (const h of state.headings) h.link.classList.toggle('current', h === current);
  if (!sections.hidden && !outline.matches(':hover')) current.link.scrollIntoView({ block: 'nearest' });
}

let scrollTimer = null;
desk.addEventListener(
  'scroll',
  () => {
    updateSpy();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (state.current) store.set(scrollKey(state.current.root, state.current.path), readingPlace());
    }, 200);
  },
  { passive: true },
);

// Links between notes open in place instead of reloading the app. In the desktop app, web links
// are handed to the system browser.
sheet.addEventListener('click', (event) => {
  if (event.button !== 0) return;
  const link = event.target.closest('a');
  if (!link) return;
  // A browser opens a Ctrl/Shift-click in a new tab; the desktop app has one window.
  const newTab = backend.kind !== 'tauri' && (event.ctrlKey || event.metaKey || event.shiftKey);
  if (link.dataset.doc && !newTab) {
    event.preventDefault();
    noteJump(here(), { left: true });
    openDoc(state.current.root, link.dataset.doc, { push: true, hash: new URL(link.href).hash });
  } else if (link.getAttribute('href')?.startsWith('#') && !newTab) {
    if (!followHash(link, event)) jumpSoon(); // a heading of this note: the browser goes there itself
  } else if (link.target === '_blank' && backend.openExternal) {
    event.preventDefault();
    backend.openExternal(link.href).catch((err) => ask('The link could not be opened', err.message));
  }
});

// ---------- Jump back ----------
// A link, a section or a highlight chosen in the right panel, or a search takes the reader
// away from the line they were at. The place left is kept (jumps.js: a stack, in memory only)
// and an arrow at the top left of the note leads back to it, one jump at a time, for two
// minutes after the last jump. Code that jumps calls noteJump() with the place read before
// anything moved; choosing a note in a list is no jump, and forgets the stack.

const JUMP_TIME = 120000;
const jumpButton = $('mdr-jump-back');
let jumps = [];
let jumpTimer = null;

const here = () => (state.current ? { ...state.current, place: readingPlace() } : null);

// `from`: where the reader was. Nothing is kept if they are still there, unless `left` says
// that they are about to leave (another note is being opened).
function noteJump(from, { left = false } = {}) {
  if (!from || (!left && samePlace(from, here()))) return;
  jumps = pushJump(jumps, from);
  showJumpBack();
}
// For a jump that the browser makes itself, by following a link to a heading: after it.
function jumpSoon() {
  const from = here();
  requestAnimationFrame(() => noteJump(from));
}

function labelJumpBack() {
  const step = jumps.at(-1);
  if (!step) return;
  const other = step.root !== state.current?.root || step.path !== state.current?.path;
  const text = other ? `Back to where you were, in ${step.path.split('/').pop()}` : 'Back to where you were';
  jumpButton.title = text;
  jumpButton.setAttribute('aria-label', text);
}
// The arrow goes beside the text: its right edge 55px left of the column of text, in the
// margin of the note. Where that margin has no room for it (a phone held upright) it would
// lie on the text: it goes to the bottom left corner instead (`low`, app.css).
function placeJumpBack() {
  if (jumpButton.hidden) return;
  const slot = jumpButton.parentElement;
  slot.classList.remove('low'); // measured where it is beside the text
  const left = desk.getBoundingClientRect().left;
  // Pages lie side by side in a book: the one on screen.
  const box = [...sheet.querySelectorAll(':scope > .page')].find((page) => page.getBoundingClientRect().right > left + 1) ?? sheet;
  const text = box.getBoundingClientRect().left + parseFloat(getComputedStyle(box).paddingLeft) * currentZoom();
  const start = slot.getBoundingClientRect().left;
  const width = jumpButton.offsetWidth;
  // Further from the text on a screen held sideways.
  const gap = matchMedia('(orientation: landscape)').matches ? 233 : 55;
  slot.style.setProperty('--jump-x', `${Math.round(text - start - gap - width)}px`);
  // 13 from the edge and 8 from the text is the least it needs.
  slot.classList.toggle('low', text - start < 13 + width + 8);
}
// The arrow, for two minutes from now.
function showJumpBack() {
  labelJumpBack();
  jumpButton.hidden = false;
  placeJumpBack();
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(clearJumps, JUMP_TIME);
}
function clearJumps() {
  clearTimeout(jumpTimer);
  jumps = [];
  if (document.activeElement === jumpButton) desk.focus({ preventScroll: true });
  jumpButton.hidden = true;
}
// A source was removed: its steps lead nowhere.
function dropJumps(root) {
  jumps = withoutRoot(jumps, root);
  if (jumps.length) labelJumpBack();
  else clearJumps();
}

function jumpBack() {
  let step;
  do ({ step, rest: jumps } = popJump(jumps));
  while (step && !state.roots.some((r) => r.id === step.root));
  if (step) {
    find.noted = false; // a search that goes on from here leaves a step again
    if (step.root === state.current?.root && step.path === state.current?.path) showPlace(step.place);
    else openDoc(step.root, step.path, { push: true, place: step.place });
  }
  if (jumps.length) showJumpBack();
  else clearJumps();
}
jumpButton.addEventListener('click', jumpBack);

// In full screen the bar lies over the top of the note: the arrow goes below it (app.css).
new ResizeObserver(() => app.style.setProperty('--bar-h', `${$('mdr-bar').offsetHeight}px`)).observe($('mdr-bar'));
// A panel, the window or the zoom changed where the text begins.
const jumpPlacer = new ResizeObserver(placeJumpBack);
jumpPlacer.observe(desk);
jumpPlacer.observe(sheet);

// ---------- Zoom and panels ----------

const ZOOM_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2];
let zoomNow = 1; // the zoom in use: the stored one, or the one being tried in the settings dialog
function setZoom(value) {
  const zoom = Math.min(2, Math.max(0.7, Number(value) || 1));
  $('mdr-zoom-reset').textContent = `${Math.round(zoom * 100)}%`;
  zoomNow = zoom;
  if (!trying) store.set('zoom', zoom); // else kept by "Save" only
  if (isFull()) return void refit(); // the book's pages are cut again for the new size
  sheet.style.zoom = zoom;
  updateSpy();
}
const currentZoom = () => Number(sheet.style.zoom) || 1;
const zoomIn = () => setZoom(ZOOM_STEPS.find((z) => z > currentZoom() + 0.001) ?? 2);
const zoomOut = () => setZoom([...ZOOM_STEPS].reverse().find((z) => z < currentZoom() - 0.001) ?? 0.7);
$('mdr-zoom-in').addEventListener('click', zoomIn);
$('mdr-zoom-out').addEventListener('click', zoomOut);
$('mdr-zoom-reset').addEventListener('click', () => setZoom(1));

// The two panels: the list of notes ('sidebar') and the outline. Where a panel lies over the
// note it is only opened for a moment, so that is not remembered as the user's choice.
const overlays = (name) => (name === 'sidebar' ? isNarrow() : outlineOverlays());
const panelShown = (name) => !app.classList.contains(`no-${name}`);
function showPanel(name, shown, keep = !overlays(name)) {
  app.classList.toggle(`no-${name}`, !shown);
  $(`mdr-toggle-${name}`).setAttribute('aria-pressed', String(shown));
  if (keep) store.set(`no-${name}`, !shown);
}
const panelAtStart = (name) => !overlays(name) && !store.get(`no-${name}`, false);
$('mdr-toggle-sidebar').addEventListener('click', () => showPanel('sidebar', !panelShown('sidebar')));
// In full screen the outline lies over the note (`.sections`), whatever the width.
const outlineButton = $('mdr-toggle-outline');
outlineButton.addEventListener('click', () => {
  if (isFull()) outlineButton.setAttribute('aria-pressed', String(app.classList.toggle('sections')));
  else showPanel('outline', !panelShown('outline'));
});
function closeSections() {
  app.classList.remove('sections');
  if (isFull()) outlineButton.setAttribute('aria-pressed', 'false');
}
// A section or a highlight was chosen: an outline over the note has done its work. In full
// screen the bar goes too, which would lie over the place that was asked for.
function outlineDone() {
  if (isFull()) {
    closeSections();
    app.classList.remove('chrome');
    closeFind();
  } else if (outlineOverlays() && isTouch()) showPanel('outline', false);
}
// A panel that lies over the note: a tap on the note puts it away. That tap does nothing
// else: it must not also follow a link or press a button under it.
document.querySelector('.main').addEventListener('click', (event) => {
  if (event.target.closest('#mdr-toggle-sidebar, #mdr-toggle-outline, #mdr-crumb, #mdr-recent, #mdr-recent-list')) return;
  const open = isFull() ? [] : ['sidebar', 'outline'].filter((name) => overlays(name) && panelShown(name));
  if (!open.length && !app.classList.contains('list') && !app.classList.contains('sections')) return;
  event.preventDefault();
  event.stopPropagation();
  for (const name of open) showPanel(name, false);
  app.classList.remove('list');
  closeSections();
}, true);
// The name of the open note brings the list of notes, to choose another. In full screen the
// list lies over the note (`.list`) until a note is chosen or the note is tapped.
crumb.addEventListener('click', () => {
  if (isFull()) app.classList.toggle('list');
  else showPanel('sidebar', !panelShown('sidebar'));
});
// On a touch screen the outline over the note has done its work once a heading is chosen.
outline.addEventListener('click', (event) => {
  const link = event.target.closest('a');
  if (!link) return;
  if (!followHash(link, event)) jumpSoon(); // the browser follows the link itself
  outlineDone();
});
// The window crosses one of the widths (turned tablet, resized window): a panel that would
// now lie over the note is put away; one that has its own column again is as it was chosen.
NARROW.addEventListener('change', () => showPanel('sidebar', panelAtStart('sidebar'), false));
OUTLINE_OVER.addEventListener('change', () => showPanel('outline', panelAtStart('outline'), false));

// ---------- Fonts and colours ----------
// A setting is only ever a CSS custom property on the sheet (study.css) or the page (app.css).

// The dialog tries: every change shows at once in the note behind it, and only "Save" keeps
// it. Any other way out (Cancel, Escape, a click outside) puts back what was there when the
// dialog opened: `trying` holds that, and is null while the dialog is closed. The view and
// the zoom sit in the dialog, so they follow the same rule (setView and setZoom do not store
// while `trying` is set).

let settings = normalize(null);
let applied = [];
let trying = null; // { settings, paged, zoom } as they were when the dialog opened

function applySettings() {
  for (const [target, name] of applied) target.style.removeProperty(name);
  applied = [];
  const vars = variables(settings);
  const page = document.documentElement;
  page.style.colorScheme = vars.scheme;
  for (const [name, value] of Object.entries(vars.sheet)) {
    sheet.style.setProperty(name, value);
    applied.push([sheet, name]);
  }
  for (const [name, value] of Object.entries(vars.ui)) {
    page.style.setProperty(name, value);
    applied.push([page, name]);
  }
  // The printed page is filled with the paper colour (see @media print in app.css).
  page.style.setProperty('--print-paper', getComputedStyle(sheet).getPropertyValue('--paper').trim());
  showThemeColor();
  updateSpy();
}

// The colour a browser gives its own bars around the page: the shell's, or the paper's in full screen.
function showThemeColor() {
  const style = getComputedStyle(document.documentElement);
  $('mdr-theme-color').content = style.getPropertyValue(isFull() ? '--print-paper' : '--ui-bg').trim();
}

function changeSettings(patch) {
  settings = normalize({ ...settings, ...patch });
  applySettings();
  fillSettingsForm();
  $('mdr-settings-error').textContent = '';
  // Another font, size, margin or line spacing moves the page breaks.
  relayoutSoon();
}

// "Save": what is shown is kept, and the dialog closes. If it cannot be written the dialog
// stays open and says so.
async function saveSettings() {
  if (!trying) return;
  $('mdr-settings-error').textContent = '';
  try {
    await backend.saveSettings(settings);
  } catch (err) {
    $('mdr-settings-error').textContent = `Not saved: ${err.message}`;
    return;
  }
  trying = null;
  store.set('view', state.paged ? 'pages' : 'continuous');
  store.set('zoom', zoomNow);
  $('mdr-settings').close();
}

// The dialog closed without "Save": everything is as it was when it opened.
function undoSettings() {
  if (!trying) return;
  const was = trying;
  trying = null;
  const changed = JSON.stringify(settings) !== JSON.stringify(was.settings);
  settings = was.settings;
  if (changed) applySettings();
  if (zoomNow !== was.zoom) setZoom(was.zoom);
  if (state.paged !== was.paged) setView(was.paged); // lays the note out again
  else if (changed) relayoutSoon();
}

function fillSelect(select, table) {
  select.replaceChildren(...Object.entries(table).map(([value, { label }]) => el('option', { value, textContent: label })));
}

function fillSettingsForm() {
  $('mdr-set-preset').value = settings.preset;
  $('mdr-set-body').value = settings.body;
  $('mdr-set-head').value = settings.head;
  $('mdr-set-mono').value = settings.mono;
  $('mdr-set-size').value = settings.size;
  $('mdr-set-size-value').textContent = `${settings.size} pt`;
  $('mdr-set-margins').value = settings.margins;
  $('mdr-set-margins-value').textContent = `${Math.round(settings.margins * 100)}%`;
  $('mdr-set-leading').value = shownLeading(settings);
  $('mdr-set-leading-value').textContent = shownLeading(settings).toFixed(2);
  $('mdr-set-justify-off').setAttribute('aria-pressed', String(!settings.justify));
  $('mdr-set-justify-on').setAttribute('aria-pressed', String(settings.justify));
  for (const name of Object.keys(COLORS)) {
    $(`mdr-set-color-${name}`).value = shownColor(settings, name);
    $(`mdr-set-color-${name}-reset`).hidden = !settings.colors[name];
  }
}

function buildSettingsForm() {
  fillSelect($('mdr-set-preset'), PRESETS);
  fillSelect($('mdr-set-body'), FONTS.body);
  fillSelect($('mdr-set-head'), FONTS.head);
  fillSelect($('mdr-set-mono'), FONTS.mono);
  Object.assign($('mdr-set-size'), { min: SIZE.min, max: SIZE.max, step: SIZE.step });
  Object.assign($('mdr-set-margins'), { min: MARGINS.min, max: MARGINS.max, step: MARGINS.step });
  Object.assign($('mdr-set-leading'), { min: LEADING.min, max: LEADING.max, step: LEADING.step });
  // Choosing a look starts from that look's own colours and line spacing.
  $('mdr-set-preset').addEventListener('change', (e) => changeSettings({ preset: e.target.value, colors: {}, leading: null }));
  $('mdr-set-margins').addEventListener('input', (e) => changeSettings({ margins: Number(e.target.value) }));
  $('mdr-set-leading').addEventListener('input', (e) => changeSettings({ leading: Number(e.target.value) }));
  $('mdr-set-justify-off').addEventListener('click', () => changeSettings({ justify: false }));
  $('mdr-set-justify-on').addEventListener('click', () => changeSettings({ justify: true }));
  for (const key of ['body', 'head', 'mono']) {
    $(`mdr-set-${key}`).addEventListener('change', (e) => changeSettings({ [key]: e.target.value }));
  }
  $('mdr-set-size').addEventListener('input', (e) => changeSettings({ size: Number(e.target.value) }));
  for (const [name, { label }] of Object.entries(COLORS)) {
    const input = el('input', { type: 'color', id: `mdr-set-color-${name}` });
    const reset = el('button', { type: 'button', className: 'btn', id: `mdr-set-color-${name}-reset`, textContent: 'Reset' });
    input.addEventListener('input', () => changeSettings({ colors: { ...settings.colors, [name]: input.value } }));
    reset.addEventListener('click', () => {
      const colors = { ...settings.colors };
      delete colors[name];
      changeSettings({ colors });
    });
    $('mdr-set-colors').append(
      el('label', { htmlFor: input.id, textContent: label }),
      el('div', { className: 'settings-color' }, [input, reset]),
    );
  }
  $('mdr-settings-open').addEventListener('click', () => {
    fillSettingsForm();
    // preparePrint(); // Print is switched off: see "Print" below
    $('mdr-settings-error').textContent = '';
    trying = { settings, paged: state.paged, zoom: zoomNow };
    $('mdr-settings').showModal();
  });
  const dialog = $('mdr-settings');
  $('mdr-settings-save').addEventListener('click', saveSettings);
  $('mdr-settings-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', undoSettings); // after "Save" there is nothing to undo
  // A click outside closes it: `closedby="any"` in index.html, and by hand where a browser
  // does not know the attribute (Safari, WebKitGTK). A click on the backdrop has the dialog
  // itself as target; the place tells it from a click on the dialog's own padding.
  closeOnOutside(dialog);
  $('mdr-settings-reset').addEventListener('click', () => changeSettings({ ...DEFAULTS, colors: {} }));
  $('mdr-settings-form').addEventListener('submit', (event) => event.preventDefault());
}

// For a dialog with `closedby="any"`: the same where a browser does not know the attribute.
function closeOnOutside(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) dialog.close();
  });
}

async function loadSettings() {
  try {
    settings = normalize(await backend.getSettings());
  } catch {
    settings = normalize(null); // the study look
  }
  applySettings();
}

// ---------- Print ----------
// SWITCHED OFF. Print was not used, and what it exports does not fit the borders of the page
// (ROADMAP.md, "Switched off"). Its button left the dialog (index.html) and the code
// below is commented out, not deleted, so it can come back; the export has to fit the borders
// first. The print rules in study.css and app.css stay: the browser's own print command
// (Ctrl+P) still uses them.
//
// What it did:
// // The button sits in the "View, fonts and colours" panel. print() is called in the click
// // itself, with nothing awaited before it: Safari on an iPad drops a print that does not
// // follow the tap at once. So the waiting is done when the panel opens: images load lazily,
// // the ones not scrolled to yet are fetched then, and the button is disabled until they are
// // there. The printer cuts its own pages: "beforeprint" puts a note in pages view on one sheet.
// //
// // The home-screen app on an iPhone or iPad (`homeApp`) cannot print: iOS ignores print()
// // there, with no event and no error. The button then offers the note's address for Safari,
// // which prints. Safari keeps its own list of sources, so the address carries the source's
// // (`src`, never the token): see "Start".
const homeApp = navigator.standalone === true;
// iOS 26 blurs the top of a home-screen app under the status bar; app.css keeps the bar's
// buttons below that band (`.home-app`).
if (homeApp) document.documentElement.classList.add('home-app');
// Switched off with Print (see above): the button's state, the click, the note's address
// for Safari and the "Print in Safari" dialog.
// let printReady = 0;
// function preparePrint() {
//   const button = $('mdr-print');
//   const turn = ++printReady;
//   button.disabled = true;
//   if (homeApp) {
//     button.textContent = 'Print in Safari';
//     button.title = 'The home-screen app cannot print: open the note in Safari';
//     button.disabled = !state.current;
//     return;
//   }
//   if (!state.current || typeof window.print !== 'function') return;
//   whenImagesLoaded(sheet, 5000).then(() => {
//     if (turn === printReady) button.disabled = false;
//   });
// }
// function printDoc() {
//   if (!state.current) return;
//   $('mdr-settings').close();
//   if (homeApp) printInSafari();
//   else window.print();
// }
// // The address of the open note for another browser, with the address of its source on GitHub.
// function noteAddress() {
//   const { root, path } = state.current;
//   const url = new URL(docUrl(root, path), location.href);
//   const info = state.roots.find((r) => r.id === root);
//   const src = info?.github ? sourceAddress({ ...info.github, kind: info.kind }) : '';
//   if (src) url.searchParams.set('src', src);
//   return url.href;
// }
// function printInSafari() {
//   const address = noteAddress();
//   // "x-safari-https://…" opens Safari itself; a plain link would stay in the home-screen app.
//   $('mdr-print-safari-link').href = `x-safari-${address}`;
//   $('mdr-print-safari-state').textContent = '';
//   $('mdr-print-safari').showModal();
// }
// $('mdr-print-safari-copy').addEventListener('click', async () => {
//   const said = $('mdr-print-safari-state');
//   try {
//     await copyText(noteAddress());
//     said.textContent = 'Copied. Paste it into Safari.';
//   } catch {
//     said.textContent = 'The address could not be copied.';
//   }
// });
// $('mdr-print').addEventListener('click', printDoc);

// Switched off with Print (see above): the rebuild of a paged note as one sheet before the
// browser prints, and the layout back to pages afterwards. The browser's own print command
// now prints the note as it is on screen.
// window.addEventListener('beforeprint', () => {
//   clearFindMarks();
//   hideMarkBar();
//   clearMarkPaint(); // highlights are not printed
//   // The sheet is rebuilt at once: nothing can be waited for here.
//   if (sheet.classList.contains('paged')) {
//     const place = readingPlace();
//     // The pictures already loaded go into the new sheet: one made now would have to load
//     // again (or get its address, in a private repository), and the print does not wait.
//     const loaded = [...sheet.querySelectorAll('img')];
//     showContinuous();
//     applyChecks(); // printed as they are on screen
//     const fresh = [...sheet.querySelectorAll('img')];
//     if (fresh.length === loaded.length) fresh.forEach((img, i) => img.replaceWith(loaded[i]));
//     showPlace(place);
//   }
//   for (const img of sheet.querySelectorAll('img')) img.loading = 'eager';
// });
// window.addEventListener('afterprint', () => {
//   if (state.paged && !sheet.classList.contains('paged')) relayout();
//   else {
//     applyMarks();
//     if (find.open) runFind({ keep: true });
//   }
// });

// ---------- Find in note ----------
// The search icon or Ctrl+F shows a field in the top bar. Every match in the note is marked
// with the CSS Custom Highlight API: ranges over the text, the note's elements stay as they
// are, so cutting pages and the reading place are not disturbed. A layout makes new text
// nodes, so layout() searches again. Where the API is missing, the current match is selected.
const bar = $('mdr-bar');
const findButton = $('mdr-find');
const findInput = $('mdr-find-input');
const findCount = $('mdr-find-count');
const FIND_BLOCKS = 'p, li, pre, h1, h2, h3, h4, h5, h6, td, th, dt, dd, figcaption, summary';
const canHighlight = typeof Highlight === 'function' && Boolean(window.CSS?.highlights);
// `noted`: this search has already left its step to jump back to ("Jump back").
const find = { open: false, ranges: [], current: -1, noted: false };
// The two highlights stay registered and are filled and emptied: WebKit paints again when a
// highlight's own ranges change, but not when a highlight is taken out of the registry.
const marks = canHighlight ? { all: new Highlight(), current: new Highlight() } : null;
if (marks) {
  marks.all.priority = 2; // over the reader's highlights ("Highlights" below)
  marks.current.priority = 3;
  CSS.highlights.set('mdr-find', marks.all);
  CSS.highlights.set('mdr-find-current', marks.current);
}

// The text nodes of the note, grouped by the block they are in.
function findBlocks() {
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const groups = [];
  let last = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const block = node.parentElement.closest(FIND_BLOCKS) || sheet;
    if (block !== last) groups.push([]);
    last = block;
    groups.at(-1).push(node);
  }
  return groups;
}

function clearFindMarks() {
  if (marks) {
    marks.all.clear();
    marks.current.clear();
  } else if (find.ranges.length) window.getSelection().removeAllRanges();
  find.ranges = [];
}

// Marks match `index` as the current one and, with `scroll`, brings it on screen.
function showMatch(index, { scroll = true } = {}) {
  const total = find.ranges.length;
  find.current = total ? (index + total) % total : -1;
  const range = find.ranges[find.current];
  findCount.textContent = range ? `${find.current + 1} / ${total}` : findInput.value.trim() ? 'No matches' : '';
  if (marks) {
    marks.current.clear();
    if (range) marks.current.add(range);
  } else {
    const selection = window.getSelection();
    selection.removeAllRanges();
    if (range) selection.addRange(range);
  }
  if (!range || !scroll) return;
  // A match in folded text opens it. In pages view the pages are cut again first: the layout
  // searches again, and the same match is then shown.
  const again = reveal(range.startContainer);
  if (again) return again.then(() => showMatch(find.current, { scroll }));
  // The first match of a search that moves the note leaves a step to jump back to.
  const from = find.noted ? null : here();
  if (isBook()) showPageOf(range.startContainer.parentElement);
  else {
    const spot = range.getBoundingClientRect();
    const box = desk.getBoundingClientRect();
    // In full screen the top bar lies over the top of the note.
    const top = box.top + (isFull() ? bar.getBoundingClientRect().height : 0) + 8;
    if (spot.top < top || spot.bottom > box.bottom - 8) desk.scrollTop += spot.top + spot.height / 2 - (box.top + box.height / 2);
  }
  if (from && !samePlace(from, here())) {
    noteJump(from);
    find.noted = true;
  }
}

// Searches the note for what the field says. `keep`: after a new layout, the same match
// stays the current one and nothing scrolls. Otherwise the current one is the first match in
// bold of the whole note, where the term is defined; with none in bold, the first match from
// where the last one was, or from the top of what is on screen.
function runFind({ keep = false } = {}) {
  const before = find.ranges[find.current];
  const groups = state.current ? findBlocks() : [];
  const found = findMatches(groups.map((nodes) => nodes.map((node) => node.data)), findInput.value);
  if (!marks && find.ranges.length) window.getSelection().removeAllRanges();
  find.ranges = found.map((match) => {
    const range = new Range();
    range.setStart(groups[match.block][match.start.node], match.start.offset);
    range.setEnd(groups[match.block][match.end.node], match.end.offset);
    return range;
  });
  if (marks) {
    marks.all.clear();
    for (const range of find.ranges) marks.all.add(range);
  }
  if (keep) return showMatch(Math.min(Math.max(find.current, 0), find.ranges.length - 1), { scroll: false });
  const bold = firstMarked(found, groups.map((nodes) => nodes.map((node) => Boolean(node.parentElement.closest('strong')))));
  if (bold >= 0) return showMatch(bold);
  let index = -1;
  if (before?.startContainer.isConnected) {
    index = find.ranges.findIndex((range) => range.compareBoundaryPoints(Range.START_TO_START, before) >= 0);
  } else {
    const box = desk.getBoundingClientRect();
    const book = isBook();
    index = find.ranges.findIndex((range) => {
      const spot = range.getBoundingClientRect();
      return book ? spot.right > box.left + 1 : spot.bottom > box.top;
    });
  }
  showMatch(Math.max(index, 0));
}

// `focus`: false leaves the field alone, so a touch screen does not bring up its keyboard.
// `run`: false leaves the searching to the caller (a result of the search in all notes).
function openFind({ focus = true, run = true } = {}) {
  if (!state.current) return;
  if (isFull()) app.classList.add('chrome'); // the bar, over the note
  bar.classList.add('finding');
  findButton.setAttribute('aria-pressed', 'true');
  if (focus) {
    findInput.focus();
    findInput.select();
  }
  if (find.open) return;
  find.open = true;
  find.current = -1;
  find.noted = false;
  if (run) runFind();
}
function closeFind() {
  if (!find.open) return;
  find.open = false;
  const focused = bar.contains(document.activeElement);
  bar.classList.remove('finding');
  findButton.setAttribute('aria-pressed', 'false');
  clearFindMarks();
  find.current = -1;
  findCount.textContent = '';
  if (focused) desk.focus();
}
// With no note open there is nothing to find in: the button goes to the search in all notes.
findButton.addEventListener('click', () => (find.open ? closeFind() : state.current ? openFind() : openSearch()));
// "All notes": what is in the field is looked for everywhere.
$('mdr-find-all').addEventListener('click', () => openSearch(findInput.value));
$('mdr-find-close').addEventListener('click', closeFind);
$('mdr-find-prev').addEventListener('click', () => showMatch(find.current - 1));
$('mdr-find-next').addEventListener('click', () => showMatch(find.current + 1));
let findFrame = 0;
findInput.addEventListener('input', () => {
  cancelAnimationFrame(findFrame);
  findFrame = requestAnimationFrame(() => find.open && runFind());
});
findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    showMatch(find.current + (event.shiftKey ? -1 : 1));
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeFind();
  }
});

// ---------- Search in all notes ----------
// A dialog, opened by the button at the top of the list of notes or Ctrl+Shift+F: a text is
// looked for in every source, or in the folders and files chosen there. The search starts
// with Enter or its button, not while typing: for a GitHub source every note is read. Hidden
// folders and files are never searched. The rules are in search.js.
//   Local source (desktop app): `backend.searchNotes`, a Tauri command. Rust reads its own
//   list of notes, each through the path guard; the page only says which folders and files.
//   GitHub source (both versions): the page reads each note as it reads one to show it (a
//   kept copy, or readFresh), six at a time and at most MAX_NOTES of a source, and searches
//   the text. What was read is kept for ten minutes, so the next search is quick.
// A result names its note and shows the line. Choosing one opens the note at that line with
// the text in "Find in note", and counts as a jump ("Jump back").
const searchDialog = $('mdr-search');
const searchInput = $('mdr-search-input');
const searchScope = $('mdr-search-scope');
const searchStatus = $('mdr-search-status');
const searchResults = $('mdr-search-results');
const searchCount = $('mdr-search-count');
// `run`: the number of the search under way; another one, or closing, abandons it.
// `chosen`: source -> the folders and files ticked ('' is the whole source); memory only.
const search = { run: 0, busy: false, everywhere: true, chosen: new Map(), query: '' };
const SEARCH_KEEP_MS = 10 * 60 * 1000;
const SEARCH_KEEP_CHARS = 21_000_000;
const searched = new Map(); // source and path -> { source, at }: what a search read
let searchedChars = 0;
function dropSearched(root) {
  for (const [key, entry] of [...searched]) {
    if (root !== undefined && !key.startsWith(`${root}\n`)) continue;
    searchedChars -= entry.source.length;
    searched.delete(key);
  }
}
// The text of a note of a GitHub source, for a search.
async function noteText(root, path) {
  const key = keptKey(root, path);
  const kept = keptDocs.get(key);
  if (kept) return kept.source;
  const had = searched.get(key);
  if (had && Date.now() - had.at < SEARCH_KEEP_MS) return had.source;
  const { source } = await readFresh(root, path, { keep: false });
  if (had) searchedChars -= had.source.length;
  searched.set(key, { source, at: Date.now() });
  searchedChars += source.length;
  if (searchedChars > SEARCH_KEEP_CHARS) dropSearched();
  return source;
}
// Searches a source by reading its notes: { hits, truncated, files, failed, cut }, or null
// when the search was abandoned meanwhile.
async function searchByReading(root, query, scope, skip, limit, run, progress) {
  const tree = root.tree ?? (await backend.tree(root.id));
  const all = filePaths(tree.nodes).filter((path) => inScope(path, scope, skip));
  const paths = all.slice(0, MAX_NOTES);
  const texts = new Array(paths.length);
  let next = 0;
  let done = 0;
  let failed = 0;
  const worker = async () => {
    while (next < paths.length && run === search.run) {
      const index = next;
      next += 1;
      try {
        texts[index] = await noteText(root.id, paths[index]);
      } catch {
        failed += 1;
      }
      done += 1;
      if (run === search.run) progress(done, paths.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (run !== search.run) return null;
  const found = { hits: [], truncated: false, files: paths.length - failed, failed, cut: all.length > paths.length };
  for (let index = 0; index < paths.length; index += 1) {
    if (texts[index] === undefined) continue;
    const { hits, truncated } = searchText(texts[index], query, limit - found.hits.length);
    for (const hit of hits) found.hits.push({ path: paths[index], ...hit });
    if (truncated) {
      found.truncated = true;
      break;
    }
  }
  return found;
}

function showSearchMode() {
  $('mdr-search-all').setAttribute('aria-pressed', String(search.everywhere));
  $('mdr-search-chosen').setAttribute('aria-pressed', String(!search.everywhere));
  searchScope.hidden = search.everywhere;
}
// The sources, folders and files to choose from, each with a box. Folders start closed. A
// ticked folder ticks what is in it (syncScope).
function drawScope() {
  const branch = (rootId, nodes) =>
    el('ul', {}, nodes.map((node) => {
      const box = el('input', { type: 'checkbox' });
      box.dataset.root = rootId;
      box.dataset.path = node.path;
      const label = el('label', {}, [box, el('span', { className: 'scope-name', textContent: node.name })]);
      if (node.type !== 'dir') return el('li', {}, [label]);
      return el('li', {}, [el('details', {}, [el('summary', {}, [label]), branch(rootId, node.children)])]);
    }));
  searchScope.replaceChildren(
    ...state.roots.filter((root) => !root.missing).map((root) => {
      const box = el('input', { type: 'checkbox' });
      box.dataset.root = root.id;
      box.dataset.path = '';
      const label = el('label', {}, [box, el('span', { className: 'scope-name scope-source', textContent: root.name })]);
      const nodes = root.tree ? withoutHidden(root.tree.nodes, hiddenPaths(root.id)) : [];
      if (!nodes.length || root.kind === 'file') return el('li', {}, [label]);
      return el('li', {}, [el('details', {}, [el('summary', {}, [label]), branch(root.id, nodes)])]);
    }),
  );
  // A source that was removed, a folder that is gone: no longer chosen.
  for (const [id, paths] of [...search.chosen]) {
    const there = new Set([...searchScope.querySelectorAll('input')].filter((box) => box.dataset.root === id).map((box) => box.dataset.path));
    for (const path of [...paths]) if (!there.has(path)) paths.delete(path);
    if (!paths.size) search.chosen.delete(id);
  }
  syncScope();
  // The sources start closed, so that all of them are seen at once (an open one fills the
  // box and the next is below its edge); a lone source is open, and so is every source or
  // folder with something ticked in it.
  const sources = searchScope.querySelectorAll(':scope > li > details');
  if (searchScope.children.length === 1) for (const fold of sources) fold.open = true;
  for (const box of searchScope.querySelectorAll('input:checked:not(:disabled)')) {
    for (let fold = box.closest('li').parentElement.closest('details'); fold; fold = fold.parentElement.closest('details')) fold.open = true;
  }
}
function syncScope() {
  for (const box of searchScope.querySelectorAll('input')) {
    const paths = search.chosen.get(box.dataset.root);
    const path = box.dataset.path;
    const above = !!paths && [...paths].some((p) => p !== path && (p === '' || path.startsWith(`${p}/`)));
    box.checked = above || !!paths?.has(path);
    box.disabled = above; // ticked through its folder
  }
}
searchScope.addEventListener('change', (event) => {
  const { root, path } = event.target.dataset;
  if (root === undefined) return;
  const paths = search.chosen.get(root) ?? new Set();
  if (event.target.checked) {
    // What is below it is now ticked through it.
    for (const other of [...paths]) if (path === '' || other.startsWith(`${path}/`)) paths.delete(other);
    paths.add(path);
  } else paths.delete(path);
  if (paths.size) search.chosen.set(root, paths);
  else search.chosen.delete(root);
  syncScope();
});

// `text`: what "Find in note" holds, to look for everywhere; long enough, it is searched at once.
function openSearch(text = '') {
  if (searchDialog.open) return;
  showSearchMode();
  drawScope();
  searchDialog.showModal();
  const carried = typeof text === 'string' ? text.trim() : '';
  if (carried) searchInput.value = carried;
  searchInput.focus();
  searchInput.select();
  if (carried && !cleanQuery(carried).error && carried !== search.query) $('mdr-search-form').requestSubmit();
}
function setSearchBusy(busy) {
  search.busy = busy;
  $('mdr-search-go').textContent = busy ? 'Stop' : 'Search';
}
function stopSearch() {
  if (!search.busy) return;
  search.run += 1;
  setSearchBusy(false);
  searchStatus.textContent = 'The search was stopped.';
}
// One note's results, under its name and where it is.
function showHits(root, path, hits, query) {
  const parts = path.split('/');
  const name = parts.pop();
  const where = root.kind === 'file' ? root.name : [root.name, ...parts].join(' / ');
  const list = el('ul', {}, hits.map((hit) => {
    const text = el('span', { className: 'search-text' }, pieces(hit.text, query).map((piece) => (piece.match ? el('mark', { textContent: piece.text }) : piece.text)));
    const button = el('button', { type: 'button', className: 'search-hit', title: `Open ${name} at line ${hit.line}` }, [
      el('span', { className: 'search-line', textContent: String(hit.line) }),
      text,
    ]);
    button.addEventListener('click', () => openHit(root.id, path, hit.text, query));
    return el('li', {}, [button]);
  }));
  searchResults.append(el('section', { className: 'search-note' }, [
    el('h3', {}, [el('span', { textContent: name }), el('span', { className: 'search-where', textContent: where })]),
    list,
  ]));
}
async function runSearch() {
  const { query, error } = cleanQuery(searchInput.value);
  search.run += 1;
  const run = search.run;
  searchResults.replaceChildren();
  searchCount.textContent = '';
  if (error) return void (searchStatus.textContent = error);
  const sources = state.roots.filter((root) => !root.missing && (search.everywhere || search.chosen.has(root.id)));
  if (!sources.length) {
    return void (searchStatus.textContent = search.everywhere ? 'There are no notes to search yet.' : 'Tick the folders and files to search first.');
  }
  search.query = query;
  setSearchBusy(true);
  let left = MAX_HITS;
  let total = 0;
  let notes = 0;
  let more = false;
  const said = [];
  for (const root of sources) {
    if (left <= 0) {
      more = true; // not looked at: there may be more
      break;
    }
    const chosen = search.everywhere ? [] : [...search.chosen.get(root.id)];
    const scope = chosen.includes('') ? [] : chosen;
    const skip = hiddenPaths(root.id);
    searchStatus.textContent = `Searching ${root.name}…`;
    let found;
    try {
      found = root.github || !backend.searchNotes
        ? await searchByReading(root, query, scope, skip, left, run, (done, of) => {
            searchStatus.textContent = `Searching ${root.name}: ${done} of ${of} notes read…`;
          })
        : await backend.searchNotes(root.id, query, { paths: scope, skip, limit: left });
    } catch (err) {
      if (run !== search.run) return;
      said.push(`${root.name} could not be searched: ${err.message}`);
      continue;
    }
    if (run !== search.run || !found) return;
    if (found.failed) said.push(`${found.failed} ${found.failed === 1 ? 'note' : 'notes'} of ${root.name} could not be read.`);
    if (found.cut) said.push(`Only the first ${MAX_NOTES} notes of ${root.name} were searched: choose folders to search the others.`);
    more ||= found.truncated;
    notes += found.files;
    left -= found.hits.length;
    total += found.hits.length;
    const byNote = new Map();
    for (const hit of found.hits) byNote.set(hit.path, [...(byNote.get(hit.path) ?? []), hit]);
    for (const [path, hits] of byNote) showHits(root, path, hits, query);
    searchCount.textContent = `${total} ${total === 1 ? 'result' : 'results'}`;
  }
  setSearchBusy(false);
  const summary = total
    ? `${total} ${total === 1 ? 'line' : 'lines'} in ${searchResults.children.length} ${searchResults.children.length === 1 ? 'note' : 'notes'}, of ${notes} searched.`
    : `Nothing found in ${notes} ${notes === 1 ? 'note' : 'notes'}.`;
  if (more) said.unshift(`Only the first ${MAX_HITS} results are shown: there are more.`);
  searchStatus.textContent = [summary, ...said].join(' ');
}
// A result was chosen: the note opens at that line, with the text in "Find in note".
async function openHit(rootId, path, line, query) {
  const from = here();
  const other = state.current?.root !== rootId || state.current?.path !== path;
  searchDialog.close();
  if (isNarrow()) showPanel('sidebar', false);
  app.classList.remove('list'); // the list shown over a note in full screen
  if (other) {
    noteJump(from, { left: true });
    await openDoc(rootId, path, { push: true });
    if (state.current?.root !== rootId || state.current?.path !== path) return; // it could not be opened
  }
  await layoutQueue;
  findInput.value = query;
  openFind({ focus: false, run: false });
  find.noted = true; // the step back is left here, not by the search in the note
  runFind({ keep: true });
  const blocks = find.ranges.map((range) => range.startContainer.parentElement?.closest(FIND_BLOCKS)?.textContent ?? '');
  const index = pickMatch(blocks, line, query);
  if (index >= 0) await showMatch(index);
  if (!other) noteJump(from);
}
$('mdr-search-close').addEventListener('click', () => searchDialog.close());
$('mdr-search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (search.busy) stopSearch();
  else runSearch();
});
$('mdr-search-all').addEventListener('click', () => {
  search.everywhere = true;
  showSearchMode();
});
$('mdr-search-chosen').addEventListener('click', () => {
  search.everywhere = false;
  showSearchMode();
});
searchDialog.addEventListener('close', stopSearch); // the results stay for the next time
closeOnOutside(searchDialog);

// ---------- Checkboxes ----------
// The boxes of a task list can be ticked and unticked. The note is never changed, so a box
// that differs from the file is a reminder of what to change there: it has its own colour
// (`.manual`, study.css) and is kept on this device, one list for each note
// (`mdr:checks:<source>:<path>`, checks.js). When the file says the same, it is forgotten.
// What the file says is the box's `defaultChecked`, from the rendered HTML.
const CHECK_BOX = 'li.task-list-item input[type=checkbox]';
const checksKey = (root, path) => `checks:${root}:${path}`;
const ownText = (li) => {
  const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest('li') === li) text += node.data;
  }
  return text;
};
// The boxes of the note in reading order, each with the text of its item and what the file
// says. In pages view an item cut by a page goes on in an `li.cont`, without a box: the next
// one at the same depth.
function noteBoxes() {
  const boxes = [];
  const open = []; // by depth, the item that an `li.cont` goes on
  for (const li of sheet.querySelectorAll('li')) {
    let depth = 0;
    for (let up = li.parentElement.closest('li'); up; up = up.parentElement.closest('li')) depth += 1;
    if (li.classList.contains('cont')) {
      if (open[depth]) open[depth].text += ` ${ownText(li)}`;
      continue;
    }
    open[depth] = null;
    if (!li.classList.contains('task-list-item')) continue;
    const box = [...li.querySelectorAll('input[type=checkbox]')].find((input) => input.closest('li') === li);
    if (!box) continue;
    open[depth] = { box, text: ownText(li), checked: box.defaultChecked };
    boxes.push(open[depth]);
  }
  return boxes;
}
function paintBox(box, checked) {
  const manual = checked !== box.defaultChecked;
  box.disabled = false;
  box.checked = checked;
  box.classList.toggle('manual', manual);
  box.title = !manual ? '' : checked ? 'Ticked here only: not yet in the file' : 'Unticked here only: still ticked in the file';
}
// Sets every box of the open note. Run after each layout: the boxes are new ones then.
function applyChecks() {
  if (!state.current) return;
  const boxes = noteBoxes();
  if (!boxes.length) return;
  const key = checksKey(state.current.root, state.current.path);
  const stored = cleanChecks(store.get(key, []));
  const { shown, list } = applyChecked(boxes, stored);
  boxes.forEach(({ box }, index) => paintBox(box, shown[index]));
  if (list.length === stored.length) return;
  if (list.length) store.set(key, list);
  else store.remove(key);
}
sheet.addEventListener('change', (event) => {
  const box = event.target;
  if (!state.current || !box.matches?.(CHECK_BOX)) return;
  const boxes = noteBoxes();
  const key = checksKey(state.current.root, state.current.path);
  const list = toggleCheck(boxes, cleanChecks(store.get(key, [])), boxes.findIndex((item) => item.box === box));
  if (list.length) store.set(key, list);
  else store.remove(key);
  applyChecks();
  // After a click the keys go to the note again (page turns, H); after Space the box keeps them.
  if (!box.matches(':focus-visible')) box.blur();
});

// ---------- Highlights ----------
// Passages the reader marked in the note, in one of a few colours, each with a comment if
// wanted. Kept on this device, one list for each note (`mdr:marks:<source>:<path>`); the note
// itself is never changed. They are painted like the matches of the search: ranges over the
// text, found again after every layout (highlights.js). A small bar at a selection makes one
// (so does the key H, in the colour used last); the same bar at a highlight changes it. The
// right panel lists them ("Highlights").
const markBar = $('mdr-mark-bar');
const markTools = $('mdr-mark-tools');
const markDots = $('mdr-mark-dots');
const markNote = $('mdr-mark-note');
const markText = $('mdr-mark-text');
const markSaid = $('mdr-mark-said');
const marksPanel = $('mdr-marks');
// Below the matches of the search, which are painted over them.
const paints = canHighlight
  ? Object.fromEntries(MARK_COLORS.map((color) => {
    const paint = new Highlight();
    CSS.highlights.set(`mdr-mark-${color}`, paint);
    return [color, paint];
  }))
  : null;
const shownPaint = canHighlight ? new Highlight() : null; // the one chosen in the list, for a moment
if (shownPaint) {
  shownPaint.priority = 1;
  CSS.highlights.set('mdr-mark-shown', shownPaint);
}
// `list`: the highlights of the open note, as stored under `key`. `shown`: the same in reading
// order, each with its ranges in the note as it is laid out now (none: its text is gone).
// The bar is for a selection (`pending`, what would be kept of it) or a highlight (`target`).
const noted = { key: null, list: [], shown: [], pending: null, target: null };
const marksKey = (root, path) => `marks:${root}:${path}`;
const markBarOpen = () => markBar.matches(':popover-open');
function lastMarkColor() {
  const color = store.get('mark-color', null);
  return MARK_COLORS.includes(color) ? color : MARK_COLORS[0];
}

for (const color of MARK_COLORS) {
  const dot = el('button', { type: 'button', className: 'mark-dot', title: `Highlight in ${color}` });
  dot.dataset.color = color;
  dot.setAttribute('aria-label', `Highlight in ${color}`);
  dot.setAttribute('aria-pressed', 'false');
  markDots.append(dot);
}

// The text nodes of the note in reading order. The header row that pages view repeats on the
// next page is not text of the note.
function noteTextNodes() {
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement.closest('thead.repeated, .copy-btn')) nodes.push(node);
  }
  return nodes;
}

function clearMarkPaint() {
  for (const paint of Object.values(paints ?? {})) paint.clear();
  shownPaint?.clear();
}

// Finds every highlight of the open note in the text as it is laid out now, paints them and
// fills the list. Run after each layout: the note's text is new nodes then.
function applyMarks() {
  const key = state.current ? marksKey(state.current.root, state.current.path) : null;
  if (key !== noted.key) {
    noted.key = key;
    noted.list = key ? cleanMarks(store.get(key, [])) : [];
    hideMarkBar();
  } else if (markNote.hidden) hideMarkBar(); // a comment being written stays
  clearMarkPaint();
  const nodes = noted.list.length ? noteTextNodes() : [];
  const flat = flatten(nodes.map((node) => node.data));
  noted.shown = noted.list
    .map((mark) => {
      const found = resolveMark(flat, mark);
      const ranges = (found?.pieces ?? []).map((piece) => {
        const range = new Range();
        range.setStart(nodes[piece.node], piece.start);
        range.setEnd(nodes[piece.node], piece.end);
        paints?.[mark.color].add(range);
        return range;
      });
      return { mark, ranges, at: found ? found.at : Infinity };
    })
    .sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? -1 : 1));
  renderMarks();
}

function setMarks(list) {
  noted.list = list;
  if (list.length) store.set(noted.key, list);
  else store.remove(noted.key);
  applyMarks();
}

// What would be kept of the selection, and where it is on screen. null: nothing is selected,
// or not only text of the note.
function selectedMark() {
  const selection = window.getSelection();
  if (!state.current || !selection.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!sheet.contains(range.commonAncestorContainer)) return null;
  const nodes = noteTextNodes();
  const first = nodes.findIndex((node) => range.comparePoint(node, node.length) >= 0);
  let last = nodes.length - 1;
  while (last >= 0 && range.comparePoint(nodes[last], 0) > 0) last -= 1;
  if (first < 0 || last < first) return null;
  // A node begins a block when it is in another one than the node before it.
  const blocks = nodes.map((node) => node.parentElement.closest(FIND_BLOCKS));
  const where = anchor(
    flatten(nodes.map((node) => node.data), blocks.map((block, index) => block !== blocks[index - 1])),
    { node: first, offset: nodes[first] === range.startContainer ? range.startOffset : 0 },
    { node: last, offset: nodes[last] === range.endContainer ? range.endOffset : nodes[last].length },
  );
  if (!where) return null;
  // The bar goes above the first line with a mouse, below the last one under a finger (the
  // bar of a selection under a finger is docked instead, but its comment field comes here).
  const lines = [...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0);
  const whole = range.getBoundingClientRect();
  const line = (isTouch() ? lines.at(-1) : lines[0]) ?? whole;
  return { where, spot: { top: whole.top, bottom: whole.bottom, left: line.left, width: line.width } };
}

// Shows the bar at `spot` ({ top, bottom, left, width } in the window), inside the window.
// With `dock` it does not go to the spot but to the bottom edge of the window (CSS, class
// `docked`), larger: next to a selection under a finger it would lie under the menu that iOS
// shows there, whose place the page cannot know. Only a selection that reaches down to the
// bar sends it to the top edge (`top`).
function placeMarkBar(spot, dock = false) {
  if (!markBarOpen()) markBar.showPopover();
  noted.spot = spot;
  markBar.classList.toggle('docked', dock);
  if (dock) {
    markBar.style.top = '';
    markBar.style.left = '';
    // 27: the handles of the selection; 34: the bar's distance from the edge, and some air.
    markBar.classList.toggle('top', spot.bottom + 27 > window.innerHeight - markBar.offsetHeight - 34);
    return;
  }
  markBar.classList.remove('top');
  const width = markBar.offsetWidth;
  const height = markBar.offsetHeight;
  const gap = isTouch() ? 27 : 8; // under a finger: clear of the handles of the selection
  const above = spot.top - height - gap;
  const below = spot.bottom + gap;
  let top = isTouch() ? below : above;
  if (top < 8) top = below;
  if (top + height > window.innerHeight - 8) top = above;
  markBar.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
  markBar.style.left = `${Math.max(8, Math.min(spot.left + spot.width / 2 - width / 2, window.innerWidth - width - 8))}px`;
}

function hideMarkBar() {
  noted.pending = null;
  noted.target = null;
  markNote.hidden = true;
  markSaid.hidden = true;
  markTools.hidden = false;
  if (markBarOpen()) markBar.hidePopover();
}

// The colours and the buttons, for the highlight `id` or (without one) for the selection. A
// highlight shows its comment above them.
function showMarkTools(id, spot) {
  const mark = noted.list.find((m) => m.id === id);
  noted.target = mark ? id : null;
  markNote.hidden = true;
  markTools.hidden = false;
  for (const dot of markDots.children) dot.setAttribute('aria-pressed', String(dot.dataset.color === mark?.color));
  $('mdr-mark-remove').hidden = !mark;
  markSaid.textContent = mark?.comment ?? '';
  markSaid.hidden = !mark?.comment;
  placeMarkBar(spot, !mark && isTouch()); // a selection under a finger: at the edge
}

// The field for the comment of a highlight, in place of the buttons.
function editMarkComment(id, spot) {
  const mark = noted.list.find((m) => m.id === id);
  if (!mark) return;
  noted.target = id;
  noted.pending = null;
  markTools.hidden = true;
  markSaid.hidden = true;
  markNote.hidden = false;
  markText.value = mark.comment;
  placeMarkBar(spot);
  markText.focus();
}

// The selection changed: the bar comes to it, or goes with it.
function offerMark() {
  if (!paints || noted.target || !markNote.hidden) return;
  const selected = selectedMark();
  const onScreen = selected && selected.spot.bottom > 0 && selected.spot.top < window.innerHeight;
  if (!onScreen) {
    if (noted.pending) hideMarkBar();
    return;
  }
  noted.pending = selected.where;
  showMarkTools(null, selected.spot);
}
let offerTimer = null;
function offerMarkSoon(wait = 250) {
  clearTimeout(offerTimer);
  offerTimer = setTimeout(offerMark, wait);
}
// While the mouse is still selecting, the bar waits.
let selecting = false;
desk.addEventListener('pointerdown', () => { selecting = true; });
for (const name of ['pointerup', 'pointercancel']) {
  window.addEventListener(name, () => {
    if (!selecting) return;
    selecting = false;
    offerMarkSoon(50);
  });
}
document.addEventListener('selectionchange', () => {
  if (!selecting) offerMarkSoon();
});
// The note moves under the bar: it goes, and comes back to a selection that is still there.
function markBarAway() {
  if (!markBarOpen() || !markNote.hidden) return;
  hideMarkBar();
  offerMarkSoon();
}
desk.addEventListener('scroll', markBarAway, { passive: true });
window.addEventListener('resize', markBarAway);
// A press anywhere else puts away the bar of a highlight. The one of a selection goes with the
// selection; a comment being written stays until it is saved or cancelled.
document.addEventListener('pointerdown', (event) => {
  if (markBarOpen() && noted.target && markNote.hidden && !markBar.contains(event.target)) hideMarkBar();
}, true);

// Highlights the selection (the one the bar is for). Returns the id of the highlight.
function markSelection(color) {
  const where = noted.pending ?? selectedMark()?.where;
  if (!paints || !where) return null;
  const id = window.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const made = addMark(noted.list, where, color, id);
  if (!made.id) {
    ask('No more highlights', 'This note has as many highlights as it can take. Remove one to add another.');
    return null;
  }
  store.set('mark-color', color);
  window.getSelection().removeAllRanges();
  hideMarkBar();
  setMarks(made.list);
  return made.id;
}

// The search field of the top bar, filled with the selection or with the highlight's text. A
// match never runs over two blocks, so of several lines the first one is searched for.
function findMarked(id) {
  const all = id ? noted.list.find((m) => m.id === id)?.quote : window.getSelection().toString();
  const line = (all ?? '').split(/[\r\n]+/).map((part) => part.replace(/\s+/g, ' ').trim()).find(Boolean);
  if (!line) return;
  const wasOpen = find.open;
  if (!id) window.getSelection().removeAllRanges();
  hideMarkBar();
  findInput.value = line.slice(0, 200);
  find.noted = false;
  // On a touch screen the keyboard stays away: the search is done, and a tap on the field
  // edits it.
  openFind({ focus: !isTouch() });
  if (wasOpen) runFind();
}

// A press on the bar must not take the selection away before the click arrives.
markBar.addEventListener('mousedown', (event) => {
  if (!event.target.closest('textarea')) event.preventDefault();
});
markTools.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { target: id, spot } = noted;
  if (button.classList.contains('mark-dot')) {
    const color = button.dataset.color;
    if (!id) return void markSelection(color);
    store.set('mark-color', color);
    setMarks(updateMark(noted.list, id, { color }));
    showMarkTools(id, spot); // stays, to try another colour
  } else if (button.id === 'mdr-mark-find') {
    findMarked(id);
  } else if (button.id === 'mdr-mark-comment') {
    const made = id ?? markSelection(lastMarkColor());
    if (made) editMarkComment(made, spot);
  } else if (button.id === 'mdr-mark-remove' && id) {
    hideMarkBar();
    setMarks(removeMark(noted.list, id));
  }
});
markNote.addEventListener('submit', (event) => {
  event.preventDefault();
  const id = noted.target;
  const comment = markText.value;
  hideMarkBar();
  setMarks(updateMark(noted.list, id, { comment }));
});
markSaid.addEventListener('click', () => noted.target && editMarkComment(noted.target, noted.spot));
$('mdr-mark-cancel').addEventListener('click', hideMarkBar);
markText.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    hideMarkBar();
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    markNote.requestSubmit();
  }
});

// A click on a highlight shows its bar. A highlight is no element, so the place of the click is
// compared with where its text is; of two that overlap there, the shorter one.
function markAt(x, y) {
  let hit = null;
  for (const entry of noted.shown) {
    for (const range of entry.ranges) {
      for (const box of range.getClientRects()) {
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
        if (!hit || entry.mark.quote.length < hit.entry.mark.quote.length) hit = { entry, box };
      }
    }
  }
  return hit;
}
sheet.addEventListener('click', (event) => {
  if (event.button !== 0 || event.defaultPrevented || !noted.shown.length) return;
  if (event.target.closest('a, button, input, summary') || !window.getSelection().isCollapsed) return;
  if (isBook() && !app.classList.contains('chrome')) {
    // The strips along the sides turn the page (see the taps on the note, below).
    const box = desk.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    if (x < EDGE || x > 1 - EDGE) return;
  }
  const hit = markAt(event.clientX, event.clientY);
  if (!hit) return;
  event.preventDefault(); // not a tap on the note
  showMarkTools(hit.entry.mark.id, hit.box);
});

// Brings a highlight on screen and underlines it for a moment.
let shownTimer = null;
function showMark(entry) {
  const range = entry.ranges[0];
  if (!range) return;
  // A highlight in folded text opens it; in pages view it is found again after the new layout.
  const again = reveal(range.startContainer);
  if (again) return again.then(() => {
    const now = noted.shown.find((e) => e.mark.id === entry.mark.id);
    if (now) showMark(now);
  });
  if (isBook()) showPageOf(range.startContainer.parentElement);
  else {
    const spot = range.getBoundingClientRect();
    const box = desk.getBoundingClientRect();
    desk.scrollTop += spot.top + spot.height / 2 - (box.top + box.height / 2);
  }
  if (!shownPaint) return;
  shownPaint.clear();
  for (const part of entry.ranges) shownPaint.add(part);
  clearTimeout(shownTimer);
  shownTimer = setTimeout(() => shownPaint.clear(), 1600);
}

// The list in the right panel, in reading order; those whose text is gone come last.
function renderMarks() {
  const count = noted.list.length;
  tabs.marks.tab.textContent = count ? `Highlights (${count})` : 'Highlights';
  if (!state.current) return marksPanel.replaceChildren();
  if (!count) {
    const text = paints
      ? 'Select text in the note and choose a colour, or press H. Highlights stay on this device.'
      : 'This browser cannot show highlights.';
    return marksPanel.replaceChildren(el('p', { className: 'outline-empty', textContent: text }));
  }
  marksPanel.replaceChildren(
    ...noted.shown.map(({ mark, ranges }) => {
      const lost = !ranges.length;
      const quote = mark.quote.length > 300 ? `${mark.quote.slice(0, 300)}…` : mark.quote;
      const open = el('button', { type: 'button', className: 'mark-open', disabled: lost }, [
        el('span', { className: 'mark-quote', textContent: quote }),
        ...(lost ? [el('span', { className: 'mark-lost', textContent: 'Not found in the note' })] : []),
        ...(mark.comment ? [el('span', { className: 'mark-comment', textContent: mark.comment })] : []),
      ]);
      open.dataset.color = mark.color;
      const edit = el('button', { type: 'button', className: 'icon-btn mark-edit', title: 'Comment' }, [icon('comment')]);
      edit.setAttribute('aria-label', 'Comment on this highlight');
      const remove = el('button', { type: 'button', className: 'icon-btn mark-remove', title: 'Remove the highlight' }, [icon('trash')]);
      remove.setAttribute('aria-label', 'Remove this highlight');
      const row = el('div', { className: lost ? 'mark-row lost' : 'mark-row' }, [open, el('span', { className: 'mark-actions' }, [edit, remove])]);
      row.dataset.id = mark.id;
      row.dataset.color = mark.color; // the line along its left edge
      return row;
    }),
  );
}
marksPanel.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  const id = button?.closest('.mark-row')?.dataset.id;
  if (!id) return;
  if (button.classList.contains('mark-edit')) return editMarkComment(id, button.getBoundingClientRect());
  if (button.classList.contains('mark-remove')) {
    // The keyboard stays on the list: the row that took this one's place.
    const index = [...marksPanel.children].indexOf(button.closest('.mark-row'));
    setMarks(removeMark(noted.list, id));
    marksPanel.children[Math.min(index, marksPanel.children.length - 1)]?.querySelector('.mark-remove')?.focus();
    return;
  }
  const entry = noted.shown.find((e) => e.mark.id === id);
  if (!entry) return;
  // On a touch screen the panel over the note has done its work.
  const from = here();
  outlineDone();
  Promise.resolve(showMark(entry)).then(() => noteJump(from));
});

// The right panel lists the sections of the note or its highlights.
const tabs = {
  sections: { tab: $('mdr-tab-sections'), panel: sections },
  marks: { tab: $('mdr-tab-marks'), panel: marksPanel },
};
function showTab(name) {
  for (const [key, { tab, panel }] of Object.entries(tabs)) {
    tab.setAttribute('aria-selected', String(key === name));
    tab.tabIndex = key === name ? 0 : -1;
    panel.hidden = key !== name;
  }
  store.set('outline-tab', name);
  updateSpy();
}
for (const [name, { tab }] of Object.entries(tabs)) {
  tab.addEventListener('click', () => showTab(name));
  // The arrow keys go from one to the other, as in any row of tabs.
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const other = event.key === 'Home' ? 'sections' : event.key === 'End' ? 'marks' : name === 'sections' ? 'marks' : 'sections';
    showTab(other);
    tabs[other].tab.focus();
  });
}
showTab(store.get('outline-tab', 'sections') === 'marks' ? 'marks' : 'sections');

// ---------- Full screen ----------
// The note alone: the panels and the top bar are put away, and the window itself goes full
// screen where it can (the desktop app, a browser; an iPhone has no such thing, and there the
// note simply has the whole window). F, F11 or the button toggles it; Esc leaves. A tap or a
// click on the middle of the note shows the top bar over it, and again hides it.
//
// On a touch screen an open note is always in full screen (`syncTouch()`): there is no button
// and no key for it, and the window's own full screen is not asked for. The bar has the
// button of the outline instead, which lies over the note (`.sections`).
//
// Continuous view stays one sheet, at the reader's zoom. Pages view becomes a book: every
// page has the size of the screen (always one at a time) and is cut for that size,
// and the pages are turned sideways: swipe, the arrow keys, or a tap near an edge.

let fitKey = 'window';
// Sizes the sheet for where it is shown. Returns whether anything changed.
function fit() {
  const reading = isFull();
  const book = reading && state.paged;
  const width = desk.clientWidth;
  const height = desk.clientHeight;
  let key = 'window';
  // The reader's own zoom, in full screen too: a wide screen gets wider margins, not larger
  // letters (study.css).
  const zoom = zoomNow;
  if (book) key = `book:${width}:${height}:${zoom}`;
  else if (reading) key = `sheet:${zoom}`;
  if (key === fitKey) return false;
  fitKey = key;
  app.classList.toggle('book', book);
  sheet.style.zoom = zoom;
  if (book) {
    sheet.style.setProperty('--book-w', `${width / zoom}px`);
    sheet.style.setProperty('--book-h', `${height / zoom}px`);
  } else {
    sheet.style.removeProperty('--book-w');
    sheet.style.removeProperty('--book-h');
  }
  return true;
}
// Fits the sheet and shows `place` again (read before anything changed).
function refit(place = readingPlace()) {
  if (!fit() || !state.current) return;
  if (state.paged) return void layout({ place });
  showPlace(place);
  updateSpy();
}
// The desk changes size when the device is turned, the window resized, or full screen arrives.
let fitTimer = null;
new ResizeObserver(() => {
  if (!isFull()) return;
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => refit(), 120);
}).observe(desk);

const fullscreenButton = $('mdr-fullscreen');
function setReading(on, { again = true } = {}) {
  if (on === isFull()) return;
  const place = readingPlace();
  if (on) closeFind(); // the bar goes away
  app.classList.toggle('reading', on);
  app.classList.remove('chrome', 'list', 'sections');
  setIcon(fullscreenButton, on ? 'shrink' : 'expand');
  fullscreenButton.setAttribute('aria-pressed', String(on));
  outlineButton.setAttribute('aria-pressed', String(!on && panelShown('outline')));
  showThemeColor();
  if (again) refit(place);
  else fit(); // the caller lays the note out
}
// A touch screen: full screen as long as a note is open. Without one the shell stays, for
// the list of notes and for adding a source.
const TOUCH = window.matchMedia('(pointer: coarse)');
function syncTouch(options) {
  if (TOUCH.matches) setReading(!!state.current, options);
}
TOUCH.addEventListener('change', () => syncTouch());
let fullscreenBusy = false;
async function toggleFullscreen() {
  if (fullscreenBusy || isTouch()) return;
  fullscreenBusy = true;
  try {
    if (isFull()) {
      setReading(false);
      await backend.setFullscreen(false);
    } else {
      // Asked for first: a browser only grants it straight from the tap or the key.
      await backend.setFullscreen(true).catch(() => false);
      setReading(true);
    }
  } catch {
    /* the window stays as it is; the note has its room either way */
  } finally {
    fullscreenBusy = false;
  }
}
fullscreenButton.addEventListener('click', toggleFullscreen);
// A browser leaves its full screen by itself (Esc, a gesture): the panels come back with it.
for (const name of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(name, () => {
    if (!document.fullscreenElement && !document.webkitFullscreenElement && !isTouch()) setReading(false);
  });
}
document.addEventListener('keydown', (event) => {
  // Ctrl with +, - or 0 in the desktop app, whose window has no zoom of its own (a browser
  // keeps its own, which also sizes the shell).
  if (backend.kind === 'tauri' && (event.ctrlKey || event.metaKey) && !event.altKey && ['+', '=', '-', '0'].includes(event.key)) {
    event.preventDefault();
    if (event.key === '0') setZoom(1);
    else if (event.key === '-') zoomOut();
    else zoomIn();
    return;
  }
  // Ctrl+Shift+F: the search in all notes.
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.shiftKey && (event.key === 'f' || event.key === 'F')) {
    if (document.querySelector('dialog[open]')) return;
    event.preventDefault();
    openSearch(find.open ? findInput.value : '');
    return;
  }
  // Ctrl+E: the field that finds a file by its name, with the list it narrows.
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (event.key === 'e' || event.key === 'E')) {
    if (document.querySelector('dialog[open]') || !state.roots.length) return;
    event.preventDefault();
    if (isFull()) app.classList.add('chrome', 'list'); // in full screen the list lies over the note
    else if (!panelShown('sidebar')) showPanel('sidebar', true);
    showNoteFilter(true);
    return;
  }
  // Ctrl+F: the search field. In a browser, once more from the field gives the browser's own.
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (event.key === 'f' || event.key === 'F')) {
    if (!state.current || document.querySelector('dialog[open]')) return;
    if (backend.kind !== 'tauri' && document.activeElement === findInput) return;
    event.preventDefault();
    openFind();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
  if (event.target.closest?.('input, textarea, select')) return;
  // Esc closes the search first, wherever the focus is; once more leaves full screen.
  if (event.key === 'Escape' && markBarOpen()) hideMarkBar();
  else if (event.key === 'Escape' && find.open) closeFind();
  else if (event.key === 'h' || event.key === 'H') {
    if (markSelection(lastMarkColor())) event.preventDefault();
  } else if (event.key === 'f' || event.key === 'F') toggleFullscreen();
  else if (event.key === 'F11' && backend.kind === 'tauri') {
    event.preventDefault();
    toggleFullscreen();
  } else if (event.key === 'Escape' && isFull()) toggleFullscreen();
});

// Taps and clicks on the note itself (not on a link, and not the end of selecting text).
// In full screen: the note shows or hides the top bar, at any height; in book mode a strip
// along each side (EDGE of the width) turns the page instead.
const EDGE = 0.2;
desk.addEventListener('click', (event) => {
  if (event.button !== 0 || event.defaultPrevented || !state.current) return;
  if (event.target.closest('a, button, input, summary') || !window.getSelection().isCollapsed) return;
  const box = desk.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width;
  if (!isFull()) return;
  if (isBook() && !app.classList.contains('chrome') && (x < EDGE || x > 1 - EDGE)) turnPage(x < EDGE ? -1 : 1);
  else if (!app.classList.toggle('chrome')) closeFind();
});

// ---------- Sources from GitHub ----------

const names = (list) => (list.length > 8 ? `${list.slice(0, 8).join(', ')} and ${list.length - 8} more` : list.join(', '));

// The submodules that a source was read without, as a sentence ('' when there are none).
const notRead = (paths) =>
  paths?.length
    ? `${paths.length === 1 ? 'A submodule was' : 'Submodules were'} not read: ${names(paths)}. Only submodules that are on GitHub are read, and a private one needs a saved token that may read it.`
    : '';

// Reads the list of notes on GitHub again and says which notes changed.
async function updateRoot(root, button) {
  button.disabled = true;
  const row = button.closest('.root');
  row?.classList.add('busy'); // its buttons stay in view while it runs
  try {
    const { added, changed, removed, skipped } = await backend.updateGithub(root.id);
    const parts = [
      added.length && `New: ${names(added)}.`,
      changed.length && `Changed: ${names(changed)}.`,
      removed.length && `Removed: ${names(removed)}.`,
    ].filter(Boolean);
    if (parts.length) {
      dropKept(root.id); // what is kept of it is the note before the update
      await loadRoots();
      const open = state.current?.root === root.id ? state.current.path : null;
      // A note that is gone says so in place of its text; a changed one is read again.
      if (open && removed.includes(open)) await openDoc(root.id, open).catch(() => {});
      else if (open && changed.includes(open)) await openDoc(root.id, open, { keepScroll: true }).catch(() => {});
    }
    const text = [parts.join(' ') || 'No note changed on GitHub.', notRead(skipped)].filter(Boolean).join(' ');
    await ask(parts.length ? `${root.name} was updated` : `${root.name} is up to date`, text);
  } catch (err) {
    await ask(`${root.name} could not be updated`, err.message);
  } finally {
    button.disabled = false;
    row?.classList.remove('busy');
  }
}

const githubDialog = $('mdr-github');
const githubError = $('mdr-github-error');

async function showTokenState() {
  let saved = false;
  try {
    saved = await backend.githubToken();
  } catch {
    /* shown as not saved */
  }
  const where = backend.kind === 'web' ? 'in this browser, on this device' : 'in a file only your user can read';
  const state = $('mdr-github-token-state');
  state.textContent = saved
    ? `✓ A token is saved ${where}, and is used for every repository you add. It cannot be read back, only replaced or forgotten.`
    : `No token is saved. Public repositories need none. For private ones, paste a token that may read them (a fine-grained token with read-only "Contents" access to those repositories is enough) and save it once: it is kept ${where}.`;
  state.classList.toggle('ok', saved);
  $('mdr-github-token').placeholder = saved ? 'A new token, to replace the saved one' : 'GitHub token';
  $('mdr-github-token-save').textContent = saved ? 'Replace token' : 'Save token';
  $('mdr-github-token-clear').hidden = !saved;
}

// The dialog has two steps: the address (and the token), then the folders of that repository.
// For a repository that is already in the list it opens at the second step: `have` then maps
// each of its folders that is a source to that source ('' is the whole repository), and
// ticking or unticking adds or removes sources.
const picking = { url: '', picked: new Set(), busy: false, have: null };
// The note that a link asked for while its source was not in the list ("Start"): opened once
// the user has added that source.
let pending = null;

function showGithubStep(folders) {
  $('mdr-github-step-address').hidden = folders;
  $('mdr-github-step-folders').hidden = !folders;
  $('mdr-github-back').hidden = !folders || !!picking.have;
  $('mdr-github-add').textContent = folders ? 'Add' : 'Next';
  githubError.textContent = '';
}

// While a listing or an adding runs, the dialog can be neither left nor stepped back in.
function setGithubBusy(busy) {
  picking.busy = busy;
  for (const id of ['mdr-github-add', 'mdr-github-back', 'mdr-github-cancel']) $(id).disabled = busy;
  if (!busy) $('mdr-github-busy').textContent = '';
}

// `address`: one to start with (a note opened from a link, see "Start"). The user still adds it.
async function openGithub(address = '') {
  picking.have = null;
  if (address) $('mdr-github-url').value = address;
  $('mdr-github-title').textContent = 'Add from GitHub';
  showGithubStep(false);
  setGithubBusy(false);
  $('mdr-github-busy').textContent = '';
  $('mdr-github-token').value = '';
  githubDialog.showModal();
  $('mdr-github-url').focus();
  await showTokenState();
}

// Resolves to whether the token in the field is now saved.
async function saveToken() {
  githubError.textContent = '';
  const field = $('mdr-github-token');
  if (!field.value.trim()) {
    githubError.textContent = 'Paste a token into the field first.';
    return false;
  }
  const button = $('mdr-github-token-save');
  button.disabled = true;
  try {
    await backend.saveGithubToken(field.value);
    field.value = '';
    return true;
  } catch (err) {
    githubError.textContent = `The token was not saved. ${err.message}`;
    return false;
  } finally {
    button.disabled = false;
    await showTokenState();
  }
}

const noteCount = (n) => (n === 1 ? '1 note' : `${n} notes`);
// The folders that are ticked, without those inside another ticked one. '' is the whole repository.
function chosenFolders() {
  if (picking.picked.has('')) return [''];
  return [...picking.picked].filter((path) => ![...picking.picked].some((other) => other !== path && path.startsWith(`${other}/`)));
}

const covers = (parent, path) => parent !== path && (parent === '' || path.startsWith(`${parent}/`));
// For a repository already in the list: the folders to add and the ones to take out. A
// folder that is a source goes when it is unticked, or when a folder around it is newly added.
function folderChanges() {
  const have = picking.have || new Map();
  const add = chosenFolders().filter((path) => !have.has(path));
  const remove = [...have.keys()].filter((path) => !picking.picked.has(path) || add.some((parent) => covers(parent, path)));
  return { add, remove };
}
const folderName = (path) => path || 'the whole repository';
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A folder inside a ticked one is shown ticked and cannot be changed: it comes with its parent.
function syncFolderChoices() {
  const chosen = chosenFolders();
  for (const box of $('mdr-github-folders').querySelectorAll('input')) {
    const covered = chosen.some((path) => covers(path, box.value));
    box.checked = covered || picking.picked.has(box.value);
    box.disabled = covered;
  }
  const button = $('mdr-github-add');
  if (picking.have) {
    const { add, remove } = folderChanges();
    button.textContent =
      add.length && remove.length ? `Add ${add.length}, remove ${remove.length}`
      : add.length ? `Add ${count(add.length, 'folder')}`
      : remove.length ? `Remove ${count(remove.length, 'folder')}`
      : 'No change';
    button.disabled = !add.length && !remove.length;
    return;
  }
  button.textContent = chosen.length > 1 ? `Add ${chosen.length} folders` : 'Add';
  button.disabled = chosen.length === 0;
}

function showFolders(listing) {
  const have = picking.have;
  picking.picked = new Set(have ? have.keys() : []);
  $('mdr-github-repo').textContent =
    (have
      ? `${listing.repo}, branch ${listing.ref}. The ticked folders are in your list. Tick another to add it, untick one to remove it.`
      : `${listing.repo} · ${listing.ref}. Tick what to add; each ticked folder becomes its own source, with its sub-folders.`) +
    (listing.truncated ? ' The repository is large: not every folder is listed, and the counts may be too low.' : '') +
    (listing.skipped?.length ? ` ${notRead(listing.skipped)}` : '');
  const listed = [{ path: '', count: listing.total }, ...listing.folders];
  // A folder in the list that GitHub no longer shows can still be removed here.
  const gone = have ? [...have.keys()].filter((path) => !listed.some((row) => row.path === path)) : [];
  const rows = [...listed, ...gone.map((path) => ({ path, count: null }))].map(({ path, count: notes }) => {
    const item = el('li', { className: have?.has(path) ? 'have' : '' });
    const label = el('label');
    const box = el('input');
    box.type = 'checkbox';
    box.value = path;
    box.addEventListener('change', () => {
      if (box.checked) picking.picked.add(path);
      else picking.picked.delete(path);
      syncFolderChoices();
    });
    const depth = path ? path.split('/').length : 0;
    label.style.paddingLeft = `${8 + depth * 18}px`;
    label.title = path || listing.repo;
    const text = notes === null ? 'not on GitHub any more' : noteCount(notes);
    label.append(
      box,
      el('span', { className: 'folder-name', textContent: path ? path.slice(path.lastIndexOf('/') + 1) : 'Whole repository' }),
      el('span', { className: 'folder-count', textContent: have?.has(path) ? `in your list, ${text}` : text }),
    );
    item.append(label);
    return item;
  });
  $('mdr-github-folders').replaceChildren(...rows);
  showGithubStep(true);
  syncFolderChoices();
}

// The folders of a repository that is already in the list, to add others or remove some.
async function openFolders(root) {
  const { repo, ref } = root.github;
  picking.url = `https://github.com/${repo}/tree/${ref}`;
  picking.have = new Map(
    state.roots.filter((r) => hasFolders(r) && r.github.repo === repo && r.github.ref === ref).map((r) => [r.github.sub || '', r]),
  );
  picking.picked = new Set(picking.have.keys());
  $('mdr-github-title').textContent = `Folders of ${repo}`;
  $('mdr-github-repo').textContent = '';
  $('mdr-github-folders').replaceChildren();
  showGithubStep(true);
  githubDialog.showModal();
  setGithubBusy(true);
  $('mdr-github-busy').textContent = 'Reading the repository…';
  try {
    showFolders(await backend.githubFolders(picking.url));
  } catch (err) {
    githubError.textContent = err.message;
  } finally {
    setGithubBusy(false);
    syncFolderChoices();
  }
}

async function addGithub() {
  if (picking.busy || $('mdr-github-add').disabled) return;
  const folders = !$('mdr-github-step-folders').hidden;
  const url = folders ? picking.url : $('mdr-github-url').value.trim();
  if (!url) {
    githubError.textContent = 'Paste the address of a repository first.';
    return;
  }
  githubError.textContent = '';
  if (!folders && $('mdr-github-token').value.trim() && !(await saveToken())) return; // a pasted token is meant to be used
  const have = folders ? picking.have : null;
  const gone = have ? folderChanges().remove : [];
  if (gone.length) {
    const yes = await ask(
      gone.length === 1 ? `Remove "${folderName(gone[0])}" from md-reader?` : `Remove ${gone.length} folders from md-reader?`,
      `${gone.length > 1 ? `${names(gone.map(folderName))}. ` : ''}The repository on GitHub is not touched.`,
      'Remove',
    );
    if (!yes) return;
  }
  setGithubBusy(true);
  const busy = $('mdr-github-busy');
  const added = [];
  let removed = 0;
  try {
    let subs = !folders ? null : have ? folderChanges().add : chosenFolders();
    if (!subs) {
      busy.textContent = 'Reading the repository…';
      const listing = await backend.githubFolders(url);
      if (listing.direct || !listing.folders.length) {
        if (!listing.direct && !listing.total) throw new Error('That repository has no .md files.');
        subs = [''];
      } else {
        picking.url = url;
        showFolders(listing);
        return;
      }
    }
    for (const [i, sub] of subs.entries()) {
      busy.textContent = subs.length > 1 ? `Adding ${sub} (${i + 1} of ${subs.length})…` : 'Adding…';
      const root = await backend.addGithub(url, sub);
      added.push(root);
      // Not added a second time if a later one fails.
      if (have) have.set(sub, root);
      else picking.picked.delete(sub);
    }
    // Removed only once everything new is there.
    for (const sub of gone) {
      busy.textContent = `Removing ${folderName(sub)}…`;
      const root = have.get(sub);
      await backend.removeRoot(root.id);
      have.delete(sub);
      removed += 1;
      store.remove(openKey(root.id));
      store.remove(hiddenKey(root.id));
      shownHiddenOf.delete(root.id);
      dropKept(root.id);
      setRecent(without(state.recent, root.id));
      dropJumps(root.id);
      if (state.current?.root === root.id) {
        closeDoc();
        history.replaceState(null, '', location.pathname);
      }
    }
    $('mdr-github-url').value = '';
    githubDialog.close();
  } catch (err) {
    const done = [added.length && `${added.length} added`, removed && `${removed} removed`].filter(Boolean).join(', ');
    githubError.textContent = done ? `${done}, then: ${err.message}` : err.message;
  } finally {
    setGithubBusy(false);
    if (!$('mdr-github-step-folders').hidden) syncFolderChoices();
  }
  if (!added.length && !removed) return;
  await loadRoots();
  if (pending && !githubDialog.open && state.roots.some((r) => r.id === pending.root)) {
    const { root, path, hash } = pending;
    pending = null;
    await openDoc(root, path, { hash }).catch(() => {});
  } else if (!githubDialog.open && added.length === 1 && added[0].kind === 'file') await openDoc(added[0].id, added[0].name, { push: true }).catch(() => {});
  else if (!state.current) showWelcome();
  const left = [...new Set(added.flatMap((root) => root.skipped || []))];
  if (left.length) await ask(added.length === 1 ? `${added[0].name} was added` : `${added.length} folders were added`, notRead(left));
}

$('mdr-github-form').addEventListener('submit', (event) => {
  event.preventDefault();
  addGithub();
});
$('mdr-github-cancel').addEventListener('click', () => githubDialog.close());
// Esc does not close the dialog while a folder is being added.
githubDialog.addEventListener('cancel', (event) => {
  if (picking.busy) event.preventDefault();
});
$('mdr-github-back').addEventListener('click', () => {
  showGithubStep(false);
  $('mdr-github-add').disabled = false;
  $('mdr-github-url').focus();
});
$('mdr-github-token-save').addEventListener('click', saveToken);
$('mdr-github-token-clear').addEventListener('click', async () => {
  githubError.textContent = '';
  await backend.clearGithubToken().catch(() => {});
  await showTokenState();
});

// ---------- Adding a source ----------

// The kinds of source that can be added. Each `add` opens its own dialog.
const SOURCES = [
  { title: 'Folder on this computer', text: 'All the .md files in it, sub-folders included.', add: () => pickLocal(false), local: true },
  { title: 'One file on this computer', text: 'Only that .md file. The rest of its folder stays closed.', add: () => pickLocal(true), local: true },
  { title: 'From GitHub', text: 'A repository, a folder in it or one .md file, read from GitHub. Private ones with a token.', add: () => openGithub() },
];

function buildSourceChoices() {
  // The hosted version has no disk to read: only GitHub is offered there.
  for (const source of SOURCES.filter((s) => !s.local || backend.kind !== 'web')) {
    const button = el('button', { type: 'button' }, [el('b', { textContent: source.title }), el('span', { textContent: source.text })]);
    button.addEventListener('click', () => {
      $('mdr-sources').close();
      source.add();
    });
    $('mdr-source-choices').append(button);
  }
}

// Desktop app only: the system's own dialog.
async function pickLocal(file) {
  try {
    const path = await (file ? backend.pickFile() : backend.pickFolder());
    if (path) await addLocal(path, file);
  } catch (err) {
    await ask(file ? 'The file could not be added' : 'The folder could not be added', err.message);
  }
}
async function addLocal(path, file) {
  const root = await (file ? backend.addFile(path) : backend.addRoot(path));
  await loadRoots();
  // The source is in the list from here on: a note that then fails to open says so itself.
  if (file) await openDoc(root.id, root.name, { push: true }).catch(() => {});
  else if (!state.current) showWelcome();
  return root;
}

$('mdr-add').addEventListener('click', () => $('mdr-sources').showModal());
// ---------- Start ----------

function fromLocation() {
  const q = new URLSearchParams(location.search);
  if (!q.get('root') || !q.get('path')) return null;
  // `src`: the address of the note's source on GitHub, in a link from another browser.
  const src = q.get('src') || '';
  return { root: q.get('root'), path: q.get('path'), hash: location.hash, src: src.length <= 2000 ? src : '' };
}

window.addEventListener('popstate', () => {
  const target = fromLocation();
  if (!target) {
    closeDoc();
    showWelcome();
  } else if (target.root !== state.current?.root || target.path !== state.current?.path) openDoc(target.root, target.path, target);
});

async function start() {
  fillIcons();
  showPanel('sidebar', panelAtStart('sidebar'), false);
  showPanel('outline', panelAtStart('outline'), false);
  setZoom(store.get('zoom', 1));
  state.paged = store.get('view', 'continuous') === 'pages';
  showView();
  buildSettingsForm();
  buildSourceChoices();
  await loadSettings();
  try {
    await loadRoots();
  } catch (err) {
    showNotice('md-reader could not load the list of sources', err.message, { error: true });
    return;
  }
  const asked = fromLocation();
  const target = asked || store.get('last', null);
  if (target && state.roots.some((r) => r.id === target.root)) await openDoc(target.root, target.path, target);
  else if (asked?.src) {
    // A link from another browser ("Print in Safari") to a note whose source is not here yet.
    // Nothing is added by the link: the address is put into the dialog and the user adds it.
    pending = asked;
    showNotice('Add this note\'s source first', 'The link opens a note from a source on GitHub that is not in this browser yet. Add it, and the note opens.');
    openGithub(asked.src);
  } else showWelcome();
}

start();
