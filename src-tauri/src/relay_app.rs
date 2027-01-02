//! Connects the sync server to the screen. The screen holds the planner and the recovery code, so it decides what is sent and what is kept.
use crate::relay::{self, Pulled, Secret, SERVER};
use std::sync::{atomic::{AtomicU64, Ordering}, Arc};
use tauri::{async_runtime::spawn_blocking, AppHandle, Emitter, State};

/// Goes up each time the live connection is started or stopped, which ends the one before.
#[derive(Default)]
pub struct Live(Arc<AtomicU64>);

async fn with<T: Send + 'static>(code: String, go: impl FnOnce(Secret) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    if SERVER.is_empty() {
        return Err("there is no server".into());
    }
    spawn_blocking(move || go(Secret::read(&code).ok_or("code")?)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn relay_ready() -> bool {
    !SERVER.is_empty()
}
/// A new recovery code, or the given one without its spaces and slips.
#[tauri::command]
pub fn relay_code(code: Option<String>) -> Result<String, String> {
    Ok(code.map_or_else(|| Some(Secret::new()), |c| Secret::read(&c)).ok_or("code")?.code())
}
#[tauri::command]
pub async fn relay_make(code: String, invite: String) -> Result<(), String> {
    with(code, move |s| relay::make(SERVER, &s, &invite)).await
}
#[tauri::command]
pub async fn relay_pull(code: String, after: u64) -> Result<Pulled, String> {
    with(code, move |s| relay::pull(SERVER, &s, after)).await
}
#[tauri::command]
pub async fn relay_push(code: String, body: String, up_to: Option<u64>) -> Result<u64, String> {
    with(code, move |s| relay::push(SERVER, &s, &body, up_to)).await
}
#[tauri::command]
pub async fn relay_erase(code: String) -> Result<(), String> {
    with(code, |s| relay::erase(SERVER, &s)).await
}
#[tauri::command]
pub async fn relay_discord(code: String, what: String, hook: String) -> Result<(), String> {
    with(code, move |s| relay::discord(SERVER, &s, &what, &hook)).await
}
#[tauri::command]
pub async fn relay_remind(code: String, at: u64, id: String, list: String) -> Result<(), String> {
    with(code, move |s| relay::remind(SERVER, &s, at, &id, &list)).await
}
/// Starts hearing about changes as they happen, or stops when there is no code.
#[tauri::command]
pub fn relay_live(app: AppHandle, live: State<'_, Live>, code: Option<String>) {
    let now = live.0.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(secret) = code.and_then(|c| Secret::read(&c)).filter(|_| !SERVER.is_empty()) else { return };
    let count = live.0.clone();
    std::thread::spawn(move || relay::live(SERVER, &secret, || count.load(Ordering::SeqCst) != now, |n| { let _ = app.emit("relay-news", n); }));
}
