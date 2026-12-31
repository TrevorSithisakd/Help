mod db;
pub mod link;
mod link_app;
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default();
    // Opening the app twice brings back the window that is already open, so two copies never write over each other.
    #[cfg(desktop)]
    let app = app.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));
    app.plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let folder = app.path().app_data_dir()?;
            std::fs::create_dir_all(&folder)?;
            app.manage(db::open(&folder.join("planner.db"))?);
            app.manage(update::Ready::default());
            app.manage(link_app::Link::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_batch, db_select, update::update_find, update::update_install,
            link_app::link_wait, link_app::link_offer, link_app::link_stop_offer, link_app::link_answer, link_app::link_pair, link_app::link_ask
        ])
        .run(tauri::generate_context!())
        .expect("the app could not start");
}
