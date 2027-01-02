//! Test helper: the real link, driven by lines of text, so the checks can join two copies of the screen with it.
//! `wire background FILE SERVER COMMAND` acts as the phone app while it is closed.
//! `wire relay WHAT SERVER CODE ...` talks to a sync server.
//! `wire host PORT` acts as the phone. `wire pair|ask ADDRESS:PORT ...` acts as the PC.
use help_lib::{link::{ask, hex, pair, unhex, Host, Key, Phone}, relay::{self, Secret}};
use std::{
    io::{stdin, stdout, BufRead, Read, Write},
    sync::{mpsc::{channel, Receiver}, Mutex},
};

struct Lines(Mutex<Receiver<String>>);
fn out(line: &str) {
    let mut o = stdout().lock();
    writeln!(o, "{line}").and_then(|_| o.flush()).unwrap();
}
impl Phone for Lines {
    fn answer(&self, body: String) -> Result<String, String> {
        let from = self.0.lock().unwrap();
        out(&format!("ask {body}"));
        from.recv().map_err(|e| e.to_string())
    }
    fn paired(&self, key: Key) {
        out(&format!("paired {}", hex(&key)));
    }
}
fn finish(r: Result<String, String>) {
    match r {
        Ok(text) => out(&text),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1)
        }
    }
}
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    match a[0].as_str() {
        "host" => {
            let (tx, rx) = channel();
            let host = Host::start(a[1].parse().unwrap(), Lines(Mutex::new(rx))).unwrap();
            out("ready");
            for line in stdin().lock().lines().map_while(Result::ok) {
                match line.split_once(' ').unwrap_or((&line, "")) {
                    ("offer", _) => out(&format!("code {}", host.offer())),
                    ("stop", _) => host.stop_offer(),
                    ("keys", k) => host.set_keys(unhex(k).into_iter().collect()),
                    ("answer", body) => tx.send(body.into()).unwrap(),
                    _ => {}
                }
            }
        }
        "pair" => finish(pair(a[1].parse().unwrap(), &a[2]).map(|k| hex(&k))),
        "background" => {
            let db = help_lib::db::open_quietly(std::path::Path::new(&a[1])).unwrap();
            let mut args = String::new();
            stdin().read_to_string(&mut args).unwrap();
            finish(help_lib::background::call(&db, &a[2], &a[3], &args))
        }
        "relay" => {
            let server = &a[2];
            let secret = match a.get(3) { Some(c) => Secret::read(c), None => Some(Secret::new()) };
            let Some(secret) = secret else { return finish(Err("code".into())) };
            let n = |k: usize| a.get(k).and_then(|n| n.parse().ok());
            match a[1].as_str() {
                "code" => finish(Ok(secret.code())),
                "make" => finish(relay::make(server, &secret, &a[4]).map(|_| String::new())),
                "pull" => finish(relay::pull(server, &secret, n(4).unwrap()).map(|p| serde_json::to_string(&p).unwrap())),
                "push" => {
                    let mut body = String::new();
                    stdin().read_to_string(&mut body).unwrap();
                    finish(relay::push(server, &secret, &body, n(4)).map(|n| n.to_string()))
                }
                "discord" => finish(relay::discord(server, &secret, &a[4], a.get(5).map_or("", |h| h)).map(|_| String::new())),
                "remind" => {
                    let mut list = String::new();
                    stdin().read_to_string(&mut list).unwrap();
                    finish(relay::remind(server, &secret, n(4).unwrap(), &a[5], &list).map(|_| String::new()))
                }
                "erase" => finish(relay::erase(server, &secret).map(|_| String::new())),
                _ => relay::live(server, &secret, || false, |n| out(&n.map_or("down".into(), |n| n.to_string()))),
            }
        }
        _ => {
            let mut body = String::new();
            stdin().read_to_string(&mut body).unwrap();
            finish(ask(a[1].parse().unwrap(), &unhex(&a[2]).unwrap(), &body))
        }
    }
}
