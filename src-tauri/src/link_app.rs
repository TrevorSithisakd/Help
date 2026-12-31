//! Connects the link to the screen. The screen holds the planner and the keys, so it decides what is sent and what is kept.
use crate::link::{self, Host, Key, Phone};
use serde::Serialize;
use std::{collections::HashMap, net::{IpAddr, SocketAddr}, sync::{atomic::{AtomicU32, Ordering}, mpsc::{channel, Sender}, Arc, Mutex}, time::Duration};
use tauri::{async_runtime::spawn_blocking, AppHandle, Emitter, State};

#[derive(Default)]
pub struct Link {
    host: Mutex<Option<Host>>,
    waiting: Arc<Mutex<HashMap<u32, Sender<Result<String, String>>>>>,
}

#[derive(Serialize, Clone)]
struct Asked {
    id: u32,
    body: String,
}
struct Screen {
    app: AppHandle,
    next: AtomicU32,
    waiting: Arc<Mutex<HashMap<u32, Sender<Result<String, String>>>>>,
}
impl Phone for Screen {
    fn answer(&self, body: String) -> Result<String, String> {
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = channel();
        self.waiting.lock().unwrap().insert(id, tx);
        let sent = self.app.emit("link-asked", Asked { id, body }).map_err(|e| e.to_string());
        let answer = sent.and_then(|_| rx.recv_timeout(Duration::from_secs(18)).map_err(|e| e.to_string())?);
        self.waiting.lock().unwrap().remove(&id);
        answer
    }
    fn paired(&self, key: Key) {
        let _ = self.app.emit("link-paired", link::hex(&key));
    }
}

fn keys(all: Vec<String>) -> Vec<Key> {
    all.iter().filter_map(|k| link::unhex(k)).collect()
}
fn at(ip: &str) -> Result<SocketAddr, String> {
    Ok(SocketAddr::new(ip.trim().parse::<IpAddr>().map_err(|_| "that isn't an address")?, link::PORT))
}

/// The phone starts waiting for the PCs that hold one of these keys.
#[tauri::command]
pub fn link_wait(app: AppHandle, link: State<'_, Link>, keys: Vec<String>) -> Result<(), String> {
    let mut host = link.host.lock().unwrap();
    if host.is_none() {
        *host = Some(Host::start(link::PORT, Screen { app, next: AtomicU32::new(1), waiting: link.waiting.clone() }).map_err(|e| e.to_string())?);
    }
    host.as_ref().unwrap().set_keys(self::keys(keys));
    Ok(())
}
#[derive(Serialize)]
pub struct Offered {
    code: String,
    address: Option<String>,
}
#[tauri::command]
pub fn link_offer(link: State<'_, Link>) -> Result<Offered, String> {
    let host = link.host.lock().unwrap();
    // Home networks almost always start with 192.168, so that address is the one worth showing.
    let mut all: Vec<_> = link::addresses().into_iter().map(|(ip, _)| ip).collect();
    all.sort_by_key(|ip| match ip.octets() { [192, 168, ..] => 0, [172, ..] => 1, _ => 2 });
    Ok(Offered { code: host.as_ref().ok_or("the link isn't running")?.offer(), address: all.first().map(|a| a.to_string()) })
}
#[tauri::command]
pub fn link_stop_offer(link: State<'_, Link>) {
    if let Some(h) = link.host.lock().unwrap().as_ref() {
        h.stop_offer();
    }
}
/// The screen's answer to a message from the PC.
#[tauri::command]
pub fn link_answer(link: State<'_, Link>, id: u32, body: Option<String>) {
    if let Some(tx) = link.waiting.lock().unwrap().remove(&id) {
        let _ = tx.send(body.ok_or_else(|| "the phone couldn't answer".into()));
    }
}

#[derive(Serialize)]
pub struct Found {
    address: String,
    key: String,
}
/// The PC pairs with the phone showing this code, at this address or wherever it is on the network.
#[tauri::command]
pub async fn link_pair(code: String, address: Option<String>) -> Result<Found, String> {
    spawn_blocking(move || {
        let places = match address.as_deref().map(at) {
            Some(a) => vec![a?],
            None => link::look(link::PORT, None),
        };
        let mut last = "no phone".to_string();
        for to in places {
            match link::pair(to, &code) {
                Ok(key) => return Ok(Found { address: to.ip().to_string(), key: link::hex(&key) }),
                Err(e) => last = e,
            }
        }
        Err(last)
    }).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct Answered {
    address: String,
    body: String,
}
/// Sends the paired phone a message. If it isn't where it was last time, this looks for it once.
#[tauri::command]
pub async fn link_ask(address: String, key: String, body: String) -> Result<Answered, String> {
    spawn_blocking(move || {
        let key = link::unhex(&key).ok_or("the key is damaged")?;
        let here = at(&address);
        let first = here.clone().and_then(|to| link::ask(to, &key, &body));
        if let Ok(body) = first {
            return Ok(Answered { address, body });
        }
        for to in link::look(link::PORT, Some(&key)) {
            if here.as_ref() == Ok(&to) {
                continue;
            }
            if let Ok(body) = link::ask(to, &key, &body) {
                return Ok(Answered { address: to.ip().to_string(), body });
            }
        }
        Err(first.unwrap_err())
    }).await.map_err(|e| e.to_string())?
}
