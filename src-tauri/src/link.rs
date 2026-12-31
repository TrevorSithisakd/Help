//! The encrypted link between the PC and the phone, over the home network only.
//!
//! The phone waits for the PC, because Windows blocks incoming connections unless the person allows them. The two are paired once with
//! a six-digit code (SPAKE2, so someone listening can't work the code out). That gives them a shared key, and every later
//! exchange is a Noise session locked with it. Nothing here goes further than the local network.

use snow::{params::NoiseParams, Builder, TransportState};
use spake2::{Ed25519Group, Identity, Password, Spake2};
use std::{
    io::{self, Read, Write},
    net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket},
    sync::{atomic::{AtomicUsize, Ordering}, Arc, Mutex},
    time::{Duration, Instant},
};

pub const PORT: u16 = 47823;
const NOISE: &str = "Noise_NNpsk0_25519_ChaChaPoly_BLAKE2s";
const HELLO: &[u8; 4] = b"HLP1";
/// The most one message may hold. A first sync of a very large planner is far below this.
const MAX_BYTES: usize = 64 * 1024 * 1024;
const PIECE: usize = 60_000;
const TRIES: u32 = 5;
const CODE_LASTS: Duration = Duration::from_secs(10 * 60);
const WAIT: Duration = Duration::from_secs(20);

pub type Key = [u8; 32];
type Res<T> = Result<T, String>;
fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn random<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    getrandom::fill(&mut b).expect("the system has no random numbers");
    b
}
pub fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}
pub fn unhex(s: &str) -> Option<Key> {
    if s.len() != 64 || !s.is_ascii() {
        return None;
    }
    let mut k = [0; 32];
    for (i, b) in k.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(k)
}
/// Says which key to use without giving the key away.
fn key_name(k: &Key) -> [u8; 16] {
    use sha2::{Digest, Sha256};
    let sum = Sha256::digest([b"help key name".as_slice(), k].concat());
    sum[..16].try_into().unwrap()
}

/// Home and office networks, and this device itself for testing. Anything else is refused.
pub fn is_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_private() || v.is_loopback() || v.is_link_local(),
        IpAddr::V6(v) => v.to_ipv4_mapped().is_some_and(|v| is_local(IpAddr::V4(v))) || v.is_loopback(),
    }
}
/// This device's addresses on its networks, with the broadcast address of each.
pub fn addresses() -> Vec<(Ipv4Addr, Option<Ipv4Addr>)> {
    let all = if_addrs::get_if_addrs().unwrap_or_default();
    all.into_iter().filter(|i| !i.is_loopback()).filter_map(|i| match i.addr {
        if_addrs::IfAddr::V4(v) if v.ip.is_private() => Some((v.ip, v.broadcast)),
        _ => None,
    }).collect()
}

fn put(s: &mut TcpStream, b: &[u8]) -> Res<()> {
    s.write_all(&(b.len() as u32).to_be_bytes()).and_then(|_| s.write_all(b)).map_err(say)
}
fn take(s: &mut TcpStream, most: usize) -> Res<Vec<u8>> {
    let mut n = [0; 4];
    s.read_exact(&mut n).map_err(say)?;
    let n = u32::from_be_bytes(n) as usize;
    if n > most {
        return Err("a message was too long".into());
    }
    let mut b = vec![0; n];
    s.read_exact(&mut b).map_err(say)?;
    Ok(b)
}

