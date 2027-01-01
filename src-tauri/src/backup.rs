//! Keeps the backups the screen makes, in a folder beside the planner, and on a PC also in a folder the person chose.
//! Those beside the planner are locked with the device's key. A second copy isn't, because it is for the day this device is gone.
use crate::vault;
use serde::Serialize;
use std::{fs, path::{Path, PathBuf}};
use tauri::{AppHandle, Manager};

type Res<T> = Result<T, String>;
fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}
/// Names are made by the app: small letters, digits and dashes. Anything else could point at another place.
fn named(folder: &Path, name: &str) -> Res<PathBuf> {
    let plain = !name.is_empty() && name.len() < 80 && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    plain.then(|| folder.join(format!("{name}.json"))).ok_or_else(|| "a backup can't have that name".into())
}
/// Written under another name first, so a crash or a full disk never leaves half a backup in place of a good one.
fn write(folder: &Path, name: &str, text: impl AsRef<[u8]>) -> Res<()> {
    let file = named(folder, name)?;
    fs::create_dir_all(folder).map_err(say)?;
    vault::write(&file, text.as_ref())
}
/// Locks a backup. On a device that can't keep a key, a readable backup is better than none.
fn keep(data: &Path, name: &str, text: &str) -> Res<()> {
    let folder = data.join("backups");
    match vault::key(data) {
        Ok(k) => write(&folder, name, vault::lock(&k, text)?),
        Err(_) => write(&folder, name, text),
    }
}
/// Backups from before they were locked.
pub fn lock_old(data: &Path) {
    let folder = data.join("backups");
    for name in list(&folder) {
        let old = named(&folder, &name).and_then(|f| fs::read(f).map_err(say)).ok().filter(|b| !vault::is_locked(b)).and_then(|b| String::from_utf8(b).ok());
        if let Some(Err(e)) = old.map(|text| keep(data, &name, &text)) {
            eprintln!("couldn't lock the backup {name}: {e}");
        }
    }
}
fn list(folder: &Path) -> Vec<String> {
    let all = fs::read_dir(folder).into_iter().flatten().flatten();
    let mut names: Vec<String> = all.filter_map(|f| f.file_name().to_str()?.strip_suffix(".json").map(String::from)).collect();
    names.sort();
    names
}
fn data(app: &AppHandle) -> Res<PathBuf> {
    app.path().app_data_dir().map_err(say)
}
fn home(app: &AppHandle) -> Res<PathBuf> {
    Ok(data(app)?.join("backups"))
}

#[derive(Serialize)]
pub struct Saved {
    /// False when the chosen folder couldn't be written to, such as a drive that isn't plugged in.
    also: bool,
}
#[tauri::command]
pub async fn backup_save(app: AppHandle, name: String, text: String, also: Option<String>) -> Res<Saved> {
    keep(&data(&app)?, &name, &text)?;
    Ok(Saved { also: also.is_none_or(|f| Path::new(&f).is_dir() && write(Path::new(&f), &name, &text).is_ok()) })
}
#[tauri::command]
pub async fn backup_list(app: AppHandle) -> Res<Vec<String>> {
    Ok(list(&home(&app)?))
}
#[tauri::command]
pub async fn backup_read(app: AppHandle, name: String) -> Res<String> {
    vault::open(vault::key(&data(&app)?), fs::read(named(&home(&app)?, &name)?).map_err(say)?)
}
/// Removes old backups, here and in the chosen folder.
#[tauri::command]
pub async fn backup_forget(app: AppHandle, names: Vec<String>, also: Option<String>) -> Res<()> {
    for folder in [Some(home(&app)?), also.map(PathBuf::from)].into_iter().flatten() {
        for n in &names {
            let _ = fs::remove_file(named(&folder, n)?);
        }
    }
    Ok(())
}
/// Asks where to keep a second copy of each backup. Nothing when the person cancels.
#[tauri::command]
pub async fn backup_folder(app: AppHandle) -> Res<Option<String>> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let picked = app.dialog().file().set_title("Choose a folder for backups").blocking_pick_folder();
        return Ok(picked.and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned()));
    }
    #[cfg(mobile)]
    {
        let _ = app;
        Ok(None)
    }
}
/// Asks where to save a file, then saves it. False when the person cancels.
#[tauri::command]
pub async fn file_save(app: AppHandle, name: String, text: String) -> Res<bool> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let kind = name.rsplit('.').next().unwrap_or("txt").to_string();
        let Some(to) = app.dialog().file().set_file_name(&name).add_filter(if kind == "md" { "Markdown" } else { "Backup" }, &[&kind]).blocking_save_file() else { return Ok(false) };
        return fs::write(to.into_path().map_err(say)?, text).map(|_| true).map_err(say);
    }
    #[cfg(mobile)]
    {
        let _ = (app, name, text);
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backups_on_the_device_are_locked() {
        let data = std::env::temp_dir().join(format!("help-locked-backups-{}", std::process::id()));
        let _ = fs::remove_dir_all(&data);
        let folder = data.join("backups");
        write(&folder, "planner-2027-01-05", "{\"old\":\"é\"}").unwrap();
        keep(&data, "planner-2027-01-06", "{\"new\":1}").unwrap();
        lock_old(&data);
        lock_old(&data);
        let read = |n: &str| fs::read(named(&folder, n).unwrap()).unwrap();
        for (n, text) in [("planner-2027-01-05", "{\"old\":\"é\"}"), ("planner-2027-01-06", "{\"new\":1}")] {
            assert!(vault::is_locked(&read(n)));
            assert_eq!(vault::open(vault::key(&data), read(n)).unwrap(), text);
        }
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn backups_are_kept_listed_and_read_back() {
        let folder = std::env::temp_dir().join(format!("help-backups-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        assert!(list(&folder).is_empty());
        write(&folder, "planner-2027-01-06", "é one").unwrap();
        write(&folder, "planner-2027-01-05", "two").unwrap();
        write(&folder, "planner-2027-01-06", "é three").unwrap();
        fs::write(folder.join("notes.txt"), "mine").unwrap();
        assert_eq!(list(&folder), ["planner-2027-01-05", "planner-2027-01-06"]);
        assert_eq!(fs::read_to_string(named(&folder, "planner-2027-01-06").unwrap()).unwrap(), "é three");
        for bad in ["", "../planner", "a/b", "a\\b", "C:x", "A", "a.b"] {
            assert!(named(&folder, bad).is_err(), "{bad}");
        }
        let _ = fs::remove_dir_all(&folder);
    }
}
