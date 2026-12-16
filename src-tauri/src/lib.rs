//! md-reader desktop app. The window shows the same front end as the web version (`public/`);
//! these commands are its back end for what is on this computer: local folders and files, the
//! config file, the token file. Sources on GitHub are read by the page itself. Nothing here
//! reads a note or an image except through `RootStore::resolve_inside`.

mod roots;
mod token;

use notify::event::{AccessKind, AccessMode, ModifyKind};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use percent_encoding::percent_decode_str;
use roots::{default_config_path, may_change_tree, search_in, search_query, Found, GuardError, Kind, RootInfo, RootStore, Tree, DOC_EXTS, IMAGE_EXTS};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::http::Response;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const MAX_DOC_BYTES: u64 = 5 * 1024 * 1024;

struct AppState {
    store: Mutex<RootStore>,
    /// Watches the folder of the note that is open. Replaced when another note is opened.
    watcher: Mutex<Option<Watched>>,
    /// Watches the folders of each local source whose list of notes was read, by source id.
    trees: Mutex<HashMap<String, TreeWatch>>,
}

struct TreeWatch {
    dirs: Arc<Mutex<WatchedDirs>>,
    watcher: RecommendedWatcher,
}

#[derive(Default)]
struct WatchedDirs {
    watched: HashSet<PathBuf>,
    /// Watched folders that were removed or renamed since: their watch is of no use any more,
    /// also when a folder of the same name is there again.
    gone: Vec<PathBuf>,
}

/// The page waits longer than this after a `tree-changed` before it reads the list again, so
/// the events dropped here (a checkout makes thousands) are never the last word.
const TREE_EVENT_GAP: Duration = Duration::from_millis(100);

struct Watched {
    root: String,
    path: String,
    _watcher: RecommendedWatcher,
}

type CommandResult<T> = Result<T, String>;

fn message(err: GuardError) -> String {
    err.message
}

#[derive(Serialize)]
struct Doc {
    path: String,
    source: String,
}

#[derive(Clone, Serialize)]
struct TreeChanged {
    root: String,
}

#[derive(Clone, Serialize)]
struct DocChanged {
    root: String,
    path: String,
}

#[tauri::command]
fn list_roots(state: State<'_, AppState>) -> Vec<RootInfo> {
    state.store.lock().unwrap().list()
}

#[tauri::command]
fn add_root(state: State<'_, AppState>, path: String) -> CommandResult<RootInfo> {
    state.store.lock().unwrap().add(&path).map_err(message)
}

#[tauri::command]
fn add_file(state: State<'_, AppState>, path: String) -> CommandResult<RootInfo> {
    state.store.lock().unwrap().add_file(&path).map_err(message)
}

#[tauri::command]
fn remove_root(state: State<'_, AppState>, id: String) -> CommandResult<()> {
    state.store.lock().unwrap().remove(&id).map_err(message)?;
    state.trees.lock().unwrap().remove(&id);
    // Stop watching a note of the folder that was just removed.
    let mut watched = state.watcher.lock().unwrap();
    if watched.as_ref().is_some_and(|w| w.root == id) {
        *watched = None;
    }
    Ok(())
}

/// The sources on GitHub are the page's own (`public/web-backend.js`); this only keeps them.
#[tauri::command]
fn get_github_sources(state: State<'_, AppState>) -> serde_json::Value {
    state.store.lock().unwrap().github_sources()
}

#[tauri::command]
fn save_github_sources(state: State<'_, AppState>, sources: serde_json::Value) -> CommandResult<()> {
    state.store.lock().unwrap().save_github_sources(sources).map_err(message)
}

/// The saved token, for the page, which sends it to GitHub's API with its requests.
#[tauri::command]
fn github_token(state: State<'_, AppState>) -> Option<String> {
    token::read_token(&state.store.lock().unwrap().config_file())
}

/// The page can save the token or forget it.
#[tauri::command]
fn set_github_token(state: State<'_, AppState>, token: String) -> CommandResult<bool> {
    token::save_token(&state.store.lock().unwrap().config_file(), &token).map_err(message)?;
    Ok(true)
}

#[tauri::command]
fn clear_github_token(state: State<'_, AppState>) -> bool {
    token::clear_token(&state.store.lock().unwrap().config_file());
    false
}

/// The list of notes of a local source. From then on a `tree-changed` event tells the page
/// when a note or a folder of it was added, removed or renamed; the page asks for the list
/// again, which also moves the watch to the folders that are there now.
#[tauri::command]
fn tree(app: AppHandle, state: State<'_, AppState>, root: String) -> CommandResult<Tree> {
    let tree = state.store.lock().unwrap().tree(&root).map_err(message)?;
    watch_tree(&app, &state, &root, &tree.dirs);
    Ok(tree)
}

