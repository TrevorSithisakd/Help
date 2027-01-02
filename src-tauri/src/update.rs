//! Finds newer versions on the app's GitHub releases page and installs them.
//! Nothing about the planner is sent. The only requests are downloads of `latest.json` and the installer.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs, path::{Path, PathBuf}, sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager, State};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const RELEASES: &str = "https://github.com/TrevorSithisakd/Help/releases";
const MAX_BYTES: u64 = 100 * 1024 * 1024;

/// What each release says about itself. The workflow writes it as `latest.json`.
#[derive(Deserialize, Clone)]
struct Release {
    version: String,
    sha256: String,
    /// The bare program for Windows. With it, the app replaces its own file and needs no installer.
    #[serde(default)]
    app_sha256: String,
    /// What is new, by version, so that someone who skipped a few sees all of it.
    #[serde(default)]
    notes: BTreeMap<String, Vec<String>>,
    /// Set when the release also has a phone app that can replace the one people have.
    #[serde(default)]
    android: bool,
    #[serde(default)]
    android_sha256: String,
}

/// What the screen hears about a new version.
#[derive(Serialize)]
pub struct Found {
    version: String,
    notes: Vec<String>,
    /// No installer is needed, so it can also wait until the window closes.
    swaps: bool,
}

/// The new version that was found, and where its file is or will be.
#[derive(Default)]
pub struct Ready(Mutex<Option<(PathBuf, Release)>>);
/// The version that already has the app's place on the disk, while this one still runs.
#[derive(Default)]
pub struct Swapped(Mutex<Option<String>>);

