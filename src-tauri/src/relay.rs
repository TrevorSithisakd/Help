//! Sync away from home, through the app's own server (server/worker.js). Off until the person turns it on.
//!
//! Everything is locked here before it leaves, with a key that only the person's devices have. The server gets a number that stands for
//! the planner, proof that the sender holds the key, and locked parcels. The key is the recovery code, so one code is all a new device needs.
//! The one exception is `remind`: once the person has connected Discord, the server gets their coming reminders in a form it can read.

use crate::{link::random, update::tls};
use base64::{engine::general_purpose::STANDARD, Engine};
use chacha20poly1305::{aead::{Aead, Payload}, KeyInit, XChaCha20Poly1305, XNonce};
use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io::{Read, Write}, time::{Duration, Instant}};
use tungstenite::{client::ClientRequestBuilder, stream::MaybeTlsStream, Error, Message};

/// The server's address. Empty until the server is running, and then the app doesn't mention this kind of sync at all.
pub const SERVER: &str = "https://help-sync.sithisakdt.workers.dev";
const MAX_BYTES: u64 = 64 * 1024 * 1024;
const LETTERS: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
type Res<T> = Result<T, String>;
fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// What only this planner's devices know.
pub struct Secret([u8; 16]);
impl Secret {
    pub fn new() -> Self {
        Self(random())
    }
    /// Different uses get different keys, and none of them gives the code away.
    fn part(&self, what: &str) -> [u8; 32] {
        Sha256::digest([b"help sync ", what.as_bytes(), b" ", &self.0].concat()).into()
    }
    fn planner(&self) -> String {
        crate::link::hex(&self.part("planner")[..16])
    }
    fn proof(&self) -> String {
        format!("Bearer {}", crate::link::hex(&self.part("proof")))
    }
    /// The code to write down: 32 letters and digits, without the ones that look alike. The last few catch a slip.
    pub fn code(&self) -> String {
        let all = [&self.0[..], &self.part("check")[..4]].concat();
        let bit = |k: usize| all[k / 8] >> (7 - k % 8) & 1;
        (0..32).map(|c| LETTERS[(0..5).fold(0, |n, b| n << 1 | bit(c * 5 + b)) as usize] as char).collect()
    }
    pub fn read(code: &str) -> Option<Self> {
        let mut all = [0u8; 20];
        let mut n = 0;
        for c in code.chars().filter(|c| !c.is_whitespace() && *c != '-') {
            let c = match c.to_ascii_uppercase() { 'O' => '0', 'I' | 'L' => '1', c => c };
            let v = LETTERS.iter().position(|l| *l as char == c)?;
            if n == 32 {
                return None;
            }
            (0..5).for_each(|b| all[(n * 5 + b) / 8] |= ((v >> (4 - b) & 1) as u8) << (7 - (n * 5 + b) % 8));
            n += 1;
        }
        let me = Self(all[..16].try_into().unwrap());
        (n == 32 && me.part("check")[..4] == all[16..]).then_some(me)
    }
    fn lock(&self, text: &str) -> Res<Vec<u8>> {
        let mut small = DeflateEncoder::new(Vec::new(), Compression::default());
        let small = small.write_all(text.as_bytes()).and_then(|_| small.finish()).map_err(say)?;
        let nonce: [u8; 24] = random();
        let cipher = XChaCha20Poly1305::new(&self.part("lock").into());
        let body = cipher.encrypt(&XNonce::from(nonce), Payload { msg: &small, aad: self.planner().as_bytes() }).map_err(say)?;
        Ok([&nonce[..], &body].concat())
    }
    fn open(&self, parcel: &[u8]) -> Option<String> {
        let (nonce, body) = parcel.split_at_checked(24)?;
        let cipher = XChaCha20Poly1305::new(&self.part("lock").into());
        let small = cipher.decrypt(&XNonce::from(<[u8; 24]>::try_from(nonce).ok()?), Payload { msg: body, aad: self.planner().as_bytes() }).ok()?;
        let mut text = String::new();
        DeflateDecoder::new(&small[..]).take(MAX_BYTES).read_to_string(&mut text).ok()?;
        Some(text)
    }
}

/// Only an encrypted connection will do, except to this machine itself for the tests.
fn local(server: &str) -> bool {
    server.starts_with("http://127.0.0.1:")
}
fn ask(server: &str, secret: &Secret, method: &str, more: &str, invite: &str, body: &[u8]) -> Res<Vec<u8>> {
    let agent: ureq::Agent = ureq::Agent::config_builder().https_only(!local(server)).tls_config(tls()).user_agent("planner-sync").http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(10))).timeout_global(Some(Duration::from_secs(120))).build().into();
    let request = ureq::http::Request::builder().method(method).uri(format!("{server}/v1/{}{more}", secret.planner()))
        .header("Authorization", secret.proof()).header("X-Invite", invite).body(body).map_err(say)?;
    let mut answer = agent.run(request).map_err(say)?;
    let ok = answer.status().is_success();
    let all = answer.body_mut().with_config().limit(MAX_BYTES).read_to_vec().map_err(say)?;
    if ok {
        return Ok(all);
    }
    #[derive(Deserialize)]
    struct No { why: String }
    Err(serde_json::from_slice::<No>(&all).map_or_else(|_| format!("the server said {}", answer.status()), |n| n.why))
}

