//! The newest release: where a copy looks for it, and what it refuses (update.rs says what is done with one). Apart
//! from the rest of the app, so that its tests run it against a server of their own (tests/release.rs).

use std::time::Duration;

use tauri::{AppHandle, Runtime, Url};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// Where every installer lies: ShellNote's own releases.
pub const RELEASES: &str = "https://github.com/Akshat-Kumar-dot/Shell-Note/releases/download/";
/// How long `latest.json` may take, at most.
const LIST_WAIT: Duration = Duration::from_secs(20);
/// How long the server may stay silent, as the installer is fetched, before it is given up; the whole may take longer.
const SILENCE: Duration = Duration::from_secs(30);

/// Said when an installer or its address is not ShellNote's.
pub const NOT_OURS: &str = "What was fetched does not carry ShellNote's signature for this version, so it was thrown away. Nothing was installed.";
/// Said when no list of versions came.
pub const NO_ANSWER: &str = "GitHub gave no answer about newer versions. Check your connection, then try again.";
/// Said when the network, or the server, did not give the installer.
pub const NOT_FETCHED: &str = "The new version could not be fetched. Check your connection, then try again.";

/// Where a copy looks for a new version.
pub struct Source {
    /// The address of `latest.json`.
    pub list: Url,
    /// The public half of the key its installers are signed with.
    pub key: String,
    /// What the address of every installer starts with.
    pub files: String,
}

impl Source {
    /// The releases, by the settings the app is built with (tauri.conf.json); none in development, nor in a copy built
    /// without a key, which could check no signature. The checks' copy looks only where a check tells it to.
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Option<Source> {
        if cfg!(feature = "checks") {
            let switch = |name| crate::check_switch(name)?.into_string().ok();
            let list = Url::parse(&switch("SHELLNOTE_UPDATE_FROM")?).ok()?;
            return Some(Source { files: list.join("/").ok()?.into(), key: switch("SHELLNOTE_UPDATE_KEY")?, list });
        }
        if tauri::is_dev() {
            return None;
        }
        let settings = app.config().plugins.0.get("updater")?;
        let key = settings.get("pubkey")?.as_str().filter(|key| !key.is_empty())?;
        let list = Url::parse(settings.get("endpoints")?.get(0)?.as_str()?).ok()?;
        Some(Source { list, key: key.into(), files: RELEASES.into() })
    }
}

/// The newest release, when it is newer than this copy.
pub async fn newest<R: Runtime>(app: &AppHandle<R>, source: &Source) -> Result<Option<Update>, String> {
    let secure = source.files.starts_with("https://");
    let found = app
        .updater_builder()
        .pubkey(source.key.clone())
        .endpoints(vec![source.list.clone()])
        .map_err(words)?
        .timeout(LIST_WAIT)
        // HTTPS all the way, wherever the server sends it on to; and a server that falls silent is given up.
        .configure_client(move |client| client.https_only(secure).connect_timeout(SILENCE).read_timeout(SILENCE))
        .build()
        .map_err(words)?
        .check()
        .await
        .map_err(|error| match words(error) {
            why if why == NOT_FETCHED => NO_ANSWER.into(),
            why => why,
        })?;
    match found {
        Some(update) if !update.download_url.as_str().starts_with(&source.files) => Err(NOT_OURS.into()),
        found => Ok(found),
    }
}

/// The new version's installer, its signature checked. `told` hears how much of it is here, in percent.
pub async fn fetched(update: &Update, told: impl Fn(u8)) -> Result<Vec<u8>, String> {
    let (mut here, mut last) = (0u64, None);
    let on_chunk = |length: usize, whole: Option<u64>| {
        here += length as u64;
        let percent = whole.filter(|whole| *whole > 0).map(|whole| (here.min(whole) * 100 / whole) as u8);
        if percent != last {
            last = percent;
            percent.into_iter().for_each(&told);
        }
    };
    update.download(on_chunk, || ()).await.map_err(words)
}

/// What went wrong, in words for the person.
pub fn words(error: Error) -> String {
    match error {
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::MissingSignedVersion | Error::SignedVersionMismatch { .. } => NOT_OURS.into(),
        Error::Reqwest(_) | Error::Network(_) | Error::ReleaseNotFound => NOT_FETCHED.into(),
        other => format!("The new version could not be installed: {other}"),
    }
}
