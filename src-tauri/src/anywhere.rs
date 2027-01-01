//! Adding a task from any program on Windows. A shortcut opens a small box over whatever is on the screen. For that the app has to keep
//! running, so closing its window only hides it, and an icon near the clock opens it again or quits. On Android, scripts/AddTile.kt does this.
#[cfg(windows)]
pub use real::*;
#[cfg(not(windows))]
pub use none::*;

/// Starts the app without its window, when Windows starts it.
pub const TUCKED: &str = "--tucked";

/// Other systems have neither the shortcut nor the icon.
#[cfg(not(windows))]
mod none {
    use tauri::AppHandle;
    #[tauri::command]
    pub async fn anywhere_set(_app: AppHandle, _on: bool, _keys: String, _startup: bool) -> Result<bool, String> {
        Err("only on Windows".into())
    }
    #[tauri::command]
    pub async fn anywhere_tuck(_app: AppHandle, _tell: bool) -> Result<(), String> {
        Err("only on Windows".into())
    }
    #[tauri::command]
    pub async fn anywhere_quit(app: AppHandle) {
        app.exit(0);
    }
    #[tauri::command]
    pub async fn anywhere_fit(_app: AppHandle, _height: f64) {}
    #[tauri::command]
    pub async fn anywhere_hide(_app: AppHandle) {}
    pub fn open_box(_app: &AppHandle) -> bool {
        false
    }
}

#[cfg(windows)]
mod real {
    use super::TUCKED;
    use crate::remind;
    use std::{sync::atomic::{AtomicUsize, Ordering}, time::Duration};
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    use tauri::{
        menu::{Menu, MenuItem},
        tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
        AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    };
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

    const BOX: &str = "add";
    const TRAY: &str = "help";
    const WIDTH: f64 = 560.0;
    const WINDOWS_STARTS: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

