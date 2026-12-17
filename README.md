# md-reader

Read Markdown notes with the look of a typeset study PDF, without building the PDF. You choose
what the app may read (folders, single files, GitHub repositories), and it opens `.md` files
only. It runs as a desktop app (Tauri) or as a web page that installs as an app (PWA); both
show the same front end.

| Version | Where it runs | What it can read | Start |
|---|---|---|---|
| Web (PWA) | Any browser, phone or tablet | GitHub repositories | Open <https://luis-serrano-l.github.io/md-reader/> |
| Desktop app | Linux (Tauri) | Local folders and files, GitHub | `npm run desktop` |

Contents: [iPad or phone](#on-an-ipad-or-phone) ·
[Desktop](#run-as-a-desktop-app) · [Use](#use) · [GitHub sources](#github-sources) ·
[What the app can read](#what-the-app-can-read) · [Web version](#web-version-pwa) ·
[The look](#the-look) · [Layout](#layout) · [Test](#test) · [License](#license)

## On an iPad or phone

Nothing to install from a store, nothing to pay.

1. Put the notes in a GitHub repository (public or private).
2. Open <https://luis-serrano-l.github.io/md-reader/> in Safari (iPad, iPhone) or Chrome
   (Android).
3. Safari: **Share → Add to Home Screen**. Chrome: **⋮ → Install app**. Open the app from its
   icon from then on; a plain Safari tab can lose its saved notes after a week without use.
4. **Add → From GitHub**, type `owner/repository`, press **Next** and tick the folders to
   add.
5. Private repositories: paste a token in the same dialog and press **Save token** first. It
   is saved once and used for every repository added later. Make it at GitHub → Settings →
   Developer settings → Fine-grained tokens, with access to the repositories to read and the
   permission **Contents: Read-only**.

Notes that were opened once can be read again without a network. The update button of a
source (two arrows in a circle) fetches new versions.

A tap on the middle of a note gives it the whole screen; in pages view the pages then turn
sideways, like a book (see [Reading full screen](#reading-full-screen)). Opened from the Home
Screen icon, the app has its own window, below the row with the clock: a web page cannot hide
that row, only an app from the App Store can. An icon added before this was so keeps the old
window, drawn under the clock: remove it from the Home Screen and add it again.

## Run as a desktop app

Needs Rust and, on Linux, the WebKitGTK development packages
(`libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev`), plus Node 20 or newer for the build tool
only: no Node process runs in the app.

```sh
npm install              # the Tauri command-line tool
npm run desktop          # run from source
npm run desktop:build    # release build
```

The release build writes the program to `src-tauri/target/release/md-reader` and a package to
`src-tauri/target/release/bundle/deb/md-reader_0.1.0_amd64.deb` (about 2 MB). Install it with
`sudo apt install ./src-tauri/target/release/bundle/deb/md-reader_0.1.0_amd64.deb`.

## Use

1. Click **Add** (the folder with a plus, above the list) and pick a kind of source. Any mix of them can be in the list at once.

   | Source | What is added |
   |---|---|
   | Folder on this computer | All its `.md` files, sub-folders included |
   | One file on this computer | Only that `.md` file; the rest of its folder stays closed |
   | From GitHub | A repository, a folder in it, or one `.md` file, read from GitHub |

   Folders and files on this computer are for the desktop app, which opens the system's
   dialog. The web version offers GitHub only.
2. Click a note to read it.
3. Remove a source with the bin button next to its name. Local files stay on disk, and a
   repository on GitHub is not touched.

### GitHub sources

Type an address in **Add → From GitHub** and press **Next**. Both versions read GitHub the
same way, through its API; nothing is cloned and `git` is not needed.

| Address | What happens |
|---|---|
| `https://github.com/owner/repo` or `owner/repo` | The folders that hold notes are listed, each with its number of notes. Tick the whole repository or any folders |
| `https://github.com/owner/repo/tree/main` | The same, for branch `main` |
| `https://github.com/owner/repo/tree/main/notes` | Adds the folder `notes` on branch `main` at once |
| `https://github.com/owner/repo/blob/main/notes/a.md` | Adds that one file at once |

- Each ticked folder becomes its own entry in the list, with its sub-folders, and is updated
  or removed on its own. A folder inside a ticked one comes with it.
- The folder button on such an entry opens the list of folders again, with the ones you have
  ticked: tick another to add it, untick one to remove it.

- The list of notes is read when the source is added; each note is fetched when it is opened.
- The update button on the entry (two arrows in a circle) reads the list again and names the notes that are new, changed or removed.
- md-reader only reads: it never commits or pushes. A branch name with a `/` in it cannot be
  given in an address.
- **Without a network** the desktop app cannot open a note from GitHub (the web version keeps
  the notes already opened). To read a repository offline on the desktop, clone it yourself
  and add its folder. The same goes for a repository too large for GitHub to list in one
  answer.
- **Submodules** inside a folder you add are read with it, those of submodules too: their
  notes show where the repository has them, at the commit the repository names, and links and
  images work across the border. The list of folders counts them. A single file reads none.
  - Only submodules that are on GitHub are read; the address in `.gitmodules` may be an
    `https://github.com/…` one, `git@github.com:…`, or relative (`../other.git`).
  - A private submodule needs a saved token that may read *its* repository as well. A
    fine-grained token is given per repository: add the submodule's repository to it.
  - One that cannot be read is left out and named after adding and after each update; an
    update tries it again. At most 30 submodules per source, 5 deep.
- **Private repositories**: paste a GitHub token in the same dialog and press **Save token**,
  once; it is then used for every repository. A fine-grained token with read-only "Contents"
  access to the repositories is enough. GitHub is asked at once whether the token is accepted.
  The desktop app saves it in `~/.config/md-reader/github-token`, readable by your user only.
  The app can replace or forget it but never shows it again. The page reads it to send it with
  its requests, to `api.github.com` only.

| Control | What it does |
|---|---|
| Panel, left edge of the bar | Show or hide the list of notes |
| Magnifying glass at the top of the list, or `Ctrl+E` | Find a file by its name: a field opens, and the list shows only the notes whose file name contains what you type (capitals do not matter), with their folders open. `Enter` opens the first one; `Esc` or the button again puts the field away and brings the whole list back |
| A folder in the list | Folders start closed. The ones you open are remembered for each source, on this device; the folder of the open note is shown open |
| Crossed-out eye, at the end of a folder or a note in the list | Hide it. It leaves the list until you show it again; kept for each source, on this device. With a mouse the button shows while the pointer is on the row. On a touch screen: swipe the row to the left; "‹ Hide" shows in the space it leaves, and letting go once it turns bold hides the row |
| Show hidden, at the end of a folder | Shows what that folder hides, dimmed. The same button brings a row back; on a touch screen, a swipe to the right ("Show ›") |
| **All notes**, in the field of "Find in note", or `Ctrl+Shift+F` | Search a text in all notes: what the field holds is looked for everywhere; in the dialog, type another and press `Enter`. With no note open, the magnifying glass of the bar goes straight there. Every source is searched, or the folders and files you tick under **Chosen folders and files**; hidden ones never. Each result names its note and shows the line; choosing one opens the note at that line, and the arrow at the top left brings you back. Case is ignored, at least two characters, the first 200 results. Notes on this computer are searched by the desktop app; for a GitHub source each note is read from GitHub (the first 300 of a source), so the first search takes longer |
| Clock, after the note's name | Recent notes: the notes opened before this one, the latest first, to go back to one. Kept on this device |
| Arrow at the top left of the note | Jump back: shown for two minutes after a link, a section or a highlight chosen in the right panel, or a search took you elsewhere. It returns to the line you were at, one jump at a time, in another note too |
| Magnifying glass, or `Ctrl+F` | Find in note: a field for the text to look for. Every match is highlighted, and the first one shown is the first in bold, where the note defines the term (with none in bold, the first from where you are); `Enter` goes to the next, `Shift+Enter` to the previous, `Esc` closes. In a browser, `Ctrl+F` once more from the field gives the browser's own search |
| Sliders | View (continuous or pages), zoom, fonts and colours. What you change shows at once in the note behind the dialog and is kept only by **Save**; **Cancel**, `Esc` or a click outside puts everything back as it was. In pages view `Page Up` / `Page Down` move one page, and "page 3 of 12" is shown at the bottom of the note |
| − 100% + in that panel | Zoom the note, in full screen too (`Ctrl` with `+`, `-` or `0` in the desktop app, panel open or not) |
| Four corners, or `F` | Full screen on or off (`Esc` also leaves; `F11` too in the desktop app). Not on a touch screen, where an open note is always in full screen |
| Two sheets, top right of a code block | Copy the code (not printed) |
| Panel, right edge of the bar | Show or hide the right panel, which lists the sections of the note or its highlights (two tabs). Below 1387px of width it lies over the note |
| Select text in the note | Highlight it: a small bar at the selection offers four colours and a comment; `H` highlights in the colour used last. A click on a highlight brings the bar back, to change its colour, comment on it or remove it. The Highlights tab of the right panel lists them and goes to the one chosen. Kept on this device, never written to the note, not printed; removing a source deletes the highlights of its notes |
| Click a line with a triangle | Open or close the text folded under it: what the note writes as `<details>` and `<summary>`, each tag alone on its line, as GitHub shows it. In pages view the pages are cut again. A search match, a highlight or a section inside a closed fold opens it. What you opened or closed lasts while the note is open; the note is not changed |
| Click a checkbox of a task list | Tick or untick it. The note is not changed: a box that differs from the file is amber (ticked here, or emptied here) instead of green or grey, as a reminder of what to change in your editor. Once the file says the same, it has the normal colour again. A second click takes it back. Kept on this device; removing a source deletes them |

### Reading full screen

Full screen shows the note and nothing else. A tap or a click on the note shows the top bar
over it (to search, change the view or leave) and again hides it. The name of the note in the
bar is a button: it brings the list of notes, to open another without leaving full screen. The
panel button at the right edge of the bar brings the sections and the highlights over the note;
choosing one goes there and puts the panel and the bar away.

On a touch screen (iPad, iPhone) an open note is always in full screen: there is no button to
enter or leave it, and a tap on the note only shows or hides the bar.

In pages view full screen is a book: each page has the size of the screen, one at a
time, and the pages turn sideways. Swipe, tap or click in the
outer fifth of the screen on either side, or use `←` `→`, `Page Up` `Page Down` or the space bar. Turning the
device keeps your place. Continuous view stays one sheet that scrolls down.

The open note reloads by itself when the file changes on disk and keeps its scroll position.
In the desktop app the list of a local folder follows the disk too: a note that is added,
removed or renamed shows without a click.
Links to other `.md` files open inside the app; web links open in a new tab (in the
desktop app, in your browser).

## What the app can read

- Nothing until a source is added. The list is saved in `~/.config/md-reader/config.json`
  (override with the `MD_READER_CONFIG` environment variable; the token file then goes next
  to that file instead).
- Documents: `.md` only.
- Images linked from a note (`.svg .png .jpg .jpeg .gif .webp`), and only from inside an added
  folder.
- A single file: that file only, plus the images in its own folder or below. A file that sits
  directly in the home folder or at the top of the disk shows no images.
- Paths with `..` and symlinks that lead outside an added folder are refused. A GitHub source
  is read from GitHub only and never opens a path outside the folder that was added.
- The address of a submodule is text from the repository, so it is never handed on as it is:
  only one that names a GitHub repository is used, and then only its owner and name.
- Raw HTML inside a note is shown as text, not run.
- Desktop app: the page can call only the app's own commands; it has no general file access,
  and it connects to `api.github.com` and `raw.githubusercontent.com` only.

## Web version (PWA)

`public/` is a complete static site. Opened in a browser, the page runs without a server: sources are GitHub repositories only, read through GitHub's API,
and the page installs as an app on a phone or tablet.

- **Published** at <https://luis-serrano-l.github.io/md-reader/> by
  `.github/workflows/pages.yml`, which uploads `public/` on every push to `main`.
- **Your own copy**: fork the repository and turn on Pages (Settings → Pages → Source: GitHub
  Actions), or copy `public/` to any static HTTPS host. Nothing to build. It works below a
  sub-path too.
- **What leaves the device**: requests to GitHub for the repositories you add, and nothing
  else. The site has no server of its own, no account and no tracking.
- **Offline**: the app itself and every note and image already opened are kept on the device.
- **Private repositories**: the same token field. In this version the token is kept in the
  browser's storage on that device and sent to `api.github.com` only; anyone who can use that
  browser profile can use it, so give it read-only access to the few repositories you need.
- Without a token GitHub allows 60 list requests an hour per address (adding a source and updating
  each use one or two, plus one for every submodule). Opening notes does not count.
- Forgetting the token, or removing the last source of a repository, also deletes the notes
  kept from it for offline reading.
- Not there: local folders and files, reloading when a file changes (use the update button).

## The look

The sliders button opens **View, fonts and colours**: continuous or pages view, three looks
(Study, Plain white, and Dark: warm charcoal paper with light headings, made for reading at night), the fonts of the text, headings and code,
the text size, the page (margins, space between lines, and whether every line is spread up to the
right margin), and four colours (paper, text, headings, accent). Everything is remembered once saved.

On a tablet held upright or a phone, the list of sources lies over the note and a tap on the
note puts it away; the page margins shrink so the text keeps its width.

Printing (the browser's own print command; the app has no Print button for now) uses Letter pages with the study PDF's margins. A table row, a code block or a diagram
with its lead-in paragraph is not cut in two when it fits on a page.

`public/study.css` is a screen version of the stylesheet used for the study PDFs: warm paper,
serif body text, blue sans-serif headings, striped tables, full-width diagrams. Every font and
colour is a CSS variable at the top of that file.

A table that compares good and bad is coloured by its words, with nothing to add to the note.
A column headed `Good`, `Best`, `Strength` or `Benefit` is green and its cells start with a
circled plus; one headed `Bad`, `Worst`, `Weakness`, `Problem` or `Catch` is red with a circled
minus. The same goes for a row whose first cell is `Good`, `Good for`, `Good when`, `Best for`,
`Bad` or `Weak point`. A cell that holds one verdict word alone (`Best`, `Good`, `Better`,
`Bad`, `Worse`, `Worst`, `Poor`) takes the colour without the icon. The first column is the
subject of the table, so `Problem | Meaning | Fix` stays plain and a verdict word there is not
coloured; it is a side only for `Benefit`, or in a table of the two sides alone (`Good | Bad`).

The note is shown as one continuous sheet, or, in pages view, cut into Letter pages like the
PDF, with a page number on each and "page 3 of 32" in the top bar. A page is never cut through
a table row or a diagram with its lead-in paragraph, a heading is never left alone at the bottom
of a page, and a table that continues on the next page repeats its header row. The view is
remembered, and switching keeps the place being read.

## Layout

| Path | Role |
|---|---|
| `public/` | Front end: plain HTML, CSS and JavaScript, no build step |
| `public/render.js` | Markdown to HTML, in the page |
| `public/pages.js` | Pages view: cuts the rendered note into Letter pages |
| `public/highlights.js` | Highlights: finds a marked passage again in the text of the note |
| `public/checks.js` | Checkboxes ticked in the reader: which boxes differ from the file |
| `public/jumps.js` | Jump back: the places left by a jump |
| `public/search.js` | Search in all notes: the lines of a note that hold a text, which notes are searched |
| `public/icons.js` | The icons of the buttons, drawn as SVG |
| `public/settings.js` | Fonts and colours: the looks, the font lists, checking of stored values |
| `public/backend.js` | The one place that talks to the desktop app or to GitHub |
| `public/web-backend.js` | GitHub sources, in both versions; the whole back end of the web version |
| `public/sw.js`, `manifest.webmanifest`, `icons/` | Web version: offline cache, install data |
| `public/github-url.js` | Reads a GitHub address and the addresses of submodules |
| `public/vendor/` | Browser builds of markdown-it and highlight.js (`npm run vendor` refreshes them) |
| `src-tauri/src/lib.rs` | Desktop app: commands, image protocol, file watching |
| `src-tauri/src/roots.rs` | Desktop app: list of sources and the path guard, with its tests |
| `src-tauri/src/token.rs` | Desktop app: the file that holds the GitHub token |
| `test/` | Tests for the renderer, the settings, GitHub addresses, the GitHub guard and the desktop back end |
| `.github/workflows/pages.yml` | Publishes `public/` to GitHub Pages |
| `ROADMAP.md` | Planned work |
| `CLAUDE.md` | Rules and map of the code for contributors (human or AI) |

## Test

```sh
npm install                      # once, for the renderer tests
npm test                         # renderer, settings, GitHub sources, desktop back end
(cd src-tauri && cargo test)     # desktop app: path guard, config file, token file
npm run web                      # the web version on http://localhost:4747, to try a change
```

## Roadmap

See [ROADMAP.md](ROADMAP.md): sign-in for the web version, and packages for macOS and
Windows.

## License

[MIT](LICENSE). The libraries in `public/vendor/` keep their own licences:
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
