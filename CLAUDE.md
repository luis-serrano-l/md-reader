# md-reader

App that renders `.md` files from user-chosen sources (local folders, single local files,
GitHub folders or files) with the "study PDF" look. One no-build front end (`public/`). GitHub
sources are read through GitHub's API by `public/web-backend.js` in both versions; that is all
the web version has (a static site and PWA, wherever `public/` is opened in a browser). The
Tauri app (`src-tauri/`, desktop version) adds local sources and is the only code that reads
the disk. There is no server. See `README.md` for usage and
`ROADMAP.md` for what is open.

## Commands

```sh
npm run web                # the web version on http://localhost:4747 (python3 http.server)
npm test                   # node --test, no extra tooling
node --check public/app.js # syntax check for the front end
npm run desktop            # desktop app from source (tauri dev)
npm run desktop:build      # release binary + .deb under src-tauri/target/release
(cd src-tauri && cargo test)   # path guard, config file, token file
npm run vendor             # refresh public/vendor/ from node_modules
```

For manual testing of the desktop app, use a scratch list of sources so the owner's real one
is untouched: `MD_READER_CONFIG=/some/tmp/config.json src-tauri/target/debug/md-reader`. With
it set, the list of GitHub sources (key `github` of that file) and the token file
(`github-token`, next to it) are scratch too. Close the desktop app before `npm run desktop:build`, or packaging fails with "Text
file busy".

## Rules that must not be broken

- **`.md` only.** Documents are `.md`; the only other files served are images linked from a
  note. Do not add routes that serve other file types.
- **One path guard per kind of source.** Local (desktop only): every command and the `mdr`
  image protocol go through `RootStore::resolve_inside` in `src-tauri/src/roots.rs`. Never
  build a file path from request input anywhere else; a change to the guard comes with a test
  in the `tests` module of `roots.rs`. GitHub (both versions): `resolveInside` in
  `public/web-backend.js`, tested in `test/web.test.js`. The two follow the same rules; keep
  them so.
- **Sources.** Local: an entry of `roots` in the config file is a string (folder) or
  `{ path, kind: "file" }`. A single file opens only itself, plus images in its folder or
  below (none when that folder is the home folder or `/`). An entry with `github` (a copy
  that an earlier version downloaded) is not loaded. GitHub: the list is the page's own
  (`{ id, repo, ref, sub, kind, files, mounts }`), kept in `localStorage` by the web version
  and under the key `github` of the config file by the desktop app. Rust stores that list as
  given and never reads it: no path on disk is ever built from it.
- **GitHub is read through its API only**, by the page (`web-backend.js`). There is no `git`
  and no clone, and Rust makes no network request. An address is checked part by part by
  `parseGithubUrl`, a folder chosen in the dialog by `isFolderPath` (no `..`, no empty or odd
  segment); only what passed goes into a URL, each part encoded. The app only reads: never a
  commit or a push.
- **Submodules.** The address in `.gitmodules` is text from the repository: it is never
  passed on. `submoduleRepo` in `github-url.js` turns it into an owner and a name or refuses
  it (lists of good and bad addresses in `test/github.test.js`), and the address that `fetch`
  sees is built from those two. A source keeps `mounts` (`{ path, repo, ref }`, `ref` a full
  commit id); only `locate`, called by `resolveInside`, turns a path into the repository it
  is read from, and it checks each mount again. A submodule's path must pass the segment
  rule; there is a limit on their number and depth.
- **The token goes to `api.github.com` only.** The page needs it to send it, so it can read
  it; nothing shows it again, no error message contains it, and it is never part of a URL or
  of the list of sources. Desktop: saved in `github-token` (mode 0600) next to the config
  file (`src-tauri/src/token.rs`), handed to the page by the `github_token` command. Web: in
  the browser's Cache storage (`mdr-private`), read by `web-backend.js` and `sw.js`. Where no
  service worker answers `gh-asset?…` (the desktop app), `fillImages()` fetches the images of
  a private repository with it and shows them as blobs: images only, typed by extension.
- **Nothing is readable until the user adds a source.** Do not pre-add any, and do not write
  the owner's `~/.config/md-reader/config.json` or `github-token` from code or during testing.