/// An open, encrypted conversation.
struct Safe {
    s: TcpStream,
    noise: TransportState,
}
impl Safe {
    fn open(mut s: TcpStream, key: &Key, first: bool) -> Res<Self> {
        let params: NoiseParams = NOISE.parse().map_err(say)?;
        let b = Builder::new(params).psk(0, key).map_err(say)?.prologue(HELLO).map_err(say)?;
        let mut h = if first { b.build_initiator() } else { b.build_responder() }.map_err(say)?;
        let mut buf = [0; 1024];
        for turn in [first, !first] {
            if turn {
                let n = h.write_message(&[], &mut buf).map_err(say)?;
                put(&mut s, &buf[..n])?;
            } else {
                h.read_message(&take(&mut s, 1024)?, &mut buf).map_err(say)?;
            }
        }
        Ok(Self { s, noise: h.into_transport_mode().map_err(say)? })
    }
    fn send(&mut self, text: &[u8]) -> Res<()> {
        let mut buf = vec![0; PIECE + 16];
        let n = self.noise.write_message(&(text.len() as u64).to_be_bytes(), &mut buf).map_err(say)?;
        put(&mut self.s, &buf[..n])?;
        for piece in text.chunks(PIECE) {
            let n = self.noise.write_message(piece, &mut buf).map_err(say)?;
            put(&mut self.s, &buf[..n])?;
        }
        Ok(())
    }
    fn read(&mut self) -> Res<Vec<u8>> {
        let mut buf = vec![0; PIECE + 16];
        let n = self.noise.read_message(&take(&mut self.s, 64)?, &mut buf).map_err(say)?;
        let total = u64::from_be_bytes(buf[..n].try_into().map_err(say)?) as usize;
        if total > MAX_BYTES {
            return Err("a message was too long".into());
        }
        let mut out = Vec::new();
        while out.len() < total {
            let n = self.noise.read_message(&take(&mut self.s, PIECE + 16)?, &mut buf).map_err(say)?;
            out.extend_from_slice(&buf[..n]);
        }
        Ok(out)
    }
}

/// Turns the code both people can see into a strong one-time key.
fn agree(s: &mut TcpStream, code: &str, first: bool) -> Res<Key> {
    let (pass, pc, phone) = (Password::new(code), Identity::new(b"help pc"), Identity::new(b"help phone"));
    let (state, out) = if first { Spake2::<Ed25519Group>::start_a(&pass, &pc, &phone) } else { Spake2::<Ed25519Group>::start_b(&pass, &pc, &phone) };
    put(s, &out)?;
    let key = state.finish(&take(s, 64)?).map_err(|e| format!("{e:?}"))?;
    key.try_into().map_err(|_| "the key has the wrong length".into())
}

struct Offer {
    code: String,
    until: Instant,
    tries: u32,
}
#[derive(Default)]
struct Shared {
    keys: Vec<Key>,
    offer: Option<Offer>,
}
impl Shared {
    fn code(&mut self) -> Option<String> {
        if self.offer.as_ref().is_some_and(|o| o.until < Instant::now() || o.tries >= TRIES) {
            self.offer = None;
        }
        self.offer.as_ref().map(|o| o.code.clone())
    }
}

/// What the phone does with a message, and when it is paired.
pub trait Phone: Send + Sync + 'static {
    fn answer(&self, body: String) -> Res<String>;
    fn paired(&self, key: Key);
}