/// "1.2.3" as numbers. Anything else is refused, because the version becomes part of an address and a file name.
fn numbers(v: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = v.split('.').map(|p| p.bytes().all(|b| b.is_ascii_digit()).then(|| p.parse().ok()).flatten()).collect::<Option<_>>()?;
    parts.try_into().ok()
}
fn newer(found: &str, current: &str) -> bool {
    matches!((numbers(found), numbers(current)), (Some(f), Some(c)) if f > c)
}
/// Everything since the version that is running, the newest first.
fn news(release: &Release, current: &str) -> Vec<String> {
    let mut all: Vec<_> = release.notes.iter().filter(|(v, _)| newer(v, current) && !newer(v, &release.version)).collect();
    all.sort_by_key(|(v, _)| std::cmp::Reverse(numbers(v)));
    all.into_iter().flat_map(|(_, lines)| lines.clone()).collect()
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
    let (name, sum) = if release.app_sha256.is_empty() { (setup_file(&release), &release.sha256) } else { (app_file(&release), &release.app_sha256) };
    let file = folder.join(name);
    fetch(&file, &release.version, sum)?;
    Ok(Some((file, release)))
}
fn setup_file(release: &Release) -> String {
    format!("Help_{}_x64-setup.exe", release.version)
}
fn app_file(release: &Release) -> String {
    format!("Help_{}_x64.exe", release.version)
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

/// Looks for a newer version and downloads it. Returns what is new once it is ready to install.
#[tauri::command]
pub async fn update_find(app: AppHandle, ready: State<'_, Ready>, swapped: State<'_, Swapped>) -> Result<Option<Found>, String> {
    if cfg!(debug_assertions) || !cfg!(any(windows, target_os = "android")) {
        return Ok(None);
    }
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("updates");
    let current = app.package_info().version.to_string();
    let found = tauri::async_runtime::spawn_blocking(move || find(&folder, &current)).await.map_err(|e| e.to_string())??;
    let waiting = swapped.0.lock().unwrap().clone();
    let found = found.filter(|(_, r)| waiting.is_none_or(|v| newer(&r.version, &v)));
    let current = app.package_info().version.to_string();
    let says = found.as_ref().map(|(_, r)| Found { version: r.version.clone(), notes: news(r, &current), swaps: cfg!(windows) && !r.app_sha256.is_empty() });
    *ready.0.lock().unwrap() = found;
    Ok(says)
}

/// On Windows, puts the new version in the app's place. It takes over at once, at the page that was open, or with `later` when the
/// window closes (`update_switch`). When the file can't be replaced, or the release asks for it, the installer does it instead.
/// On a phone, downloads the new app and returns where it is. MainActivity.kt then hands it to Android.
#[tauri::command]
pub async fn update_install(app: AppHandle, ready: State<'_, Ready>, swapped: State<'_, Swapped>, later: bool, page: String) -> Result<Option<String>, String> {
    let (mut file, release) = ready.0.lock().unwrap().clone().ok_or("no update is waiting")?;
    if cfg!(target_os = "android") {
        let path = file.to_string_lossy().into_owned();
        tauri::async_runtime::spawn_blocking(move || fetch(&file, &release.version, &release.android_sha256)).await.map_err(|e| e.to_string())??;
        return Ok(Some(path));
    }
    let checked = |file: &Path, sum: &str| fs::read(file).map_err(|e| e.to_string()).and_then(|b| if matches_sum(&b, sum) { Ok(b) } else { Err("the download has changed".to_string()) });
    if !release.app_sha256.is_empty() {
        let bytes = checked(&file, &release.app_sha256)?;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        match swap(&exe, &bytes) {
            Ok(()) => {
                #[cfg(windows)]
                tell_windows(&release.version);
                *swapped.0.lock().unwrap() = Some(release.version);
                *ready.0.lock().unwrap() = None;
                if !later {
                    switch(&app, &[&page])?;
                }
                return Ok(None);
            }
            Err(e) if later => return Err(e.to_string()),
            Err(_) => {
                file = file.with_file_name(setup_file(&release));
                let (to, r) = (file.clone(), release.clone());
                tauri::async_runtime::spawn_blocking(move || fetch(&to, &r.version, &r.sha256)).await.map_err(|e| e.to_string())??;
            }
        }
    }
    checked(&file, &release.sha256)?;
    // Shows nothing (/S), keeps the settings and shortcuts (/UPDATE), then opens the app (/R).
    std::process::Command::new(&file).args(["/S", "/UPDATE", "/R"]).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(None)
}

/// Once the window is closed: the new version takes over, and stays out of sight too.
#[tauri::command]
pub async fn update_switch(app: AppHandle, swapped: State<'_, Swapped>) -> Result<(), String> {
    if swapped.0.lock().unwrap().is_none() {
        return Ok(());
    }
    switch(&app, &[crate::anywhere::TUCKED])
}

/// Puts a new program in the place of one that may be running. Windows doesn't let a running program be overwritten, but it can be renamed.
fn swap(exe: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let new = exe.with_extension("new");
    let mut file = fs::File::create(&new)?;
    std::io::Write::write_all(&mut file, bytes)?;
    file.sync_all()?;
    drop(file);
    // An old one that still runs can't be replaced either, so each gets a name of its own.
    let old = (1..).map(|n| exe.with_extension(format!("{n}.old"))).find(|p| !p.exists()).unwrap();
    fs::rename(exe, &old)?;
    fs::rename(&new, exe).inspect_err(|_| {
        let _ = fs::rename(&old, exe);
    })
}
/// Removes what earlier updates left beside the app.
fn sweep(exe: &Path) {
    let (Some(folder), Some(name)) = (exe.parent(), exe.file_stem().and_then(|n| n.to_str())) else { return };
    for f in fs::read_dir(folder).into_iter().flatten().flatten() {
        let n = f.file_name().to_string_lossy().into_owned();
        if n == format!("{name}.new") || (n.starts_with(&format!("{name}.")) && n.ends_with(".old")) {
            let _ = fs::remove_file(f.path());
        }
    }
}

const AFTER: &str = "--after";
/// Starts the app's file again and closes this one. The new one waits until this one is gone, so that two never have the planner open.
fn switch(app: &AppHandle, args: &[&str]) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    std::process::Command::new(exe).args([AFTER, &std::process::id().to_string()]).args(args).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}
/// The first thing the app does when it starts.
pub fn take_over() {
    if !cfg!(windows) || cfg!(debug_assertions) {
        return;
    }
    let args: Vec<String> = std::env::args().collect();
    #[cfg(windows)]
    if let Some(before) = args.iter().position(|a| a == AFTER).and_then(|k| args.get(k + 1)).and_then(|a| a.parse().ok()) {
        wait_for(before);
    }
    let _ = args;
    if let Ok(exe) = std::env::current_exe() {
        sweep(&exe);
    }
}
#[cfg(windows)]
fn wait_for(process: u32) {
    use windows::Win32::{Foundation::CloseHandle, System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE}};
    unsafe {
        // It can't be opened when it is gone already.
        if let Ok(h) = OpenProcess(PROCESS_SYNCHRONIZE, false, process) {
            WaitForSingleObject(h, 15_000);
            let _ = CloseHandle(h);
        }
    }
}
/// The version in Windows' list of installed apps, which the installer wrote.
#[cfg(windows)]
fn tell_windows(version: &str) {
    if let Ok(key) = windows_registry::CURRENT_USER.options().read().write().open(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Help") {
        let _ = key.set_string("DisplayVersion", version);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real program that runs while it is replaced, which is the part that Windows is strict about.
    #[test]
    fn a_running_program_is_replaced() {
        let folder = std::env::temp_dir().join(format!("help-swap-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        let exe = folder.join("help.exe");
        let (from, args): (&str, &[&str]) = if cfg!(windows) { (r"C:\Windows\System32\PING.EXE", &["-n", "60", "127.0.0.1"]) } else { ("/bin/sleep", &["60"]) };
        fs::copy(from, &exe).unwrap();
        let mut running = std::process::Command::new(&exe).args(args).stdout(std::process::Stdio::null()).spawn().unwrap();
        std::thread::sleep(Duration::from_millis(300));
        swap(&exe, b"second").unwrap();
        swap(&exe, b"third").unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"third");
        assert!(running.try_wait().unwrap().is_none(), "the running one goes on");
        let names = || fs::read_dir(&folder).unwrap().count();
        assert_eq!(names(), 3);
        running.kill().unwrap();
        running.wait().unwrap();
        sweep(&exe);
        assert_eq!((names(), fs::read(&exe).unwrap()), (1, b"third".to_vec()));
        fs::remove_dir_all(&folder).unwrap();
    }
    #[test]
    fn notes_cover_every_version_that_was_skipped() {
        let r: Release = serde_json::from_str(r#"{"version":"0.11.0","sha256":"ab","notes":{"0.9.0":["old"],"0.10.2":["mine"],"0.10.10":["b","c"],"0.11.0":["a"],"0.12.0":["not yet"]}}"#).unwrap();
        assert_eq!(news(&r, "0.10.2"), ["a", "b", "c"]);
    }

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
