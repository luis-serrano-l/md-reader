# Roadmap

Built so far: the desktop app (Tauri, never Electron) and the web version, a static page that
installs as an app (PWA), published with GitHub Pages at
<https://luis-serrano-l.github.io/md-reader/>. Both have the view, fonts and colours panel,
continuous view and pages view. The desktop app reads local folders,
single local files and GitHub folders or files side by side, with Update and a saved token for
private repositories; the web version reads GitHub. Both read the submodules inside a GitHub
folder.

The Node server that once served the page on localhost is gone: the desktop app is the only
code that reads the disk. So is the desktop app's own GitHub code, which cloned with `git`:
both versions now read GitHub through `public/web-backend.js`, and Rust keeps local sources,
the config file and the token file.

## Still open

**Sign-in for the web version instead of a pasted token.** GitHub's sign-in for a page
without a server needs a GitHub App and a small token-exchange service. Google Apps Script
could be that service; it cannot host the page itself, because an Apps Script web app is shown
inside Google's own frame and cannot serve a manifest or a service worker.

**Desktop packages for macOS and Windows.** They have to be built on those systems. The token
file's "only my user" permission is set on Linux and macOS only; Windows needs its own way.

**An app for iPhone and iPad from the App Store.** The only way to hide the row with the clock
on an iPhone and to read truly edge to edge. Tauri can build it, but it needs a Mac, Xcode and
an Apple developer account.

**Local folders in a browser**, if ever wanted again: a "serve on localhost" mode of the
desktop program, not a second back end.

## Wanted next

### A server

This project has none, by rule. A server is a decision to take first, and probably a second
project that uses `render.js`, `study.css` and the highlight bar from here.

**Where it lives: to decide.** The owner's computer reached over a private network, a small
rented machine, or a hosted function with storage. It holds the model's key and writes files,
so it is for one user and behind a password.

**Checkboxes ticked on every device.** A tick is sent to the server, which changes `[ ]` to
`[x]` in the file; the other devices read it from there. `checks.js` already names a box in a
way the server can find: the item's text and its number among the items with that text.

**An agent that explains.** Select a piece of text and ask for an explanation, shown beside
the note with the file untouched. It then offers a longer one for the file: shown as a
difference, written only when accepted. It is added after the paragraph and marked as the
agent's (`:::explain`), never a rewrite of the owner's words; one commit for each accepted
change, so it can be undone. The renderer has to put each block's source lines on it, so the
selection is found in the file.

## Switched off

**Print.** Not used, and what it exported did not fit the borders of the page. The button left
the settings dialog and its code is commented out in `index.html` and `app.js` ("Print"), not
deleted. The print rules in `study.css` and `app.css` stay, since the browser's own print
command still uses them. If it comes back, the export has to fit the borders first.

## Under consideration

**markdownforest: a site written in Markdown only.** A separate project, not part of this
one: md-reader has no build step, and a site published without JavaScript needs one. Browsers
only read HTML, so "no HTML" means the author never writes any; a build script converts the
notes once and publishes plain pages.

- The shape: the folder tree is the site. A folder is a branch, a `.md` file is a leaf, and
  the path is the route. Inside a page, a heading's section is a branch and its paragraphs,
  lists and tables are leaves.
- Not the shape: a replacement for HTML with branches and leaves instead of `div`s. Markdown
  has no general container, so nesting and layout would need new syntax, which ends up as
  HTML under other names.
- What it can take from here: `public/render.js` (tried in a plain Node script, unchanged:
  `docUrl` and `assetUrl` decide what a route looks like, and each render returns `toc`, the
  headings a page's tree is built from), `public/study.css` and `public/settings.js`. With
  JavaScript as an extra: `find.js`, `highlights.js` and `pages.js`.
- For the build script to handle: `docUrl` gets the path only (the renderer adds the `#`
  anchor itself), and the boxes of a task list come out disabled, which suits a static page.

## Not tried yet

- Highlights in the desktop app's window (WebKitGTK) and on a real iPhone or iPad: tried in
  Chrome only, at desktop size and with a phone's size and touch emulated.
- Submodules against GitHub itself (tried in Chrome against a made-up GitHub, and in the
  tests), and a private submodule with a real token.
- A private repository with a real token, in the desktop app. Its images, which the page
  fetches itself there, were tried in Chrome against a made-up GitHub, in both views.
- The web version with no network at all, and the desktop app without one (it should list the
  GitHub sources and say that GitHub could not be reached when a note is opened).
- Adding, updating and removing a GitHub source in the desktop window itself. The window was
  tried with a source already in a scratch config: it listed it and opened a note of a public
  repository from GitHub. The dialogs were tried in Chrome with a stand-in for Tauri, against
  GitHub itself.
- Full screen, book mode and the page under the clock on a real iPhone or iPad (tried in
  Chrome with device emulation only).
- Reloading a note in pages view when its file changes.
- Hiding a row on a real touch screen: the swipe to the left (hide) and to the right (show)
  were tried in Chrome with touch emulated only. Not seen on an iPhone or iPad: that a swipe
  to the right which starts at the left edge of the screen is not taken by Safari as "back",
  and that a scroll of the list never hides a row by accident. Nor the hover button in the
  desktop app's window.
- The settings dialog on a real iPhone (its footer was measured at 390 px wide with touch
  emulated in Chrome: three buttons on two lines, nothing outside the dialog), and in
  Safari and the desktop window, where a click outside is closed by the page's own code (tried
  in Chrome with the `closedby` attribute taken away).
- The field that finds a note by its name, in the desktop app's window and on a real phone
  (tried in Chrome, at desktop and phone size with touch emulated).
- Folders closed by default in the desktop app's window, and with a local source whose
  folders change on disk (tried in Chrome with a made-up GitHub source, at desktop and phone
  size).
- The search in all notes, in the desktop app's window (its fields cannot be typed into
  from the accessibility interface) and on a real phone. Tried: the Rust side in its tests;
  the dialog in Chrome at desktop and phone size, against a made-up GitHub source, and with
  a stand-in for Tauri for a local source. Not tried: a real local folder searched from the
  window, a GitHub source with hundreds of notes or with a token (each note is one request),
  and a source with more than 300 notes.
- Folded text in the desktop app's window (WebKitGTK) and on a real iPhone or iPad: tried in
  Chrome only, at desktop and phone size, in both views (opening and closing, the pages cut
  again, a search match, a highlight and a section of the outline inside a closed fold, the
  keyboard). Not tried: a diagram or a picture inside a fold in pages view, a fold inside a
  list item cut by a page, and the browser's own print command (it prints a closed fold
  closed).
- The browser's own print command on a note in pages view, now that the app no longer
  rebuilds it as one sheet first.