- **The desktop page gets no plugin permissions.** `src-tauri/capabilities/default.json` grants
  `core:default` only. The folder dialog and the link opener are called from Rust commands
  (`pick_folder`, `open_external`), never from the page.
- **No server.** Nothing in this project listens on a port. Do not add one without asking.
- **No raw HTML from notes.** markdown-it runs with `html: false`; the front end assigns the
  rendered HTML with `innerHTML` and relies on that. The one exception is read, not passed on:
  an `<img>` tag with quoted attributes becomes the same token as `![alt](src)` (`mdr_img` in
  `render.js`), keeping only `src`, `alt`, `title` and a width, the width as an attribute.
  The second, folded text: lines that are exactly `<details>` or `<details open>`, a one-line
  `<summary>…</summary>` and `</details>` become tokens of their own (`mdr_details` in
  `render.js`), rendered as a fixed `<details class="fold">` and `<summary>`; only `open` is
  kept, and any other form stays text (lists of both in `test/render.test.js`).
- **No inline styles or inline scripts.** The page's Content-Security-Policy forbids them (set
  in `src-tauri/tauri.conf.json` for the desktop app; the web version adds its own as a
  `<meta>` from `web-backend.js`, since a static host sends none; keep the two in step: both
  allow connections to `api.github.com` and `raw.githubusercontent.com` and nowhere else). Table
  alignment is a class (`align-right`), not a `style` attribute. Setting `element.style` from
  JavaScript is fine.
