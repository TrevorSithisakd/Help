mod anywhere;
pub mod background;
mod backup;
pub mod db;
pub mod link;
mod link_app;
pub mod relay;
mod relay_app;
mod remind;
mod update;
mod vault;

use serde_json::{Map, Value};
use tauri::{Manager, State};

#[tauri::command]
async fn db_batch(db: State<'_, db::Db>, statements: Vec<db::Statement>) -> Result<(), String> {
    db::batch(&db, &statements)
}

#[tauri::command]
async fn db_select(db: State<'_, db::Db>, sql: String, args: Vec<Value>) -> Result<Vec<Map<String, Value>>, String> {
    db::select(&db, &sql, &args)
}

/// Saves a whole copy of the planner beside it, in a folder called "copies". An earlier copy with the same name is replaced.
#[tauri::command]
async fn db_copy(app: tauri::AppHandle, db: State<'_, db::Db>, name: String) -> Result<(), String> {
    db::copy(&db, &app.path().app_data_dir().map_err(|e| e.to_string())?.join("copies"), &name)
}

/// When this device can't unlock the planner and the person wants to go on with an empty one. The old one is kept in a folder of its own.
#[tauri::command]
async fn db_set_aside(app: tauri::AppHandle, db: State<'_, db::Db>) -> Result<(), String> {
    db::set_aside(&db, &app.path().app_data_dir().map_err(|e| e.to_string())?).map(|_| ())
}
#[tauri::command]
async fn db_restart(app: tauri::AppHandle, db: State<'_, db::Db>) -> Result<(), String> {
    db::restart(&db, &app.path().app_data_dir().map_err(|e| e.to_string())?)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    update::take_over();
    let app = tauri::Builder::default();
    // Opening the app twice brings back the window that is already open, so two copies never write over each other.
    #[cfg(desktop)]
    let app = app.plugin(tauri_plugin_single_instance::init(|app, args, _| {
        // Pressing a notification starts the app with the page to show.
        let page = remind::page_in(&args);
        // The link that opens the small box, which leaves the window as it is too.
        if page.as_deref() == Some("#/add") && anywhere::open_box(app) {
            return;
        }
        // Windows starts Help when the person signs in, which is no reason to open a window that they closed.
        if args.iter().any(|a| a == anywhere::TUCKED) {
            return;
        }
        let quiet = page.as_deref().is_some_and(remind::is_answer);
        {
            let opened = app.state::<remind::Opened>();
            let mut o = opened.0.lock().unwrap();
            o.0.extend(page);
            o.1 &= quiet;
        }
        let _ = tauri::Emitter::emit(app, "opened", ());
        // Done and Snooze leave the window as it is.
        if !quiet {
            remind::show(app);
        }
    }));
    #[cfg(desktop)]
    let app = app.plugin(tauri_plugin_dialog::init());
    #[cfg(windows)]
    let app = app.plugin(tauri_plugin_global_shortcut::Builder::new().build());
    app.plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let folder = app.path().app_data_dir()?;
            app.manage(db::start(&folder));
            backup::lock_old(&folder);
            app.manage(update::Ready::default());
            app.manage(update::Swapped::default());
            app.manage(link_app::Link::default());
            app.manage(relay_app::Live::default());
            let page = remind::page_in(&std::env::args().collect::<Vec<_>>());
            let quiet = page.as_deref().is_some_and(remind::is_answer);
            app.manage(remind::Opened(std::sync::Mutex::new((page.into_iter().collect(), quiet))));
            if !quiet && !std::env::args().any(|a| a == anywhere::TUCKED) {
                remind::show(app.handle());
            }
            #[cfg(windows)]
            let _ = remind::register(&app.config().identifier);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_batch, db_select, db_copy, db_set_aside, db_restart, backup::backup_save, backup::backup_list, backup::backup_read, backup::backup_forget, backup::backup_folder, backup::file_save,
            update::update_find, update::update_install, update::update_switch, remind::remind_set, remind::remind_opened, remind::remind_quiet, remind::remind_close, remind::remind_show,
            anywhere::anywhere_set, anywhere::anywhere_tuck, anywhere::anywhere_quit, anywhere::anywhere_fit, anywhere::anywhere_hide,
            link_app::link_wait, link_app::link_offer, link_app::link_stop_offer, link_app::link_answer, link_app::link_pair, link_app::link_ask,
            relay_app::relay_ready, relay_app::relay_code, relay_app::relay_make, relay_app::relay_pull, relay_app::relay_push, relay_app::relay_erase, relay_app::relay_discord, relay_app::relay_remind, relay_app::relay_live
        ])
        .run(tauri::generate_context!())
        .expect("the app could not start");
}
