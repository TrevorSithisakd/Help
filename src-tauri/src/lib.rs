pub mod background;
mod backup;
pub mod db;
pub mod link;
mod link_app;
pub mod relay;
mod relay_app;
mod remind;
mod update;

use serde_json::{Map, Value};
use tauri::{Manager, State};

#[tauri::command]
async fn db_batch(db: State<'_, db::Db>, statements: Vec<db::Statement>) -> Result<(), String> {
    db::batch(&db, &statements).map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_select(db: State<'_, db::Db>, sql: String, args: Vec<Value>) -> Result<Vec<Map<String, Value>>, String> {
    db::select(&db, &sql, &args).map_err(|e| e.to_string())
}

/// Saves a whole copy of the planner beside it, in a folder called "copies". An earlier copy with the same name is replaced.
#[tauri::command]
async fn db_copy(app: tauri::AppHandle, db: State<'_, db::Db>, name: String) -> Result<(), String> {
    db::copy(&db, &app.path().app_data_dir().map_err(|e| e.to_string())?.join("copies"), &name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default();
    // Opening the app twice brings back the window that is already open, so two copies never write over each other.
    #[cfg(desktop)]
    let app = app.plugin(tauri_plugin_single_instance::init(|app, args, _| {
        // Pressing a notification starts the app with the page to show.
        if let Some(page) = remind::page_in(&args) {
            let _ = tauri::Emitter::emit(app, "opened", page);
        }
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));
    #[cfg(desktop)]
    let app = app.plugin(tauri_plugin_dialog::init());
    app.plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let folder = app.path().app_data_dir()?;
            std::fs::create_dir_all(&folder)?;
            app.manage(db::open(&folder.join("planner.db"))?);
            app.manage(update::Ready::default());
            app.manage(link_app::Link::default());
            app.manage(relay_app::Live::default());
            app.manage(remind::Opened(std::sync::Mutex::new(remind::page_in(&std::env::args().collect::<Vec<_>>()))));
            #[cfg(windows)]
            let _ = remind::register(&app.config().identifier);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_batch, db_select, db_copy, backup::backup_save, backup::backup_list, backup::backup_read, backup::backup_forget, backup::backup_folder, backup::file_save,
            update::update_find, update::update_install, remind::remind_set, remind::remind_opened,
            link_app::link_wait, link_app::link_offer, link_app::link_stop_offer, link_app::link_answer, link_app::link_pair, link_app::link_ask,
            relay_app::relay_ready, relay_app::relay_code, relay_app::relay_make, relay_app::relay_pull, relay_app::relay_push, relay_app::relay_erase, relay_app::relay_live
        ])
        .run(tauri::generate_context!())
        .expect("the app could not start");
}