- **No Electron, ever** (owner's rule: too heavy on RAM). The desktop app, when built, is Tauri.
- **Keep it light.** No bundler, no framework, no build step. The page uses three libraries, committed as browser builds in `public/vendor/`:
  `markdown-it`, `markdown-it-task-lists`, `highlight.js`. Rust crates: `tauri`,
  `tauri-plugin-dialog`, `tauri-plugin-opener`, `notify`, `serde`, `serde_json`,
  `percent-encoding`. There is no git or HTTP library, and the `git` program is not run: the
  page's own `fetch` reads GitHub. Development only (npm): `@tauri-apps/cli` (builds the desktop app) and
  `@highlightjs/cdn-assets` (the browser build of highlight.js copied into `public/vendor/`).
  Ask before adding another to any of these lists.

## Where things are

- `public/render.js`: markdown-it setup, run in the page and imported by the tests. It imports
  nothing; the libraries are passed to `createRenderer()`. Core rules add heading ids and the
  outline, rewrite relative images to asset URLs and relative `.md` links to in-app links, and
  wrap a `.svg` diagram with the paragraph that introduces it (`.diagram-block`). `mdr_polarity`
  gives the cells of a table their side: a column headed `Good` or `Bad`, or a row that starts
  with one (word lists at the top of the file), gets `good`/`bad` and `mark`, which
  `study.css` paints green with a circled plus and red with a circled minus (`--good`,
  `--bad`); a cell that is one verdict word (`**Best**`) gets the colour alone. The first
  column is the subject and counts only for `Benefit`, or next to its opposite (`Good | Bad`).
- Folded text (`render.js`, `mdr_details`; `app.js`, "Folded text"): the body of a fold is
  Markdown, a fold may hold a fold (five deep at most), a fold without a summary is called
  "Details". The look is `.fold` in `study.css` (`--fold-ink`, `--fold-mark`, `--fold-rule`).
  What the reader opened or closed is kept while the note is open (`state.folds`, by order in
  the note, memory only) and put back by every layout (`applyFolds()`, on the sheet and on
  the copy the pages are cut from). A fold that opens or closes in pages view lays the note
  out again (`foldChanged()`). There the app opens and closes it itself: the click on its
  line is stopped, `state.folds` gets the new state and the pages are cut, so the fold is
  never seen open on the old pages (the browser would open it first and spill it over the
  page); `reveal()` does the same.
  `pages.js` moves a closed fold whole and cuts an open one
  between its blocks (`splitFold`: the rest is a `div.fold.cont`, the summary never stays
  alone). Code that shows a node that may be folded away calls `reveal(node)` first: it
  returns null, or in pages view a promise for the new layout, after which the node has to
  be found again (`showMatch`, `showMark`, `showRevealed`, `followHash`). `showPlace` shows
  the fold's line when the place is folded away (`seenFor`).
- `public/pages.js`: pages view. `paginate(sheet)` moves the rendered blocks into
  `<section class="page">` elements, measuring as it goes; a block that does not fit is split
  (text between lines, lists between items, tables between rows) or starts the next page. The
  second half of a split block has class `cont`. `app.js` always lays the note out again from
  the rendered HTML (`layout()`), so a view change, a font change or printing never works on
  already-cut pages. It needs a real browser layout, so it has no unit test.
- `public/find.js`: find in note. `findMatches(blocks, query)`, pure, tested in
  `test/find.test.js`: the text nodes of each block in, positions out (case ignored, a match
  may cross inline elements, never two blocks). `firstMarked(matches, marked)` gives the match
  a new search starts at: the first that begins in bold (`strong`), from the top of the note;
  with none, `runFind()` takes the first from the last match or from the top of the screen. `app.js` ("Find in note") turns them into
  ranges and marks them with the CSS Custom Highlight API (`mdr-find`, `mdr-find-current`,
  styled in `study.css`), so the note's DOM is never changed. The match counter
  (`#mdr-find-count`) sits inside the field, at its right end (`.find-field` in `app.css`
  has the border; empty, the counter takes no room, so the placeholder is whole). The two `Highlight` objects stay
  registered and are emptied and filled (`clear()`, `add()`): WebKitGTK does not paint again
  when one is removed from `CSS.highlights`. A layout makes new text nodes:
  `layout()` searches again, and code that rebuilds the sheet outside it must too.
- `public/highlights.js`: highlights. Pure, tested in `test/highlights.test.js`. A highlight is
  kept as its text, 32 characters before and after, and a position (`anchor`), never as nodes
  or offsets: `resolve` finds it again in the note's text with all white space left out, so a
  page cut or a new layout does not lose it. `app.js` ("Highlights") keeps one list for each
  note in `localStorage` (`mdr:marks:<source>:<path>`, this device only, both versions;
  `removeRoot` deletes a source's) and paints with one registered `Highlight` for each colour
  (`mdr-mark-<colour>`, below the find marks; `@media screen` in `study.css`, so nothing is
  printed). `applyMarks()` runs in `layout()`: code that rebuilds the sheet outside it must
  call it too. The bar (`#mdr-mark-bar`, `popover="manual"`, placed by `app.js`) is for a
  selection or for the highlight that was clicked (`markAt`: a highlight is no element, so
  the click is compared with the rectangles of its ranges); a clicked highlight shows its
  comment above the buttons (`#mdr-mark-said`, a click on it edits it), and the search button
  (`findMarked`) puts the selection or the highlight's text, its first line, into the search
  field. For a selection on a touch screen
  it is docked at the bottom edge of the window and larger (`.mark-bar.docked`; `.top` when
  the selection reaches down there): iOS shows its own menu at the selection and the page
  cannot know where. The right panel has two tabs,
  Sections (`#mdr-sections`, the outline) and Highlights (`#mdr-marks`); a highlight whose
  text is gone stays in the list as "not found". The colours are `--mark-*` on `:root` in
  `app.css`, because the shell shows them too.
- `public/checks.js`: checkboxes ticked in the reader. `clean`, `identify`, `apply` and `toggle`,
  pure, tested in `test/checks.test.js`. The boxes of a task list are rendered disabled
  (`render.js` is not changed); `app.js` ("Checkboxes") enables them in the DOM. What the file
  says is the box's `defaultChecked`; a box that differs from it is a reminder of what to
  change in the file, gets class `manual` (amber, `--check-manual` and `--check-manual-bg` in
  `study.css`, which a look with its own `--check-bg` sets too) and is kept in `localStorage`
  (`mdr:checks:<source>:<path>`, this device only, both versions; `removeRoot` deletes a
  source's) as the item's text without white space and its number among the items with that
  text. A reminder that the file now agrees with, or whose item is gone, is dropped.
  `applyChecks()` runs in `layout()`: code that rebuilds the sheet outside it must call it
  too. An item cut by a page goes on in an
  `li.cont` without a box (`noteBoxes()`).
- `public/tree.js`: the list of notes. `clean`, `setOpen`, `prune`, `folderPaths`,
  `ancestors`, `filterTree` and what hides rows, pure, tested in `test/tree.test.js`. Folders start closed; the ones the reader
  opened are kept for each source in `localStorage` (`mdr:open:<source>`, this device only,
  both versions; `removeRoot` deletes a source's, a folder that is gone leaves the list).
  `app.js` ("List of sources") keeps the tree as read on `root.tree` and draws it with
  `showTree(root)`: draw the list through it, so the open folders come from the store and not
  from the DOM. `markActive()` opens the folders of the open note (`data-by-note`), which is
  not remembered.
  `filterTree(nodes, query)` narrows a tree to the notes whose file name, without `.md`,
  contains what was typed (case ignored), with their folders. The field above the list
  (`#mdr-note-filter`, "Find a note by its name" in `app.js`) draws every source through it
  while it has text (`filtering()`): all folders open, a source without a match hidden, and
  no open or closed folder or source is stored meanwhile. The field is hidden until its
  button at the top of the list (`#mdr-note-filter-open`) or Ctrl+E asks for it
  (`showNoteFilter()`); while it is shown it takes the place of the head of the list
  (brand and buttons hidden, `app.css`), and `Esc` or its close button
  (`#mdr-note-filter-close`) puts it away and empties it; `Enter` opens the first match.
  Hidden folders and files (`setHidden`, `pruneHidden`, `withoutHidden`, `hiddenAmong`):
  a list of paths for each source (`mdr:hidden:<source>`, this device only; `removeRoot`
  deletes it). A hidden row leaves the list and the search by name; the folder it was in
  ends with a "Show hidden (n)" row (on or off in memory only, `shownHiddenOf`), which shows
  them dimmed (`.hidden-row`). Each row is an `li.row` with a `.row-hide` button, shown on
  hover where there is a mouse (`(hover: hover)`). On a touch screen a row is swiped to
  the left to hide it, a hidden one to the right to show it, with no long press (`app.js`,
  "Hidden folders and files": pointer events on `#mdr-roots`; the rules are `gestureStep`
  and `gestureEnd` in `tree.js`, tested): the first move past the slop decides, up or down
  or the wrong way is no gesture, and the click after a swipe is not acted on. The row
  follows the finger and uncovers a `.swipe-hint` ("‹ Hide" or "Show ›" with the eye, bold
  past the threshold), which `app.js` adds to the `li.row` for the time of the swipe.
  `touch-action: pan-y` on the rows leaves the scroll to the browser; `user-select` and
  `-webkit-touch-callout` keep iOS from selecting the name or showing its menu.
- `public/search.js`: search a text in all notes. `cleanQuery`, `searchText`, `inScope`,
  `filePaths`, `pieces` and `pickMatch`, pure, tested in `test/search.test.js`: one result
  for each line that holds the text (case ignored, `fold` of `find.js`), at least 2
  characters, 200 results (`MAX_HITS`). `app.js` ("Search in all notes") has the dialog
  (`#mdr-search`, opened from "Find in note" by its "All notes" button (`#mdr-find-all`) or
  Ctrl+Shift+F, with the text of that field, searched at once when long enough
  (`openSearch(text)`); with no note open the bar's search button opens it. Typed in the
  dialog, a search starts on submit, not while typing): every source, or the folders and files ticked
  in `#mdr-search-scope` (`search.chosen`, memory only); hidden folders and files are never
  searched. A local source is searched by Rust: `backend.searchNotes` → the `search_notes`
  command → `RootStore::search_files` (the store's own walk, each file through
  `resolve_inside`; what the page names only narrows that list, it is never opened) and
  `search_in`, with tests in `roots.rs`. Keep the two sets of rules the same. A GitHub
  source is read by the page (`searchByReading`): a kept note, or `readFresh(root, path,
  { keep: false })`, which does not push opened notes out of the kept ones; six at a time,
  300 notes of a source at most (`MAX_NOTES`, said when reached), what was read kept for ten
  minutes (`searched`, dropped with `dropKept`). No use of GitHub's code search. A new
  search or closing the dialog abandons the one under way (`search.run`). `openHit` opens
  the note, puts the text into "Find in note", shows the match that `pickMatch` takes for
  the result's line (opening a fold) and leaves a step to jump back to.
- `public/recent.js`: recent notes. `visit`, `without` and `clean`, pure, tested in
  `test/recent.test.js`. `app.js` ("Recent notes") keeps the list in `localStorage`
  (`mdr:recent`, this device only, in both versions) and shows it in a native popover under
  its button in the bar, without the open note; each row has a button that takes the note off
  the list (the popover stays open); the notes of a removed source leave it (a
  note that fails to open stays: the network may only be down). Placed with CSS anchor positioning, by `app.js` where there is none.
- Kept notes (`app.js`, above `openDoc`): the notes read in this session stay in memory
  (`keptDocs`, the last 34, by source and path). `openDoc` shows a kept note at once and reads
  it again behind it (`refreshKept`: laid out again only if the text changed); a live reload
  always reads. `warmRecent()` reads the recent notes ahead when the page is idle. A removed
  or updated source drops its notes (`dropKept`). Read a note with `readFresh`, not
  `backend.readDoc`, so the copy stays current.
  Images of a private repository are kept too: `sw.js` answers `gh-asset?…` with its kept
  copy at once and asks GitHub behind it; where there is no worker, `fillImages()` keeps the
  blobs it made (the last 233, by address) until an update, a removed source or a cleared token.
- `public/jumps.js`: jump back. `samePlace`, `push`, `pop` and `withoutRoot`, pure, tested in
  `test/jumps.test.js`: a stack of steps `{ root, path, place }`, `place` as `readingPlace()`
  gives it. `app.js` ("Jump back") keeps it in memory only and shows an arrow at the top left
  of the note (`#mdr-jump-back`, in `.jump-slot`, which marks the top of the desk; in full
  screen with the bar it goes below it by `--bar-h`) for two minutes after the last jump.
  `placeJumpBack()` puts it beside the column of text (`--jump-x` on the slot; called by
  `layout()` and when the desk or the sheet changes size). Where the margin has no room for
  it (a phone held upright) the slot gets `.low` and the arrow goes to the bottom left corner
  of `.main`, into the margin under the text of a page.
  A jump is a link in a note, a section or a highlight chosen in the right panel, a result
  of the search in all notes, or the first match of a search that moves the note
  (`find.noted`). Code that jumps calls
  `noteJump(from)` with `here()` read before anything moved (`jumpSoon()` where the browser
  follows a `#` link itself); a jump that moved nothing leaves no step. Choosing a note in
  the list or in Recent notes is no jump and forgets the stack (`clearJumps()`); a removed
  source takes its steps along (`dropJumps`).
- `public/icons.js`: the icons of the shell, as SVG path data. `icon(name)` builds the element
  with DOM calls (no inline style); a button in `index.html` names its icon with `data-icon`.
- `public/settings.js`: fonts, colours and the page (margins, space between lines, lines spread
  to the full width). Pure data and functions, tested in
  `test/settings.test.js`. A setting only ever becomes a CSS custom property; `normalize()`
  drops anything that is not a known look, a listed font, a number in its range, `true` or a
  `#rrggbb` colour. Margins are a factor (`--margins`) that every margin formula in `study.css`
  and the full-screen one in `app.css` is multiplied by: a new formula needs it too. Printing
  keeps the `@page` margins. The desktop app stores them under `settings` in the config file, written one key
  at a time (`write()`), keeping the rest as it is on disk; the web version uses `localStorage`.
- `public/backend.js`: the only file that knows which back end is there. `window.__TAURI__`
  present: `desktopBackend`, which sends a call to Tauri commands or to the GitHub back end
  by whose source it names (`github.has(id)`); otherwise the web version. New back-end calls
  go here. `test/desktop.test.js` runs it against stand-ins for Tauri and GitHub.
- `public/web-backend.js`: GitHub sources, for both versions. `webBackend({ store, tokens,
  hosted })`: the desktop app passes where its list and its token are kept and `hosted:
  false`; the web version passes nothing and gets `localStorage`, Cache storage, the page's
  CSP, the service worker and the settings. Notes come
  from `raw.githubusercontent.com` (or the API with a token), the list of notes from the git
  trees API (`readAll`: one request per repository, one more per submodule; "not found" leaves
  a submodule out, any other failure fails the reading). Only when `hosted` it registers `sw.js` and adds the manifest link, so the desktop app never
  has a service worker and keeps no notes: there GitHub sources need the network. `public/sw.js`: keeps the app and opened notes for offline use and
  answers `gh-asset?...` (images of private repositories, as images only). A file added to
  `public/` must be added to `FILES` in `sw.js`. All URLs in the page are relative, so the site works below a sub-path.
- `.github/workflows/pages.yml`: publishes `public/` to GitHub Pages on a push to `main`.
  The repository is public: never commit a token, a personal address or a private path.
- `public/github-url.js`: `parseGithubUrl`, `sourceAddress`, `submoduleRepo` and `parseGitmodules`, pure, used
  by `web-backend.js`; lists of good and bad addresses in `test/github.test.js`.
- `src-tauri/src/lib.rs`: the desktop back end, for what is on this computer. Commands
  `list_roots`, `add_root`, `add_file`, `remove_root`, `tree`, `read_doc`, `search_notes`, `watch_doc`,
  `unwatch_doc`, `get_settings`, `save_settings`, `get_github_sources`, `save_github_sources`,
  `github_token`, `set_github_token`, `clear_github_token`, `pick_folder`, `pick_file`,
  `open_external`, `set_fullscreen`; the `mdr://` protocol serves images; a `doc-changed` event tells the page that the open note changed on disk. `tree` also
  watches the folders it read (`watch_tree`; the list comes from the walk in `roots.rs`, never
  from the page) and a `tree-changed` event names a source whose notes or folders were added,
  removed or renamed; the page reads that list again (`refreshTree()` in `app.js`, also when
  the window gets the focus).
- `src-tauri/src/roots.rs`: the list of local sources (load/save of the config file), the path
  guard, the file tree, and the keys `settings` and `github` of the config file, each stored
  as the page gives it. `src-tauri/src/token.rs`: the token file.
- `public/study.css`: the look of the note. A port of the stylesheet behind the study PDFs
  (`~/notes/middle-term-exam-prep/readme-study.css`). Every font and colour is a
  CSS custom property on `.sheet`; add new ones there instead of hard-coding values, because the
  settings panel only sets these variables (the shell's own colours are variables on `:root` in
  `app.css`, set by the same panel).
- `public/app.css`: the shell (folder list, top bar, desk, outline, picker). The three panels
  have fixed grid columns; a hidden panel must not let another slide into its column. Up to
  1154px wide the list of sources lies over the note (`isNarrow()` in `app.js` uses the same
  query); below 1387px the outline does too (`outlineOverlays()`); touch rules sit under `(hover: none)`
  and `(pointer: coarse)`, short windows (a phone on its side) under `(max-height: 520px)`.
  Sizes and spaces are steps of the golden ratio (3 5 8 13 21 34 55 89 px, half steps 27 and 43;
  the list at the top of `app.css`): take a new one from there, and the two panel breakpoints
  are sums of those widths, so they move with them.
  A look that sets `--ui-bg` also sets `--ui-btn`, `--ui-btn-hover`, `--ui-shadow` and
  `--ui-scrim` (tested).
- Full screen (`app.js`, "Full screen"): `.app.reading` on every platform, panels and bar
  hidden, plus the window's own full screen where there is one (`backend.setFullscreen`).
  `.app.chrome` shows the bar over the note (tap on the note, outside the page-turn strips);
  `.app.list` the list of notes over it (the note's name in the bar is a button), `.app.sections`
  the outline over it (its button in the bar; `outlineDone()` puts it and the bar away once a
  section or a highlight is chosen). On a touch screen (`(pointer: coarse)`) an open note is
  always in full screen (`syncTouch()`, called by `openDoc` and `closeDoc`): the full-screen
  button is hidden, `toggleFullscreen()` does nothing and the window's own full screen is not
  asked for; with no note open the shell stays. In pages view it is also
  `.app.book` (one page per screen): `fit()` gives the sheet `--book-w`,
  `--book-h` and the reader's zoom (a wide screen gets wider margins, not larger text), the pages are cut for that size and the desk scrolls sideways with
  scroll snap. `readingPlace()`, `showPlace()`, `turnPage()` and `updateSpy()`
  each have a book branch; a new helper that scrolls needs one too.
  `.app.reading` rules name every `no-sidebar`/`no-outline` combination to win over them.
- The settings dialog (`#mdr-settings`; the view and the zoom are in it, not in the bar)
  tries: a change shows at once in the note behind it and only "Save" keeps it
  (`saveSettings()` in `app.js`: `backend.saveSettings`, then the view and the zoom into
  `localStorage`). Cancel, `Esc` or a click outside puts back what was there when it opened
  (`trying`, `undoSettings()` on the dialog's `close`). While `trying` is set, `setView()` and
  `setZoom()` do not store; the zoom in use is `zoomNow`, never read from the store. A click
  outside closes through `closedby="any"`, and through a click listener where a browser does
  not know the attribute (Safari, WebKitGTK). A new control in the dialog goes through
  `changeSettings()` or follows the same rule.
- Print is switched off: it was not used, and what it exports does not fit the borders of the
  page. The button and the `#mdr-print-safari` dialog are commented out in `index.html`, and
  `printDoc()`, `preparePrint()`, `noteAddress()`, `printInSafari()` and the `beforeprint` /
  `afterprint` rebuild in `app.js` ("Print"), each with a note: commented out, not deleted, so
  it can come back (the export has to fit the borders first). The print rules in `study.css`
  and `app.css` stay active, since the browser's own print command still uses them; it prints
  the note as it is on screen. `homeApp` (`navigator.standalone`) stays, for `.home-app` in
  `app.css`. The receiving side of a "Print in Safari" link stays too: an address may carry
  the source's address on GitHub (`src`; never the token), `start()` puts it into the "Add
  from GitHub" dialog, the user adds it, and `addGithub()` then opens the note that was asked
  for (`pending`). The link itself adds nothing.
  Each page's footer reads "3 of 12" (`.page::after` in `study.css`; the total is the page's
  `data-total`, set by `paginate()`).
- Copy buttons of code blocks (`addCopyButtons()` in `app.js`) are added to the note's DOM, never
  to the rendered HTML, and before `paginate()`: the button floats, so it changes where the
  first lines of code break. Print hides them.
- `public/app.js`: all front-end behaviour. Element ids start with `mdr-`; heading ids in notes
  start with `h-`, so the two never collide.

## Checking a change

- Front-end modules with tests (renderer, settings, GitHub addresses, web guard): `npm test`,
  and add a test for new behaviour. Rust: `cargo test` in `src-tauri/`.
- Desktop app window: run the binary with `GDK_BACKEND=x11` and a scratch `MD_READER_CONFIG`,
  capture it with `xwd -id <window id>` (id from `wmctrl -l`), and click buttons through the
  accessibility interface (`gi.repository.Atspi`, `do_action(0)`). Images are lazy-loaded, so
  wait a few seconds before capturing.
- Look of the note: compare against a real study PDF, for example
  `~/notes/final-exam-prep/notes/p3l1-scheduling-study.pdf`, with a headless Chrome
  screenshot. The page keeps a live-reload connection open, so pass `--timeout=6000` to Chrome
  instead of `--virtual-time-budget`, which never finishes.
- Printing (the browser's own command; the app's button is switched off): `Page.printToPDF`
  through the Chrome DevTools protocol (plain `--print-to-pdf` prints before the note is
  rendered). The page margins are painted by `@page` margin boxes.
- Web version: `npm run web` and open `http://localhost:4747` in Chrome (localhost counts as
  a secure origin, so the service worker runs). For tablet and phone sizes use device emulation
  (`Emulation.setDeviceMetricsOverride` through the DevTools protocol), not the window size.
- GitHub sources in the desktop app: the accessibility interface cannot type into the window's
  fields, and a source's update and remove buttons show on hover only. Put a source into the
  scratch config (key `github`) to try the window; try the dialogs in Chrome with a stand-in
  for `window.__TAURI__` (`Page.addScriptToEvaluateOnNewDocument`), which gives the page the
  desktop back end.
- Front-end behaviour (clicks, panels, full screen) is not covered by tests. Say so when it was
  not tried in a browser.

## Modern Web Guidance (frontend)

Before writing or changing HTML, CSS or client-side JS, use the
`modern-web-guidance` skill (installed as a user-level plugin): search with
`npx -y modern-web-guidance@latest search "<2-5 word capability>"`, then
`retrieve` the matching guide ids and follow them. Prefer native platform
features (`<dialog>`, popover, anchor positioning, container queries, view
transitions, `:user-invalid`) over custom JS or new dependencies. Skip it for
backend, tooling and tests.