/// The phone's side: waits for the PC while the app is open.
#[derive(Clone)]
pub struct Host(Arc<Mutex<Shared>>);
impl Host {
    pub fn start(port: u16, phone: impl Phone) -> io::Result<Self> {
        let me = Self(Arc::default());
        let door = TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))?;
        let phone = Arc::new(phone);
        if let Ok(ear) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, port)) {
            let me = me.clone();
            std::thread::spawn(move || me.reply_to_calls(ear));
        }
        let host = me.clone();
        let busy = Arc::new(AtomicUsize::new(0));
        std::thread::spawn(move || {
            for s in door.incoming().flatten() {
                if !s.peer_addr().is_ok_and(|a| is_local(a.ip())) || busy.load(Ordering::SeqCst) >= 8 {
                    continue;
                }
                busy.fetch_add(1, Ordering::SeqCst);
                let (host, phone, busy) = (host.clone(), phone.clone(), busy.clone());
                std::thread::spawn(move || {
                    let _ = host.serve(s, &*phone);
                    busy.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
        Ok(me)
    }
    pub fn set_keys(&self, keys: Vec<Key>) {
        self.0.lock().unwrap().keys = keys;
    }
    /// Shows a new code. It stops working after ten minutes, five wrong tries, or once it is used.
    pub fn offer(&self) -> String {
        // The numbers just below 2^32 are thrown away, so every code is equally likely.
        let n = loop {
            let n = u32::from_be_bytes(random());
            if n < 4_294_000_000 {
                break n % 1_000_000;
            }
        };
        let code = format!("{n:06}");
        self.0.lock().unwrap().offer = Some(Offer { code: code.clone(), until: Instant::now() + CODE_LASTS, tries: 0 });
        code
    }
    pub fn stop_offer(&self) {
        self.0.lock().unwrap().offer = None;
    }
    /// A PC that lost the phone's address calls out on the network. Only the PC it is paired with, or a phone showing a code, gets an answer.
    fn reply_to_calls(&self, ear: UdpSocket) {
        let mut b = [0; 64];
        while let Ok((n, from)) = ear.recv_from(&mut b) {
            if !is_local(from.ip()) || n < 5 || &b[..4] != HELLO {
                continue;
            }
            let known = {
                let mut s = self.0.lock().unwrap();
                match &b[4..n] {
                    [b'P'] => s.code().is_some(),
                    [b'S', name @ ..] => s.keys.iter().any(|k| key_name(k) == *name),
                    _ => false,
                }
            };
            if known {
                let _ = ear.send_to(HELLO, from);
            }
        }
    }
    fn serve(&self, mut s: TcpStream, phone: &dyn Phone) -> Res<()> {
        s.set_read_timeout(Some(WAIT)).map_err(say)?;
        s.set_write_timeout(Some(WAIT)).map_err(say)?;
        let _ = s.set_nodelay(true);
        let mut hello = [0; 5];
        s.read_exact(&mut hello).map_err(say)?;
        if &hello[..4] != HELLO {
            return Err("not this app".into());
        }
        match hello[4] {
            b'P' => {
                // Each try is counted before it is checked, so guessing in parallel gains nothing.
                let code = {
                    let mut sh = self.0.lock().unwrap();
                    let code = sh.code().ok_or("no code is showing")?;
                    sh.offer.as_mut().unwrap().tries += 1;
                    code
                };
                let once = agree(&mut s, &code, false)?;
                let mut safe = Safe::open(s, &once, false)?;
                {
                    let mut sh = self.0.lock().unwrap();
                    if sh.code().as_deref() != Some(&code) && !sh.offer.is_none() {
                        return Err("the code changed".into());
                    }
                    sh.offer = None;
                }
                let key: Key = random();
                safe.send(&key)?;
                // Kept only once the PC says it has the key too.
                if safe.read()? != b"ok" {
                    return Err("pairing stopped".into());
                }
                self.0.lock().unwrap().keys.push(key);
                phone.paired(key);
                safe.send(b"ok")
            }
            b'S' => {
                let mut name = [0; 16];
                s.read_exact(&mut name).map_err(say)?;
                let key = self.0.lock().unwrap().keys.iter().find(|k| key_name(k) == name).copied().ok_or("not paired")?;
                let mut safe = Safe::open(s, &key, false)?;
                let ask = String::from_utf8(safe.read()?).map_err(say)?;
                safe.send(phone.answer(ask)?.as_bytes())
            }
            _ => Err("not this app".into()),
        }
    }
}

fn connect(to: SocketAddr, kind: u8) -> Res<TcpStream> {
    if !is_local(to.ip()) {
        return Err("that address isn't on this network".into());
    }
    let mut s = TcpStream::connect_timeout(&to, Duration::from_millis(1500)).map_err(say)?;
    s.set_read_timeout(Some(WAIT)).map_err(say)?;
    s.set_write_timeout(Some(WAIT)).map_err(say)?;
    let _ = s.set_nodelay(true);
    s.write_all(&[HELLO.as_slice(), &[kind]].concat()).map_err(say)?;
    Ok(s)
}

/// The PC's side: pairs with the phone that shows this code.
pub fn pair(to: SocketAddr, code: &str) -> Res<Key> {
    let mut s = connect(to, b'P')?;
    let once = agree(&mut s, code, true)?;
    let mut safe = Safe::open(s, &once, true).map_err(|_| "wrong code")?;
    let key = safe.read()?.try_into().map_err(|_| "the key has the wrong length")?;
    safe.send(b"ok")?;
    safe.read()?;
    Ok(key)
}
/// Sends one message and waits for the answer.
pub fn ask(to: SocketAddr, key: &Key, body: &str) -> Res<String> {
    let mut s = connect(to, b'S')?;
    s.write_all(&key_name(key)).map_err(say)?;
    let mut safe = Safe::open(s, key, true)?;
    safe.send(body.as_bytes())?;
    String::from_utf8(safe.read()?).map_err(say)
}
/// Calls out on every network this PC is on, and returns the phones that answer. With no key, it looks for phones that show a code.
pub fn look(port: u16, key: Option<&Key>) -> Vec<SocketAddr> {
    let call = match key {
        Some(k) => [HELLO.as_slice(), b"S", &key_name(k)].concat(),
        None => [HELLO.as_slice(), b"P"].concat(),
    };
    let ears: Vec<UdpSocket> = addresses().into_iter().filter_map(|(ip, all)| {
        let s = UdpSocket::bind((ip, 0)).ok()?;
        s.set_broadcast(true).ok()?;
        s.set_read_timeout(Some(Duration::from_millis(50))).ok()?;
        for to in [all, Some(Ipv4Addr::BROADCAST)].into_iter().flatten() {
            let _ = s.send_to(&call, (to, port));
        }
        Some(s)
    }).collect();
    let mut found = Vec::new();
    let until = Instant::now() + Duration::from_millis(900);
    let mut b = [0; 16];
    while !ears.is_empty() && Instant::now() < until && found.is_empty() {
        for s in &ears {
            while let Ok((n, from)) = s.recv_from(&mut b) {
                if &b[..n] == HELLO && is_local(from.ip()) && !found.contains(&from) {
                    found.push(from);
                }
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::{channel, Sender};

    struct Echo(Mutex<Sender<Key>>);
    impl Phone for Echo {
        fn answer(&self, body: String) -> Res<String> {
            Ok(format!("got {body}"))
        }
        fn paired(&self, key: Key) {
            let _ = self.0.lock().unwrap().send(key);
        }
    }
    fn host(port: u16) -> (Host, SocketAddr, std::sync::mpsc::Receiver<Key>) {
        let (tx, rx) = channel();
        (Host::start(port, Echo(Mutex::new(tx))).unwrap(), SocketAddr::from(([127, 0, 0, 1], port)), rx)
    }

    #[test]
    fn pairs_once_then_talks() {
        let (h, at, paired) = host(47901);
        let code = h.offer();
        assert_eq!(code.len(), 6);
        let key = pair(at, &code).unwrap();
        assert_eq!(paired.recv().unwrap(), key);
        assert_eq!(ask(at, &key, "hello").unwrap(), "got hello");
        // A long message, in many pieces.
        let long = "é".repeat(2_000_000);
        assert_eq!(ask(at, &key, &long).unwrap(), format!("got {long}"));
        assert_eq!(ask(at, &key, "").unwrap(), "got ");
        // The code is used up, and a key can be taken away.
        assert!(pair(at, &code).is_err());
        h.set_keys(vec![]);
        assert!(ask(at, &key, "hello").is_err());
        h.set_keys(vec![key]);
        assert_eq!(ask(at, &key, "again").unwrap(), "got again");
        assert!(ask(at, &random(), "hello").is_err());
    }
    /// Needs a network, which not every machine that runs the tests has. Windows would ask about its firewall.
    #[test]
    #[cfg(not(windows))]
    fn the_phone_answers_a_call() {
        if addresses().is_empty() {
            return println!("no network, so not tested");
        }
        let (h, ..) = host(47909);
        assert_eq!(look(47909, None), [], "it only answers while it shows a code");
        let code = h.offer();
        let found = look(47909, None);
        let key = pair(*found.first().expect("found"), &code).unwrap();
        assert!(look(47909, Some(&random())).is_empty());
        assert_eq!(ask(look(47909, Some(&key))[0], &key, "hi").unwrap(), "got hi");
        println!("found on the network");
    }
    #[test]
    fn five_wrong_codes_end_the_offer() {
        let (h, at, _rx) = host(47902);
        assert!(pair(at, "123456").is_err());
        let code = h.offer();
        let wrong = if code == "000000" { "000001" } else { "000000" };
        for _ in 0..5 {
            assert_eq!(pair(at, wrong).unwrap_err(), "wrong code");
        }
        assert!(pair(at, &code).is_err());
        assert_eq!(pair(at, &h.offer()).map(|_| ()), Ok(()));
        h.offer();
        h.stop_offer();
        assert!(h.0.lock().unwrap().code().is_none());
    }
    /// Someone in the middle who records or changes what is sent learns nothing and breaks the exchange.
    #[test]
    fn a_changed_or_repeated_message_is_refused() {
        let (h, at, _rx) = host(47903);
        let key = pair(at, &h.offer()).unwrap();
        let middle = TcpListener::bind(("127.0.0.1", 47904)).unwrap();
        let (tx, rx) = channel();
        std::thread::spawn(move || {
            for change in [false, true] {
                let mut a = middle.accept().unwrap().0;
                let mut b = TcpStream::connect(at).unwrap();
                let mut all = vec![0; 21];
                a.read_exact(&mut all).unwrap();
                b.write_all(&all).unwrap();
                for step in 0.. {
                    let (from, to) = if step == 1 || step > 3 { (&mut b, &mut a) } else { (&mut a, &mut b) };
                    let Ok(mut m) = take(from, 100_000) else { break };
                    if change && step == 3 {
                        m[0] ^= 1;
                    }
                    if step != 1 && step < 4 {
                        all.extend((m.len() as u32).to_be_bytes());
                        all.extend(&m);
                    }
                    if put(to, &m).is_err() || step == 5 { break }
                }
                tx.send(all).unwrap();
            }
        });
        let via = SocketAddr::from(([127, 0, 0, 1], 47904));
        assert_eq!(ask(via, &key, "my private plans").unwrap(), "got my private plans");
        let seen = rx.recv().unwrap();
        assert!(!seen.windows(7).any(|w| w == b"private"));
        // Sent again word for word, it gets no answer.
        let mut s = TcpStream::connect(at).unwrap();
        s.write_all(&seen).unwrap();
        s.shutdown(std::net::Shutdown::Write).unwrap();
        let mut back = Vec::new();
        let _ = s.read_to_end(&mut back);
        assert!(back.len() < 100, "only the opening step is answered, not {} bytes", back.len());
        assert!(ask(via, &key, "my private plans").is_err());
    }
    #[test]
    fn only_the_home_network_counts() {
        for (ip, ok) in [("192.168.1.7", true), ("10.0.2.2", true), ("172.20.0.4", true), ("127.0.0.1", true), ("8.8.8.8", false), ("172.40.0.1", false), ("2001:db8::1", false)] {
            assert_eq!(is_local(ip.parse().unwrap()), ok, "{ip}");
        }
        assert!(ask("8.8.8.8:47823".parse().unwrap(), &[0; 32], "x").is_err());
    }
}