/// `dirs` comes from the walk of the source (`RootStore::tree`), never from the page. A watch
/// that cannot be set (the system's limit) is left out: the list is then read again when the
/// window gets the focus.
fn watch_tree(app: &AppHandle, state: &AppState, root: &str, dirs: &[PathBuf]) {
    let mut trees = state.trees.lock().unwrap();
    if !trees.contains_key(root) {
        let dirs = Arc::new(Mutex::new(WatchedDirs::default()));
        let (seen, app, payload) = (dirs.clone(), app.clone(), TreeChanged { root: root.to_string() });
        let mut last: Option<Instant> = None;
        let watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
            let Ok(event) = result else { return };
            let renamed = matches!(event.kind, EventKind::Modify(ModifyKind::Name(_)));
            if !(renamed || matches!(event.kind, EventKind::Create(_) | EventKind::Remove(_))) {
                return;
            }
            let mut changed = false;
            {
                let mut seen = seen.lock().unwrap();
                for path in &event.paths {
                    // A watched folder is named here when it is removed or renamed.
                    if seen.watched.remove(path) {
                        seen.gone.push(path.clone());
                        changed = true;
                    } else if may_change_tree(path) {
                        changed = true;
                    }
                }
            }
            if changed && last.map_or(true, |at| at.elapsed() >= TREE_EVENT_GAP) {
                last = Some(Instant::now());
                let _ = app.emit("tree-changed", payload.clone());
            }
        });
        let Ok(watcher) = watcher else { return };
        trees.insert(root.to_string(), TreeWatch { dirs, watcher });
    }
    let Some(entry) = trees.get_mut(root) else { return };
    let wanted: HashSet<PathBuf> = dirs.iter().cloned().collect();
    // The lock is not held while the watcher is called: its thread takes it for each event.
    let (stop, start): (Vec<PathBuf>, Vec<PathBuf>) = {
        let mut seen = entry.dirs.lock().unwrap();
        let mut stop: Vec<PathBuf> = seen.watched.difference(&wanted).cloned().collect();
        stop.append(&mut seen.gone);
        let start = wanted.difference(&seen.watched).cloned().collect();
        (stop, start)
    };
    for dir in &stop {
        let _ = entry.watcher.unwatch(dir);
    }
    let mut watched: HashSet<PathBuf> = wanted.difference(&start.iter().cloned().collect()).cloned().collect();
    for dir in start {
        if entry.watcher.watch(&dir, RecursiveMode::NonRecursive).is_ok() {
            watched.insert(dir);
        }
    }
    let mut seen = entry.dirs.lock().unwrap();
    // A folder removed while the watches were set is in `gone` by now and stays out.
    watched.retain(|dir| !seen.gone.contains(dir));
    seen.watched = watched;
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> serde_json::Value {
    state.store.lock().unwrap().settings()
}

#[tauri::command]
fn save_settings(state: State<'_, AppState>, settings: serde_json::Value) -> CommandResult<()> {
    state.store.lock().unwrap().save_settings(settings).map_err(message)
}

/// The Markdown text of a note. The page renders it (`public/render.js`).
#[tauri::command]
fn read_doc(state: State<'_, AppState>, root: String, path: String) -> CommandResult<Doc> {
    let resolved = state.store.lock().unwrap().resolve_inside(&root, &path, DOC_EXTS).map_err(message)?;
    let size = fs::metadata(&resolved.file).map(|m| m.len()).map_err(|_| "File not found.".to_string())?;
    if size > MAX_DOC_BYTES {
        return Err("This file is too large to display.".into());
    }
    let bytes = fs::read(&resolved.file).map_err(|_| "File not found.".to_string())?;
    Ok(Doc { path: resolved.rel, source: String::from_utf8_lossy(&bytes).into_owned() })
}

/// Search in all notes: the lines of the notes of one local source that hold `query`. Which
/// files are read is decided by `RootStore::search_files` (its own list, each file through
/// the path guard); `paths` and `skip` only narrow that list. The reading is done off the
/// main thread, with the list of sources unlocked.
#[tauri::command]
async fn search_notes(
    state: State<'_, AppState>,
    root: String,
    query: String,
    paths: Vec<String>,
    skip: Vec<String>,
    limit: usize,
) -> CommandResult<Found> {
    let needle = search_query(&query).map_err(message)?;
    let files = state.store.lock().unwrap().search_files(&root, &paths, &skip).map_err(message)?;
    tauri::async_runtime::spawn_blocking(move || search_in(&files, &needle, limit))
        .await
        .map_err(|_| "The search could not be done.".to_string())
}