pub fn make(server: &str, secret: &Secret, invite: &str) -> Res<()> {
    // A header holds plain letters only. Anything else can't be a code.
    if !invite.trim().bytes().all(|b| b.is_ascii_graphic()) {
        return Err("invite".into());
    }
    ask(server, secret, "POST", "", invite.trim(), b"").map(|_| ())
}
pub fn erase(server: &str, secret: &Secret) -> Res<()> {
    ask(server, secret, "DELETE", "", "", b"").map(|_| ())
}
#[derive(Serialize)]
pub struct Parcel {
    n: u64,
    /// Missing when it can't be opened, such as a damaged one.
    body: Option<String>,
}
#[derive(Serialize)]
pub struct Pulled {
    parcels: Vec<Parcel>,
    more: bool,
    last: u64,
    count: u64,
    /// The Discord channel, if one is connected.
    discord: Option<Channel>,
}
#[derive(Serialize, Deserialize)]
pub struct Channel {
    /// "ok", or "gone" when Discord says that the webhook was deleted.
    state: String,
    /// The fingerprint of the reminders that the server has.
    list: Option<String>,
}
pub fn pull(server: &str, secret: &Secret, after: u64) -> Res<Pulled> {
    #[derive(Deserialize)]
    struct Locked { n: u64, body: String }
    #[derive(Deserialize)]
    struct Got { parcels: Vec<Locked>, more: bool, last: u64, count: u64, #[serde(default)] discord: Option<Channel> }
    let got: Got = serde_json::from_slice(&ask(server, secret, "GET", &format!("?after={after}"), "", b"")?).map_err(say)?;
    let parcels = got.parcels.into_iter().map(|p| Parcel { n: p.n, body: STANDARD.decode(&p.body).ok().and_then(|b| secret.open(&b)) }).collect();
    Ok(Pulled { parcels, more: got.more, last: got.last, count: got.count, discord: got.discord })
}
/// Adds a parcel and returns its number. With `up_to`, it takes the place of everything up to that number.
pub fn push(server: &str, secret: &Secret, body: &str, up_to: Option<u64>) -> Res<u64> {
    #[derive(Deserialize)]
    struct Put { n: u64 }
    let more = up_to.map_or(String::new(), |n| format!("?upTo={n}"));
    let put: Put = serde_json::from_slice(&ask(server, secret, "PUT", &more, "", &secret.lock(body)?)?).map_err(say)?;
    Ok(put.n)
}

/// Connects the Discord channel with this webhook address ("connect"), sends a test there ("test"), or forgets it ("off").
pub fn discord(server: &str, secret: &Secret, what: &str, hook: &str) -> Res<()> {
    let method = match what { "connect" => "PUT", "test" => "POST", _ => "DELETE" };
    ask(server, secret, method, "/discord", "", hook.as_bytes()).map(|_| ())
}
/// Hands over the coming reminders, as plain text. Only used once the person has connected Discord, because the server has to post them by itself.
pub fn remind(server: &str, secret: &Secret, at: u64, id: &str, list: &str) -> Res<()> {
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("not a fingerprint".into());
    }
    ask(server, secret, "PUT", &format!("/reminders?at={at}&id={id}"), "", list.as_bytes()).map(|_| ())
}

