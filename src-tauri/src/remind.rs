//! Notifications on Windows. Windows itself keeps the list, so they arrive while the app is closed too.
//! On Android, scripts/Reminders.kt does this.
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, State};

#[derive(Deserialize)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Reminder {
    /// Both in milliseconds since 1970.
    at: i64,
    until: i64,
    title: String,
    body: String,
    go: String,
}

/// The page to open first, when a notification started the app.
#[derive(Default)]
pub struct Opened(pub Mutex<Option<String>>);

const SCHEME: &str = "help-planner:";
/// Turns "help-planner:day/2027-01-06" into "#/day/2027-01-06". Any website can open such a link, so only plain page names get through.
pub fn page_in(args: &[String]) -> Option<String> {
    let page = args.iter().find_map(|a| a.strip_prefix(SCHEME))?;
    let ok = !page.is_empty() && page.len() < 200 && page.chars().all(|c| c.is_ascii_alphanumeric() || "/-~".contains(c));
    ok.then(|| format!("#/{page}"))
}

#[tauri::command]
pub fn remind_opened(opened: State<'_, Opened>) -> Option<String> {
    opened.0.lock().unwrap().take()
}

#[tauri::command]
pub async fn remind_set(app: AppHandle, list: Vec<Reminder>) -> Result<(), String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || toasts::set(&app.config().identifier, &list).map_err(|e| e.to_string())).await.map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    {
        let _ = (app, list);
        Ok(())
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn xml(r: &Reminder) -> String {
    let clean = |s: &str| -> String {
        s.chars().filter(|c| !c.is_control() || *c == '\n').map(|c| match c {
            '&' => "&amp;".into(),
            '<' => "&lt;".into(),
            '>' => "&gt;".into(),
            '"' => "&quot;".into(),
            '\'' => "&apos;".into(),
            c => c.to_string(),
        }).collect()
    };
    let page = r.go.trim_start_matches("#/");
    format!(
        r#"<toast activationType="protocol" launch="{SCHEME}{}"><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual></toast>"#,
        clean(page), clean(&r.title), clean(&r.body)
    )
}

#[cfg(windows)]
pub use toasts::register;
#[cfg(windows)]
mod toasts {
    use super::{xml, Reminder, SCHEME};
    use windows::{
        core::{Result, HSTRING},
        Data::Xml::Dom::XmlDocument,
        Foundation::{DateTime, IReference, PropertyValue},
        UI::Notifications::{ScheduledToastNotification, ToastNotification, ToastNotificationManager, ToastNotifier},
    };
    use windows::core::Interface;

    /// Tells Windows the app's name for its notifications, and which program opens their links.
    pub fn register(id: &str) -> windows_registry::Result<()> {
        let exe = std::env::current_exe().unwrap_or_default().display().to_string();
        let user = windows_registry::CURRENT_USER;
        user.create(format!(r"Software\Classes\AppUserModelId\{id}"))?.set_string("DisplayName", "Help")?;
        let scheme = format!(r"Software\Classes\{}", SCHEME.trim_end_matches(':'));
        let key = user.create(&scheme)?;
        key.set_string("", "URL:Help")?;
        key.set_string("URL Protocol", "")?;
        user.create(format!(r"{scheme}\shell\open\command"))?.set_string("", format!("\"{exe}\" \"%1\""))
    }

    /// Windows counts tenths of a microsecond since 1601.
    fn when(ms: i64) -> DateTime {
        DateTime { UniversalTime: (ms + 11_644_473_600_000) * 10_000 }
    }
    /// Windows silently drops planned notifications from an app that has never shown one itself.
    /// So this shows one without a pop-up, and takes it away again.
    fn introduce(toasts: &ToastNotifier) -> Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from("<toast><visual><binding template=\"ToastGeneric\"><text>Help</text></binding></visual><audio silent=\"true\"/></toast>"))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        let name = HSTRING::from("first");
        toast.SetSuppressPopup(true)?;
        toast.SetTag(&name)?;
        toast.SetGroup(&name)?;
        toasts.Show(&toast)
    }
    /// Windows needs a moment before the first one is there to be taken away.
    fn tidy(id: &str) -> Result<()> {
        let (name, id, history) = (HSTRING::from("first"), HSTRING::from(id), ToastNotificationManager::History()?);
        for _ in 0..30 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if history.GetHistoryWithId(&id)?.into_iter().any(|t| t.Tag().is_ok_and(|t| t == name)) {
                return history.RemoveGroupedTagWithId(&name, &name, &id);
            }
        }
        Ok(())
    }
    /// Swaps the whole list for a new one.
    pub fn set(id: &str, list: &[Reminder]) -> Result<()> {
        let toasts = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))?;
        static INTRODUCED: std::sync::Once = std::sync::Once::new();
        let mut first = None;
        INTRODUCED.call_once(|| first = Some(introduce(&toasts)));
        for old in toasts.GetScheduledToastNotifications()? {
            toasts.RemoveFromSchedule(&old)?;
        }
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
        for r in list.iter().filter(|r| r.at > now + 1000) {
            let doc = XmlDocument::new()?;
            doc.LoadXml(&HSTRING::from(xml(r)))?;
            let toast = ScheduledToastNotification::CreateScheduledToastNotification(&doc, when(r.at))?;
            let end: IReference<DateTime> = PropertyValue::CreateDateTime(when(r.until.max(r.at + 60_000)))?.cast()?;
            toast.SetExpirationTime(&end)?;
            toasts.AddToSchedule(&toast)?;
        }
        if let Some(shown) = first {
            shown?;
            // Tidying up is not worth an error: the list is in place.
            let _ = tidy(id);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_pages_open() {
        let page = |s: &str| page_in(&["help.exe".into(), s.into()]);
        assert_eq!(page("help-planner:day/2027-01-06").as_deref(), Some("#/day/2027-01-06"));
        assert_eq!(page("help-planner:item/a1b2-c3~2/2027-01-06").as_deref(), Some("#/item/a1b2-c3~2/2027-01-06"));
        for bad in ["help-planner:", "help-planner:a?b", "help-planner:javascript:x", "help-planner:<b>", "https://x.y", "help-planner:a%20b"] {
            assert_eq!(page(bad), None, "{bad}");
        }
    }
    #[test]
    fn titles_cannot_break_the_notification() {
        let x = xml(&Reminder { at: 0, until: 0, title: "a <b> & \"c\"\u{7}".into(), body: "1\n2".into(), go: "#/settings".into() });
        assert!(x.contains("<text>a &lt;b&gt; &amp; &quot;c&quot;</text><text>1\n2</text>") && x.contains(r#"launch="help-planner:settings""#));
    }
}