    /// Turns all of it on or off. True when the shortcut works, false when another program already uses those keys.
    #[tauri::command]
    pub async fn anywhere_set(app: AppHandle, on: bool, keys: String, startup: bool) -> Result<bool, String> {
        let said = |e: tauri::Error| e.to_string();
        let runs = windows_registry::CURRENT_USER.create(WINDOWS_STARTS).map_err(|e| e.to_string())?;
        if on && startup {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            runs.set_string("Help", format!("\"{}\" {TUCKED}", exe.display())).map_err(|e| e.to_string())?;
        } else {
            let _ = runs.remove_value("Help");
        }
        let _ = app.global_shortcut().unregister_all();
        if !on {
            app.remove_tray_by_id(TRAY);
            if let Some(w) = app.get_webview_window(BOX) {
                let _ = w.destroy();
            }
            // With no icon left, a hidden window could not be found again.
            if app.get_webview_window("main").is_some_and(|w| !w.is_visible().unwrap_or(true)) {
                remind::show(&app);
            }
            return Ok(true);
        }
        if app.tray_by_id(TRAY).is_none() {
            let item = |id: &str, text: &str| MenuItem::with_id(&app, id, text, true, None::<&str>);
            let menu = Menu::with_items(&app, &[&item("open", "Open Help").map_err(said)?, &item("add", "Add a Task").map_err(said)?, &item("quit", "Quit Help").map_err(said)?]).map_err(said)?;
            let mut tray = TrayIconBuilder::with_id(TRAY).tooltip("Help").menu(&menu).show_menu_on_left_click(false);
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.on_menu_event(|app, e| match e.id.as_ref() {
                "open" => remind::show(app),
                "add" => {
                    open_box(app);
                }
                "quit" => {
                    // The page saves what is still being typed, then quits. If it doesn't answer, the app closes anyway.
                    let _ = app.emit_to("main", "quit", ());
                    let app = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_secs(5));
                        app.exit(0);
                    });
                }
                _ => {}
            })
            .on_tray_icon_event(|tray, e| {
                if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                    remind::show(tray.app_handle());
                }
            })
            .build(&app)
            .map_err(said)?;
        }
        // Made early and kept hidden, so that it is there the moment the keys are pressed.
        if app.get_webview_window(BOX).is_none() {
            let w = WebviewWindowBuilder::new(&app, BOX, WebviewUrl::default())
                .title("Add a Task")
                .inner_size(WIDTH, 100.0)
                .decorations(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .build()
                .map_err(said)?;
            let b = w.clone();
            w.on_window_event(move |e| {
                if let WindowEvent::CloseRequested { api, .. } = e {
                    api.prevent_close();
                    let _ = b.hide();
                }
            });
        }
        let pressed = |app: &AppHandle, _: &_, e: tauri_plugin_global_shortcut::ShortcutEvent| {
            if e.state == ShortcutState::Pressed {
                open_box(app);
            }
        };
        Ok(keys.is_empty() || app.global_shortcut().on_shortcut(keys.as_str(), pressed).is_ok())
    }

    /// Shows the box on the screen the mouse is on, a little above the middle. False when it isn't turned on.
    pub fn open_box(app: &AppHandle) -> bool {
        let Some(w) = app.get_webview_window(BOX) else { return false };
        let at = app.cursor_position().ok().and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten()).or_else(|| w.primary_monitor().ok().flatten());
        if let Some(m) = at {
            let wide = (WIDTH * m.scale_factor()) as i32;
            let (x, y) = (m.position().x + (m.size().width as i32 - wide) / 2, m.position().y + m.size().height as i32 / 4);
            let _ = w.set_position(PhysicalPosition::new(x, y));
        }
        let _ = w.show();
        let _ = w.set_focus();
        let _ = app.emit_to(BOX, "add-open", ());
        std::thread::spawn(move || hide_when_left(&w));
        true
    }

    /// Hides the box once another window is in front, with its words kept. It looks at what is really in front, because a box that
    /// never got the focus is never told that it lost it, and would stay on top of everything.
    fn hide_when_left(w: &WebviewWindow) {
        static OPENED: AtomicUsize = AtomicUsize::new(0);
        let this = OPENED.fetch_add(1, Ordering::SeqCst) + 1;
        let mut behind = 0;
        while OPENED.load(Ordering::SeqCst) == this && w.is_visible().unwrap_or(false) {
            std::thread::sleep(Duration::from_millis(200));
            let front = unsafe { GetForegroundWindow() }.0 as isize;
            // Nothing is in front for a moment while Windows switches.
            behind = if front == 0 || w.hwnd().is_ok_and(|h| h.0 as isize == front) { 0 } else { behind + 1 };
            if behind == 2 {
                let _ = w.hide();
            }
        }
    }

    /// The box is as tall as what it holds, which grows with the text size.
    #[tauri::command]
    pub async fn anywhere_fit(app: AppHandle, height: f64) {
        if let Some(w) = app.get_webview_window(BOX) {
            let _ = w.set_size(LogicalSize::new(WIDTH, height.clamp(60.0, 400.0)));
        }
    }
    #[tauri::command]
    pub async fn anywhere_hide(app: AppHandle) {
        if let Some(w) = app.get_webview_window(BOX) {
            let _ = w.hide();
        }
    }
    /// Closing the window hides it. The first time, a notification says that the app is still there.
    #[tauri::command]
    pub async fn anywhere_tuck(app: AppHandle, tell: bool) -> Result<(), String> {
        let w = app.get_webview_window("main").ok_or("no window")?;
        app.tray_by_id(TRAY).ok_or("no icon to come back from")?;
        w.hide().map_err(|e| e.to_string())?;
        if tell {
            let _ = remind::say(&app.config().identifier, "Help is still running", "Find it near the clock. You can turn this off in Settings, under Add from Anywhere.");
        }
        Ok(())
    }
    #[tauri::command]
    pub async fn anywhere_quit(app: AppHandle) {
        app.exit(0);
    }
}
