const SCHEME:&str="x:"; pub struct Reminder{at:i64,until:i64,t:String} fn xml(r:&Reminder)->String{format!("<toast><visual><binding template=\"ToastGeneric\"><text>{}</text></binding></visual></toast>",r.t)}
fn main(){ let a:Vec<String>=std::env::args().collect(); let now=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
 println!("register {:?}",register(&a[1]));
 let far=|n:i64|Reminder{at:now+86_400_000*n,until:now+86_400_000*n+600_000,t:"far".into()};
 let mut v:Vec<_>=(1..30).map(far).collect(); println!("{} set {:?}",a[1],set(&a[1],&v));
 std::thread::sleep(std::time::Duration::from_millis(1500));
 v.insert(0,Reminder{at:now+7000,until:now+600_000,t:"planned".into()}); println!("{} again {:?}",a[1],set(&a[1],&v));
 std::thread::sleep(std::time::Duration::from_millis(a[2].parse().unwrap())); }
pub use toasts::*;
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

