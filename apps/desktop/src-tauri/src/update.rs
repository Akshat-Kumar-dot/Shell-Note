//! A new version of the app. As the app starts, and at most once a day (its page keeps the day:
//! apps/web/src/update.ts), it reads one small file on the newest release, `latest.json`: that version's number, its
//! installer's address and its signature. A newer one is told to the person, and fetched only when they ask for it.
//!
//! What stops a false one: the file is read, and the installer fetched, over HTTPS and from ShellNote's own releases
//! alone; the installer runs only if its signature was made with the key whose public half is inside the app
//! (tauri.conf.json); and the signature names the version it was made for, so an older installer, its signature good,
//! cannot be passed off as a newer one (`requireSignedVersion`).
//!
//! The notes come first: every window's page keeps its note before the installer starts, since starting it ends the
//! app. A note that could not be kept stops the update. The page may ask and install by these commands only; no
//! command of the app's own line, and so no agent, reaches them.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_updater::Update;

use crate::release::{fetched, newest, words, Source};

/// How long the pages have to keep their notes, at most. Without every page's word, nothing is installed.
const KEEP_WAIT: Duration = Duration::from_secs(10);

/// Said by a copy built without the key's public half, and in development: it could trust no answer.
const NOWHERE: &str = "This copy has nowhere to look for a new version.";
const NOT_KEPT: &str = "A note could not be kept, so nothing was installed. Save it to a file, then try again.";

/// A new version, as the page tells it.
#[derive(serde::Serialize)]
pub struct Found {
    version: String,
    /// Whether this copy can install it: one the installer put here. The portable copy only says there is one.
    installs: bool,
}

/// Whether the program in this folder was put there by the installer, which leaves its own `uninstall.exe` beside it.
fn installed_in(folder: &Path) -> bool {
    folder.join("uninstall.exe").is_file()
}

fn installed() -> bool {
    std::env::current_exe().ok().and_then(|exe| exe.parent().map(installed_in)).unwrap_or(false)
}

/// Whether there is a version newer than this one. Nothing is fetched but the small file that says so. It fails when
/// there is no telling, so that "the newest" is only said of a copy that is.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Found>, String> {
    let source = Source::of(&app).ok_or(NOWHERE)?;
    Ok(newest(&app, &source).await?.map(|update| Found { version: update.version, installs: installed() }))
}

/// Fetch the newest version and install it, once every note is kept. It comes back only if it could not: the app ends
/// as its installer starts, and the installer opens the new one.
#[tauri::command]
pub async fn update_install(app: AppHandle, progress: Channel<u8>) -> Result<(), String> {
    /// One at a time, whichever window asks.
    static BUSY: AtomicBool = AtomicBool::new(false);
    if !installed() {
        return Err("This copy was not put here by the installer, so it cannot replace itself.".into());
    }
    let source = Source::of(&app).ok_or(NOWHERE)?;
    if BUSY.swap(true, Ordering::SeqCst) {
        return Err("The new version is on its way already.".into());
    }
    let done = async {
        let update = newest(&app, &source).await?.ok_or("This is the newest version already.")?;
        let installer = fetched(&update, |percent| drop(progress.send(percent))).await?;
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || put_in_place(&app, &update, &installer)).await.map_err(|error| error.to_string())?
    }
    .await;
    BUSY.store(false, Ordering::SeqCst);
    done
}

/// What each window's page has said of its note since it was last asked: whether it is kept.
static KEPT: Mutex<Vec<(String, bool)>> = Mutex::new(Vec::new());

/// A page's word on its note, asked for before an update (desktop.ts).
#[tauri::command]
pub fn update_kept(window: WebviewWindow, kept: bool) {
    if let Ok(mut said) = KEPT.lock() {
        said.push((window.label().into(), kept));
    }
}

/// Whether every page has kept its note: none while one of them has not said.
fn all_kept(asked: &[String], said: &[(String, bool)]) -> Option<bool> {
    asked.iter().map(|label| said.iter().find(|(by, _)| by == label).map(|(_, kept)| *kept)).try_fold(true, |all, kept| Some(all && kept?))
}

/// The windows go from the screen, so that nothing more is written in them, and their pages keep their notes; then the
/// installer starts, which ends the app. Whatever goes wrong before that, the windows come back.
fn put_in_place(app: &AppHandle, update: &Update, installer: &[u8]) -> Result<(), String> {
    // A window closing just now is keeping its own note already: it is waited for, not asked.
    let mut windows: Vec<WebviewWindow> = app.webview_windows().into_values().filter(|window| !crate::closing(window.label())).collect();
    // The first window last: its place is the one the app opens in again.
    windows.sort_by_key(|window| window.label() == crate::MAIN);
    let asked: Vec<String> = windows.iter().map(|window| window.label().into()).collect();
    if let Ok(mut said) = KEPT.lock() {
        said.clear();
    }
    for window in &windows {
        crate::leave_the_screen(&window.as_ref().window());
        let _ = window.eval("window.dispatchEvent(new Event('shellnote:keep'))");
    }
    let since = Instant::now();
    let kept = loop {
        let said = KEPT.lock().map(|said| all_kept(&asked, &said)).unwrap_or(Some(false));
        let closing = app.webview_windows().keys().any(|label| crate::closing(label));
        match said {
            Some(kept) if !closing => break kept,
            _ if since.elapsed() > KEEP_WAIT => break false,
            _ => std::thread::sleep(Duration::from_millis(20)),
        }
    };
    let done = if kept { update.install(installer).map_err(words) } else { Err(NOT_KEPT.into()) };
    for window in &windows {
        let _ = window.show();
    }
    done
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_copy_the_installer_put_there_replaces_itself() {
        let folder = std::env::temp_dir().join(format!("shellnote-update-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        assert!(!installed_in(&folder));
        std::fs::write(folder.join("uninstall.exe"), "").unwrap();
        assert!(installed_in(&folder));
        std::fs::remove_file(folder.join("uninstall.exe")).unwrap();
        std::fs::remove_dir(&folder).unwrap();
    }

    #[test]
    fn nothing_is_installed_until_every_page_has_kept_its_note() {
        let asked = ["window-2".to_string(), "main".to_string()];
        let says = |label: &str, kept| (label.to_string(), kept);
        assert_eq!(all_kept(&asked, &[]), None);
        assert_eq!(all_kept(&asked, &[says("main", true)]), None);
        assert_eq!(all_kept(&asked, &[says("main", true), says("window-2", true)]), Some(true));
        assert_eq!(all_kept(&asked, &[says("window-2", false), says("main", true)]), Some(false));
        assert_eq!(all_kept(&[], &[]), Some(true));
    }
}
