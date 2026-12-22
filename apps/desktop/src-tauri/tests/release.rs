//! What a copy does with a release, against a server on this computer: the updater as the app sets it (tauri.conf.json),
//! with nothing installed. Apart from the unit tests, since an app made here needs Windows' newer common controls, which
//! a program names in its manifest: the app has its own, and build.rs gives these tests theirs.
#![cfg(windows)]

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;

use shellnote_lib::release::{fetched, newest, Source, NOT_FETCHED, NOT_OURS, RELEASES};
use tauri::Url;

// A stand-in for an installer, signed by the Tauri command line with keys made for these tests and thrown away:
// `tauri signer sign --app-version 9.0.0`, and the like.
const SETUP: &[u8] = include_bytes!("../fixtures/update/setup.txt");
const KEY: &str = include_str!("../fixtures/update/key.pub");
const SIGNED_9: &str = include_str!("../fixtures/update/signed-9.0.0.sig");
const SIGNED_8: &str = include_str!("../fixtures/update/signed-8.0.0.sig");
const NO_VERSION: &str = include_str!("../fixtures/update/signed-no-version.sig");
const OTHER_KEY: &str = include_str!("../fixtures/update/signed-other-key.sig");

/// A server on this computer that gives `latest.json` and an installer, as a release does.
fn release(version: &str, signature: &str, installer: &'static [u8], at: Option<&str>) -> Source {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let home = format!("http://{}/", server.local_addr().unwrap());
    let url = at.map_or(format!("{home}ShellNote-Setup.exe"), str::to_string);
    let list = serde_json::json!({ "version": version, "platforms": { "windows-x86_64": { "url": url, "signature": signature }, "windows-aarch64": { "url": url, "signature": signature } } }).to_string();
    std::thread::spawn(move || {
        for stream in server.incoming() {
            let mut stream = stream.unwrap();
            let mut lines = BufReader::new(stream.try_clone().unwrap()).lines().map_while(Result::ok);
            let asked = lines.next().unwrap_or_default();
            let _ = lines.take_while(|line| !line.is_empty()).count();
            let body = if asked.contains("/latest.json") { list.as_bytes() } else { installer };
            let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
            let _ = stream.write_all(body);
        }
    });
    Source { list: Url::parse(&format!("{home}latest.json")).unwrap(), key: KEY.into(), files: home }
}

/// The app with no window, at version 1.0.0, with the updater as the app sets it.
fn app() -> tauri::App<tauri::test::MockRuntime> {
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.config_mut().version = Some("1.0.0".into());
    context.package_info_mut().version = "1.0.0".parse().unwrap();
    let settings: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    context.config_mut().plugins.0.insert("updater".into(), settings["plugins"]["updater"].clone());
    tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap()
}

/// What comes of an update from this release: the installer, or why there is none.
fn outcome(source: &Source) -> Result<Option<Vec<u8>>, String> {
    let app = app();
    tauri::async_runtime::block_on(async {
        match newest(app.handle(), source).await? {
            Some(update) => fetched(&update, |_| ()).await.map(Some),
            None => Ok(None),
        }
    })
}

#[test]
fn a_newer_version_signed_with_the_key_is_fetched() {
    assert_eq!(outcome(&release("9.0.0", SIGNED_9, SETUP, None)), Ok(Some(SETUP.to_vec())));
}

#[test]
fn an_installer_that_was_changed_is_thrown_away() {
    assert_eq!(outcome(&release("9.0.0", SIGNED_9, b"Something else in its place.", None)), Err(NOT_OURS.into()));
}

#[test]
fn a_signature_made_with_another_key_is_refused() {
    assert_eq!(outcome(&release("9.0.0", OTHER_KEY, SETUP, None)), Err(NOT_OURS.into()));
    assert_eq!(outcome(&release("9.0.0", "", SETUP, None)), Err(NOT_OURS.into()));
}

#[test]
fn an_older_installer_cannot_pass_for_a_newer_one() {
    // Its own signature, good, with a higher number written in latest.json; or a signature that names no version.
    assert_eq!(outcome(&release("9.0.0", SIGNED_8, SETUP, None)), Err(NOT_OURS.into()));
    assert_eq!(outcome(&release("9.0.0", NO_VERSION, SETUP, None)), Err(NOT_OURS.into()));
}

#[test]
fn an_installer_from_elsewhere_is_never_fetched() {
    assert_eq!(outcome(&release("9.0.0", SIGNED_9, SETUP, Some("http://127.0.0.1:9/ShellNote-Setup.exe"))), Err(NOT_OURS.into()));
}

#[test]
fn the_same_version_or_an_older_one_is_no_news() {
    assert_eq!(outcome(&release("1.0.0", SIGNED_9, SETUP, None)), Ok(None));
    assert_eq!(outcome(&release("0.9.0", SIGNED_9, SETUP, None)), Ok(None));
}

#[test]
fn a_server_that_does_not_answer_is_said_plainly() {
    // A port just let go: nothing listens there.
    let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    let home = format!("http://{free}/");
    assert_eq!(outcome(&Source { list: Url::parse(&format!("{home}latest.json")).unwrap(), key: KEY.into(), files: home }), Err(NOT_FETCHED.into()));
}

#[test]
fn the_app_looks_at_its_own_releases_over_https() {
    let settings: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let updater = &settings["plugins"]["updater"];
    assert_eq!(updater["endpoints"], serde_json::json!([RELEASES.replace("/download/", "/latest/download/latest.json")]));
    assert_eq!(updater["requireSignedVersion"], true);
    assert!(updater.as_object().unwrap().keys().all(|name| !name.starts_with("dangerous") && name != "allowDowngrades"), "{updater}");
}