const BEAT: Duration = Duration::from_secs(45);
/// Stays connected and hands over the newest number each time it changes, or `None` when the connection is lost. Ends once `stopped` says so.
pub fn live(server: &str, secret: &Secret, stopped: impl Fn() -> bool, tell: impl Fn(Option<u64>)) {
    #[cfg(target_os = "android")]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut pause = 2;
    while !stopped() {
        let began = Instant::now();
        let _ = listen(server, secret, &stopped, &tell);
        if stopped() {
            return;
        }
        tell(None);
        // Waits longer after each failure, up to five minutes. A connection that lasted starts again at once.
        pause = if began.elapsed() > BEAT { 2 } else { (pause * 2).min(300) };
        let until = Instant::now() + Duration::from_secs(pause);
        while Instant::now() < until && !stopped() {
            std::thread::sleep(Duration::from_millis(500));
        }
    }
}
fn listen(server: &str, secret: &Secret, stopped: &impl Fn() -> bool, tell: &impl Fn(Option<u64>)) -> Res<()> {
    if !server.starts_with("https://") && !local(server) {
        return Err("not a safe address".into());
    }
    let address = format!("{}/v1/{}/live", server.replacen("http", "ws", 1), secret.planner());
    let (mut socket, _) = tungstenite::connect(ClientRequestBuilder::new(address.parse().map_err(|_| "a bad address")?).with_header("Authorization", secret.proof())).map_err(say)?;
    let short = Some(Duration::from_secs(3));
    match socket.get_ref() {
        MaybeTlsStream::Plain(s) => s.set_read_timeout(short),
        #[cfg(not(target_os = "android"))]
        MaybeTlsStream::NativeTls(s) => s.get_ref().set_read_timeout(short),
        #[cfg(target_os = "android")]
        MaybeTlsStream::Rustls(s) => s.sock.set_read_timeout(short),
        _ => Ok(()),
    }.map_err(say)?;
    let (mut heard, mut asked) = (Instant::now(), Instant::now());
    while !stopped() {
        match socket.read() {
            Ok(Message::Text(t)) => {
                heard = Instant::now();
                tell(t.as_str().parse().ok());
            }
            Ok(Message::Close(_)) => return Ok(()),
            Ok(_) => heard = Instant::now(),
            Err(Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(e) => return Err(say(e)),
        }
        if asked.elapsed() > BEAT {
            asked = Instant::now();
            socket.send(Message::Ping(Default::default())).map_err(say)?;
        }
        if heard.elapsed() > BEAT * 2 {
            return Err("the connection went quiet".into());
        }
    }
    let _ = socket.close(None);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_is_read_back_and_slips_are_caught() {
        for _ in 0..200 {
            let s = Secret::new();
            let code = s.code();
            assert_eq!(code.len(), 32);
            let typed: String = code.to_lowercase().replace('0', "o").replace('1', "l").chars().enumerate().flat_map(|(k, c)| (k > 0 && k % 4 == 0).then_some('-').into_iter().chain([c])).collect();
            assert_eq!(Secret::read(&typed).unwrap().0, s.0);
            let other = if &code[5..6] == "7" { "8" } else { "7" };
            assert!(Secret::read(&format!("{}{other}{}", &code[..5], &code[6..])).is_none());
            assert!(Secret::read(&code[1..]).is_none() && Secret::read(&format!("{code}0")).is_none());
        }
        assert!(Secret::read("").is_none() && Secret::read("é").is_none());
    }
    #[test]
    fn a_parcel_opens_only_with_its_own_key_and_unchanged() {
        let (a, b) = (Secret::new(), Secret::new());
        let text = "Email tutor é “x”".repeat(500);
        let parcel = a.lock(&text).unwrap();
        assert!(parcel.len() < text.len() && !parcel.windows(5).any(|w| w == b"tutor"));
        assert_ne!(parcel, a.lock(&text).unwrap());
        assert_eq!(a.open(&parcel).unwrap(), text);
        assert!(b.open(&parcel).is_none());
        for at in [0, 30, parcel.len() - 1] {
            let mut bad = parcel.clone();
            bad[at] ^= 1;
            assert!(a.open(&bad).is_none());
        }
        assert!(a.open(b"short").is_none());
        assert_ne!(a.planner(), a.proof());
    }
    /// Talks to the server that is really online, with a planner that is erased afterwards. Runs where SYNC_TEST_INVITE is set.
    #[test]
    fn the_real_server_answers_and_speaks_up() {
        let Some(invite) = std::env::var("SYNC_TEST_INVITE").ok().filter(|i| !i.is_empty()) else { return println!("no invite code, so not tested") };
        let s = Secret::new();
        make(SERVER, &s, invite.split(',').next().unwrap()).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let done = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|t| {
            t.spawn(|| live(SERVER, &s, || done.load(std::sync::atomic::Ordering::SeqCst), |n| tx.send(n).unwrap()));
            let heard = rx.recv_timeout(Duration::from_secs(20));
            let pushed = push(SERVER, &s, "one é", None);
            let news = rx.recv_timeout(Duration::from_secs(20));
            let got = pull(SERVER, &s, 0);
            done.store(true, std::sync::atomic::Ordering::SeqCst);
            erase(SERVER, &s).unwrap();
            assert_eq!((heard, pushed, news), (Ok(Some(0)), Ok(1), Ok(Some(1))));
            assert_eq!(got.unwrap().parcels[0].body.as_deref(), Some("one é"));
        });
        assert_eq!(pull(SERVER, &s, 0).err().as_deref(), Some("no planner"));
        println!("the real server works");
    }
    #[test]
    fn only_a_locked_connection_is_used() {
        let s = Secret::new();
        assert!(ask("http://example.com", &s, "GET", "", "", b"").is_err());
        assert!(listen("http://example.com", &s, &|| false, &|_| ()).is_err());
        assert_eq!(make("https://example.invalid", &s, "two words"), Err("invite".into()));
        assert!(SERVER.is_empty() || SERVER.starts_with("https://") && !SERVER.ends_with('/'));
    }
}
