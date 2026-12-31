//! Test helper: the real link, driven by lines of text, so the checks can join two copies of the screen with it.
//! `wire host PORT` acts as the phone. `wire pair|ask ADDRESS:PORT ...` acts as the PC.
use help_lib::link::{ask, hex, pair, unhex, Host, Key, Phone};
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
        _ => {
            let mut body = String::new();
            stdin().read_to_string(&mut body).unwrap();
            finish(ask(a[1].parse().unwrap(), &unhex(&a[2]).unwrap(), &body))
        }
    }
}