/// Sends a `doc-changed` event each time the note is saved. The folder is watched, not the
/// file, because editors replace the file on save.
#[tauri::command]
fn watch_doc(app: AppHandle, state: State<'_, AppState>, root: String, path: String) -> CommandResult<()> {
    let resolved = state.store.lock().unwrap().resolve_inside(&root, &path, DOC_EXTS).map_err(message)?;
    let dir = resolved.file.parent().ok_or("File not found.")?.to_path_buf();
    let name = resolved.file.file_name().map(|n| n.to_os_string());
    let payload = DocChanged { root: root.clone(), path: resolved.rel.clone() };
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let Ok(event) = result else { return };
        // Reading the file is an event too; reacting to it would reload forever. Closing it
        // after a write is the one access event that matters: the save is complete.
        let closed_after_write = matches!(event.kind, EventKind::Access(AccessKind::Close(AccessMode::Write)));
        if matches!(event.kind, EventKind::Access(_)) && !closed_after_write {
            return;
        }
        if event.paths.iter().any(|p| p.file_name().map(|n| n.to_os_string()) == name) {
            let _ = app.emit("doc-changed", payload.clone());
        }
    })
    .map_err(|e| e.to_string())?;
    watcher.watch(&dir, RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
    *state.watcher.lock().unwrap() = Some(Watched { root, path: resolved.rel, _watcher: watcher });
    Ok(())
}

/// Stops watching a note when it is closed. Names the note, so that a late call cannot stop
/// the watch of the note opened after it.
#[tauri::command]
fn unwatch_doc(state: State<'_, AppState>, root: String, path: String) {
    let mut watched = state.watcher.lock().unwrap();
    if watched.as_ref().is_some_and(|w| w.root == root && w.path == path) {
        *watched = None;
    }
}

/// The system's folder dialog. Returns the chosen folder, or nothing when cancelled.
#[tauri::command]
async fn pick_folder(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .set_title("Add a folder to md-reader")
        .blocking_pick_folder()
        .and_then(|folder| folder.into_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
}

/// The system's file dialog, limited to Markdown. Returns the chosen file, or nothing.
#[tauri::command]
async fn pick_file(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .set_title("Add a Markdown file to md-reader")
        .add_filter("Markdown", &["md"])
        .blocking_pick_file()
        .and_then(|file| file.into_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
}

/// Opens a web or mail link from a note in the system's default program.
#[tauri::command]
fn open_external(app: AppHandle, url: String) -> CommandResult<()> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")) {
        return Err("Only web and mail links can be opened.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// `on` missing: toggle. Returns the new state.
#[tauri::command]
fn set_fullscreen(window: WebviewWindow, on: Option<bool>) -> CommandResult<bool> {
    let now = window.is_fullscreen().map_err(|e| e.to_string())?;
    let wanted = on.unwrap_or(!now);
    if wanted != now {
        window.set_fullscreen(wanted).map_err(|e| e.to_string())?;
    }
    Ok(wanted)
}

fn image_type(file: &std::path::Path) -> &'static str {
    match file.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}

/// `mdr://localhost/<folder id>/<path>`: the images a note links to. Same guard as the notes,
/// images only.
fn asset_response(state: &AppState, uri_path: &str) -> Response<Vec<u8>> {
    let refuse = |status: u16| Response::builder().status(status).body(Vec::new()).unwrap();
    let decoded = percent_decode_str(uri_path.trim_start_matches('/')).decode_utf8_lossy();
    let Some((root, rel)) = decoded.split_once('/') else { return refuse(400) };
    let resolved = match state.store.lock().unwrap().resolve_inside(root, rel, IMAGE_EXTS) {
        Ok(resolved) => resolved,
        Err(err) => {
            return refuse(match err.kind {
                Kind::BadRequest => 400,
                Kind::Forbidden => 403,
                Kind::NotFound => 404,
            })
        }
    };
    match fs::read(&resolved.file) {
        Ok(bytes) => Response::builder()
            .status(200)
            .header("Content-Type", image_type(&resolved.file))
            .header("X-Content-Type-Options", "nosniff")
            .header("Cache-Control", "no-cache")
            // An SVG shown as a page could run script; sandbox it. As <img> it never does.
            .header("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:")
            .body(bytes)
            .unwrap(),
        Err(_) => refuse(404),
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState {
            store: Mutex::new(RootStore::new(default_config_path())),
            watcher: Mutex::new(None),
            trees: Mutex::new(HashMap::new()),
        })
        .register_uri_scheme_protocol("mdr", |context, request| {
            let state = context.app_handle().state::<AppState>();
            asset_response(&state, request.uri().path())
        })
        .invoke_handler(tauri::generate_handler![
            list_roots,
            add_root,
            add_file,
            get_github_sources,
            save_github_sources,
            github_token,
            set_github_token,
            clear_github_token,
            remove_root,
            tree,
            get_settings,
            save_settings,
            read_doc,
            search_notes,
            watch_doc,
            unwatch_doc,
            pick_folder,
            pick_file,
            open_external,
            set_fullscreen
        ])
        .run(tauri::generate_context!())
        .expect("md-reader could not start");
}
