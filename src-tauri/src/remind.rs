//! Notifications on Windows. Windows itself keeps the list, so they arrive while the app is closed too.
//! On Android, scripts/Reminders.kt does this.
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[derive(Deserialize)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Reminder {
    /// Both in milliseconds since 1970.
    at: i64,
    until: i64,
    title: String,
    body: String,
    go: String,
    /// The item and day its buttons are about, such as "a1b2/2027-01-06".
    #[serde(rename = "ref")]
    about: Option<String>,
    #[serde(default)]
    task: bool,
}

/// What was pressed on notifications, until the page has asked for it, and whether the app runs without a window because of it.
#[derive(Default)]
pub struct Opened(pub Mutex<(Vec<String>, bool)>);

/// A button, rather than a page to look at.
pub fn is_answer(page: &str) -> bool {
    page.starts_with("#/done/") || page.starts_with("#/snooze/")
}

const SCHEME: &str = "help-planner:";
/// Turns "help-planner:day/2027-01-06" into "#/day/2027-01-06". Any website can open such a link, so only plain page names get through.
pub fn page_in(args: &[String]) -> Option<String> {
    let page = args.iter().find_map(|a| a.strip_prefix(SCHEME))?;
    let ok = !page.is_empty() && page.len() < 200 && page.chars().all(|c| c.is_ascii_alphanumeric() || "/-~".contains(c));
    ok.then(|| format!("#/{page}"))
}

#[tauri::command]
pub fn remind_opened(opened: State<'_, Opened>) -> Vec<String> {
    std::mem::take(&mut opened.0.lock().unwrap().0)
}

/// True when a button on a notification started the app, so that no window should show.
#[tauri::command]
pub fn remind_quiet(opened: State<'_, Opened>) -> bool {
    opened.0.lock().unwrap().1
}

/// Closes the app after it did something without a window. It stays when more was pressed, when it was opened meanwhile,
/// or when something went wrong that the person has to see.
#[tauri::command]
pub fn remind_close(app: AppHandle, opened: State<'_, Opened>, ok: bool) -> bool {
    let mut o = opened.0.lock().unwrap();
    if o.1 && !ok {
        o.1 = false;
        show(&app);
    }
    if !o.1 {
        return true;
    }
    if !o.0.is_empty() {
        return false;
    }
    app.exit(0);
    true
}

/// For when the app was started without its window, but has something to say.
#[tauri::command]
pub fn remind_show(app: AppHandle) {
    show(&app);
}

pub fn show(app: &AppHandle) {
    #[cfg(desktop)]
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    #[cfg(mobile)]
    let _ = app;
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
    let button = |name: &str, what: &str, about: &str| format!(r#"<action content="{name}" activationType="protocol" arguments="{SCHEME}{what}/{}"/>"#, clean(about));
    let buttons = r.about.as_ref().map_or(String::new(), |a| {
        let done = if r.task { button("Done", "done", a) } else { String::new() };
        format!("<actions>{done}{}</actions>", button("Snooze 10 min", "snooze", a))
    });
    // Windows shows four lines of ordinary text, and twelve more in a group. Before the notification is opened up, it shows only the first line of
    // the ordinary text, so the group never holds everything. It refuses a whole notification over 5 KB.
    let mut lines: Vec<String> = r.body.lines().map(clean).collect();
    while lines.len() > 1 && lines.iter().map(|l| l.len() + 1).sum::<usize>() > 4200 {
        lines.pop();
    }
    let long = lines.len() > 3 || r.body.chars().count() > 120;
    let mut first = 0;
    let mut height = 0;
    while first < lines.len() && (!long || first == 0 || height + lines[first].chars().count() / 46 < 3) {
        height += lines[first].chars().count() / 46 + 1;
        first += 1;
    }
    let mut body = format!("<text>{}</text>", lines[..first].join("\n"));
    if first < lines.len() {
        body += &format!(r#"<group><subgroup><text hint-style="bodySubtle" hint-wrap="true">{}</text></subgroup></group>"#, lines[first..].join("\n"));
    }
    format!(
        r#"<toast activationType="protocol" launch="{SCHEME}{}"><visual><binding template="ToastGeneric"><text>{}</text>{body}</binding></visual>{buttons}</toast>"#,
        clean(page), clean(&r.title)
    )
}

#[cfg(windows)]
pub use toasts::{register, say};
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
    /// Shows a notification now.
    pub fn say(id: &str, title: &str, body: &str) -> Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(xml(&Reminder { at: 0, until: 0, title: title.into(), body: body.into(), go: "#/settings".into(), about: None, task: false })))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))?.Show(&ToastNotification::CreateToastNotification(&doc)?)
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
        let x = xml(&Reminder { at: 0, until: 0, title: "a <b> & \"c\"\u{7}".into(), body: "1\n2".into(), go: "#/settings".into(), about: None, task: false });
        assert!(x.contains("<text>a &lt;b&gt; &amp; &quot;c&quot;</text><text>1\n2</text>") && x.contains(r#"launch="help-planner:settings""#));
    }
    #[test]
    fn a_long_summary_is_shown_whole() {
        let body = (1..=20).map(|k| format!("{k} am: Task & {k}")).collect::<Vec<_>>().join("\n");
        let x = xml(&Reminder { at: 0, until: 0, title: "Thursday".into(), body, go: "#/today".into(), about: None, task: false });
        assert!(x.contains("<text>Thursday</text><text>1 am: Task &amp; 1\n2 am: Task &amp; 2\n3 am: Task &amp; 3</text><group><subgroup><text ") && x.contains("\n20 am: Task &amp; 20</text></subgroup></group></binding>"));
        let long = (0..90).map(|_| "&".repeat(50)).collect::<Vec<_>>().join("\n");
        let x = xml(&Reminder { at: 0, until: 0, title: "Thursday: 24 tasks".into(), body: long, go: "#/day/2027-01-06".into(), about: None, task: false });
        assert!(x.len() < 5000 && x.contains("</group>"));
    }
    #[test]
    fn buttons_come_with_an_item() {
        let list = r##"[{"at":1,"until":2,"title":"Gym","body":"Now","go":"#/item/a~1","ref":"a~1/2027-01-06","task":true,"again":"x"},{"at":1,"until":2,"title":"Class","body":"","go":"#/goals","ref":"c/2027-01-06","task":false},{"at":1,"until":2,"title":"Morning","body":"","go":"#/goals"}]"##;
        let all: Vec<String> = serde_json::from_str::<Vec<Reminder>>(list).unwrap().iter().map(xml).collect();
        assert!(all[0].contains(r#"<action content="Done" activationType="protocol" arguments="help-planner:done/a~1/2027-01-06"/><action content="Snooze 10 min" activationType="protocol" arguments="help-planner:snooze/a~1/2027-01-06"/></actions></toast>"#));
        assert!(!all[1].contains("Done") && all[1].contains("snooze/c/"));
        assert!(!all[2].contains("action>"));
        assert!(is_answer(&page_in(&["help-planner:done/a~1/2027-01-06".into()]).unwrap()) && !is_answer("#/item/done"));
    }
}
