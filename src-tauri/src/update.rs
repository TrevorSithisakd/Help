//! Finds newer versions on the app's GitHub releases page and installs them.
//! Nothing about the planner is sent. The only requests are downloads of `latest.json` and the installer.

use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{fs, path::{Path, PathBuf}, sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager, State};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const RELEASES: &str = "https://github.com/TrevorSithisakd/Help/releases";
const MAX_BYTES: u64 = 100 * 1024 * 1024;

/// What each release says about itself. The workflow writes it as `latest.json`.
#[derive(Deserialize, Clone)]
struct Release {
    version: String,
    sha256: String,
    /// Set when the release also has a phone app that can replace the one people have.
    #[serde(default)]
    android: bool,
    #[serde(default)]
    android_sha256: String,
}

/// The new version that was found, and where its file is or will be.
#[derive(Default)]
pub struct Ready(Mutex<Option<(PathBuf, Release)>>);

/// "1.2.3" as numbers. Anything else is refused, because the version becomes part of an address and a file name.
fn numbers(v: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = v.split('.').map(|p| p.bytes().all(|b| b.is_ascii_digit()).then(|| p.parse().ok()).flatten()).collect::<Option<_>>()?;
    parts.try_into().ok()
}
fn newer(found: &str, current: &str) -> bool {
    matches!((numbers(found), numbers(current)), (Some(f), Some(c)) if f > c)
}
fn matches_sum(bytes: &[u8], sha256: &str) -> bool {
    let sum: String = Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect();
    sum.eq_ignore_ascii_case(sha256)
}

#[cfg(not(target_os = "android"))]
pub fn tls() -> TlsConfig {
    TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build()
}
#[cfg(target_os = "android")]
pub fn tls() -> TlsConfig {
    TlsConfig::builder().provider(TlsProvider::Rustls).root_certs(RootCerts::WebPki).build()
}

fn get(url: &str) -> Result<Vec<u8>, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().https_only(true).tls_config(tls()).user_agent("planner-update").timeout_global(Some(Duration::from_secs(600))).build().into();
    let mut answer = agent.get(url).call().map_err(|e| e.to_string())?;
    answer.body_mut().with_config().limit(MAX_BYTES).read_to_vec().map_err(|e| e.to_string())
}

fn find(folder: &Path, current: &str) -> Result<Option<(PathBuf, Release)>, String> {
    let release: Release = serde_json::from_slice(&get(&format!("{RELEASES}/latest/download/latest.json"))?).map_err(|e| e.to_string())?;
    if !newer(&release.version, current) {
        let _ = fs::remove_dir_all(folder);
        return Ok(None);
    }
    if cfg!(target_os = "android") {
        // The phone may be on mobile data, so it downloads only once the person presses Update.
        return Ok(release.android.then(|| (folder.join(phone_file(&release)), release)));
    }
    let file = folder.join(format!("Help_{}_x64-setup.exe", release.version));
    fetch(&file, &release.version, &release.sha256)?;
    Ok(Some((file, release)))
}
fn phone_file(release: &Release) -> String {
    format!("Help_{}_android.apk", release.version)
}

/// Downloads a release's file, unless it is already here whole. Anything that doesn't match its sum is never kept.
fn fetch(file: &Path, version: &str, sha256: &str) -> Result<(), String> {
    if fs::read(file).is_ok_and(|b| matches_sum(&b, sha256)) {
        return Ok(());
    }
    let (folder, name) = (file.parent().ok_or("no folder")?, file.file_name().and_then(|n| n.to_str()).ok_or("no name")?);
    let bytes = get(&format!("{RELEASES}/download/v{version}/{name}"))?;
    if !matches_sum(&bytes, sha256) {
        return Err("the download doesn't match the release".into());
    }
    let _ = fs::remove_dir_all(folder);
    fs::create_dir_all(folder).and_then(|_| fs::write(file, bytes)).map_err(|e| e.to_string())
}

/// Looks for a newer version and downloads it. Returns its number once it is ready to install.
#[tauri::command]
pub async fn update_find(app: AppHandle, ready: State<'_, Ready>) -> Result<Option<String>, String> {
    if cfg!(debug_assertions) || !cfg!(any(windows, target_os = "android")) {
        return Ok(None);
    }
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("updates");
    let current = app.package_info().version.to_string();
    let found = tauri::async_runtime::spawn_blocking(move || find(&folder, &current)).await.map_err(|e| e.to_string())??;
    let version = found.as_ref().map(|(_, r)| r.version.clone());
    *ready.0.lock().unwrap() = found;
    Ok(version)
}

/// On Windows, starts the waiting installer and closes the app. The installer replaces the app and opens it again.
/// On a phone, downloads the new app and returns where it is. MainActivity.kt then hands it to Android.
#[tauri::command]
pub async fn update_install(app: AppHandle, ready: State<'_, Ready>) -> Result<Option<String>, String> {
    let (file, release) = ready.0.lock().unwrap().clone().ok_or("no update is waiting")?;
    if cfg!(target_os = "android") {
        let path = file.to_string_lossy().into_owned();
        tauri::async_runtime::spawn_blocking(move || fetch(&file, &release.version, &release.android_sha256)).await.map_err(|e| e.to_string())??;
        return Ok(Some(path));
    }
    if !matches_sum(&fs::read(&file).map_err(|e| e.to_string())?, &release.sha256) {
        return Err("the downloaded installer has changed".into());
    }
    // Shows only a progress bar (/P), keeps the settings and shortcuts (/UPDATE), then opens the app (/R).
    std::process::Command::new(&file).args(["/P", "/UPDATE", "/R"]).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_newer_plain_versions_count() {
        assert!(newer("0.1.10", "0.1.9") && newer("1.0.0", "0.9.9"));
        assert!(!newer("0.1.3", "0.1.3") && !newer("0.1.2", "0.1.3"));
        for bad in ["", "1.2", "1.2.3.4", "9.9.9/../x", "9.9.+9", "v9.9.9"] {
            assert!(!newer(bad, "0.1.0"), "{bad}");
        }
    }
    #[test]
    fn releases_from_before_and_after_phone_updates_are_read() {
        let old: Release = serde_json::from_str(r#"{"version":"0.3.2","sha256":"ab","android":true}"#).unwrap();
        assert!(old.android && old.android_sha256.is_empty());
        let new: Release = serde_json::from_str(r#"{"version":"0.3.3","sha256":"ab","android":true,"android_sha256":"cd"}"#).unwrap();
        assert_eq!((phone_file(&new).as_str(), new.android_sha256.as_str()), ("Help_0.3.3_android.apk", "cd"));
    }
    #[test]
    fn a_changed_download_is_refused() {
        let sum = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(matches_sum(b"abc", sum));
        assert!(!matches_sum(b"abd", sum) && !matches_sum(b"abc", ""));
    }
}
