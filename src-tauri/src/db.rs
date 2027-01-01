//! The SQLite file, locked with the device's key. The screen sends statements here, and each batch is saved whole or not at all.
use crate::vault::{self, Key};
use rusqlite::{params_from_iter, types::Value as Sql, Connection, ErrorCode};
use serde::Deserialize;
use serde_json::{Map, Number, Value as Json};
use std::{fs, io::Read, path::{Path, PathBuf}, sync::Mutex};

type Res<T> = Result<T, String>;
fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// The open planner, or why it couldn't be opened. The screen explains that, so the app itself always starts.
pub struct Db(pub Mutex<Res<Connection>>);

#[derive(Deserialize)]
pub struct Statement {
    sql: String,
    args: Vec<Json>,
}

/// How the message starts when the planner is there but this device can't unlock it.
pub const LOCKED: &str = "planner-locked";
const NAME: &str = "planner.db";

/// Opens the folder's planner. One from before planners were locked is locked first.
pub fn start(folder: &Path) -> Db {
    Db(Mutex::new(open_in(folder)))
}
fn open_in(folder: &Path) -> Res<Connection> {
    fs::create_dir_all(folder).map_err(say)?;
    let (file, key) = (folder.join(NAME), vault::key(folder));
    if let Ok(k) = &key {
        // The planner always opens, even if it can't be locked now, such as on a full disk. The next start tries again.
        let old = fs::read_dir(folder.join("copies")).into_iter().flatten().flatten().map(|f| f.path()).filter(|f| f.extension().is_some_and(|e| e == "db"));
        for f in [file.clone()].into_iter().chain(old) {
            if let Err(e) = lock(&f, k) {
                eprintln!("couldn't lock {}: {e}", f.display());
            }
        }
    }
    connect(&file, key)
}
/// For the phone app while it is closed. Locking a planner is left to the app itself, because nothing else may have the file open then.
pub fn open_quietly(file: &Path) -> Res<Db> {
    let key = vault::key(file.parent().unwrap_or(Path::new("")));
    if key.is_ok() && is_open(file) {
        return Err("the planner hasn't been locked yet".into());
    }
    Ok(Db(Mutex::new(Ok(connect(file, key)?))))
}

/// True for a planner that anyone can read.
fn is_open(file: &Path) -> bool {
    let mut start = [0; 16];
    fs::File::open(file).and_then(|mut f| f.read_exact(&mut start)).is_ok() && &start == b"SQLite format 3\0"
}
fn unlock(c: &Connection, key: &Key) -> rusqlite::Result<()> {
    c.pragma_update(None, "key", hex(key))
}
fn hex(key: &Key) -> String {
    format!("x'{}'", key.iter().map(|b| format!("{b:02x}")).collect::<String>())
}
fn connect(file: &Path, key: Res<Key>) -> Res<Connection> {
    let open = is_open(file);
    let there = fs::metadata(file).is_ok_and(|m| m.len() > 0);
    let c = Connection::open(file).map_err(say)?;
    if !open {
        match &key {
            Ok(k) => unlock(&c, k).map_err(say)?,
            Err(e) if there => return Err(format!("{LOCKED}: {e}")),
            Err(_) => {}
        }
    }
    c.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(())).map_err(|e| {
        if e.sqlite_error_code() == Some(ErrorCode::NotADatabase) { format!("{LOCKED}: {e}") } else { say(e) }
    })?;
    // A finished save is on the disk, so a crash or power cut can't undo it.
    c.pragma_update(None, "journal_mode", "WAL").map_err(say)?;
    c.pragma_update(None, "synchronous", "FULL").map_err(say)?;
    Ok(c)
}

/// Replaces a readable planner with a locked one. The locked copy is checked first, and then takes the old one's place in a single step,
/// so after a crash there is always one whole planner.
fn lock(file: &Path, key: &Key) -> Res<()> {
    if !is_open(file) {
        return Ok(());
    }
    let half = file.with_extension("locking");
    let _ = fs::remove_file(&half);
    let c = Connection::open(file).map_err(say)?;
    // What is still in the side file goes into the main one, and the side file goes away.
    let mode: String = c.query_row("PRAGMA journal_mode = DELETE", [], |r| r.get(0)).map_err(say)?;
    if mode != "delete" {
        return Err("something else has it open".into());
    }
    c.execute("ATTACH ? AS locked KEY ?", [half.to_str().ok_or("a strange folder name")?, &hex(key)]).map_err(say)?;
    c.query_row("SELECT sqlcipher_export('locked')", [], |_| Ok(())).map_err(say)?;
    c.execute("DETACH locked", []).map_err(say)?;
    let new = Connection::open(&half).map_err(say)?;
    unlock(&new, key).map_err(say)?;
    let fine: String = new.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(say)?;
    if is_open(&half) || fine != "ok" || contents(&new)? != contents(&c)? {
        drop(new);
        let _ = fs::remove_file(&half);
        return Err("the locked copy isn't the same".into());
    }
    new.close().map_err(|(_, e)| say(e))?;
    c.close().map_err(|(_, e)| say(e))?;
    fs::OpenOptions::new().write(true).open(&half).and_then(|f| f.sync_all()).map_err(say)?;
    fs::rename(&half, file).map_err(say)
}
/// Every row of every table, as one fingerprint for each table.
fn contents(c: &Connection) -> Res<Vec<(String, usize, Vec<u8>)>> {
    use sha2::{Digest, Sha256};
    let read = || -> rusqlite::Result<Vec<(String, usize, Vec<u8>)>> {
        let tables = c.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")?.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
        tables.into_iter().map(|t| {
            let mut st = c.prepare(&format!("SELECT * FROM \"{t}\" ORDER BY rowid"))?;
            let (wide, mut rows, mut n, mut sum) = (st.column_count(), st.query([])?, 0, Sha256::new());
            while let Some(r) = rows.next()? {
                n += 1;
                for k in 0..wide {
                    sum.update(format!("{:?}\u{1}", r.get::<_, Sql>(k)?));
                }
            }
            Ok((t, n, sum.finalize().to_vec()))
        }).collect()
    };
    read().map_err(say)
}

/// Puts a planner that can't be unlocked away in a folder of its own, with its key and backups. Nothing is deleted.
pub fn set_aside(db: &Db, folder: &Path) -> Res<PathBuf> {
    let mut c = db.0.lock().unwrap_or_else(|e| e.into_inner());
    if !matches!(&*c, Err(e) if e.starts_with(LOCKED)) {
        return Err("the planner isn't locked".into());
    }
    let to = (1..).map(|n| folder.join(format!("locked-planner-{n}"))).find(|p| !p.exists()).unwrap();
    fs::create_dir_all(&to).map_err(say)?;
    for name in [NAME, "planner.db-wal", "planner.db-shm", "planner.key", "backups", "copies"] {
        if folder.join(name).exists() {
            fs::rename(folder.join(name), to.join(name)).map_err(say)?;
        }
    }
    *c = Err("the planner was put aside".into());
    Ok(to)
}
/// Opens the planner again after `set_aside`, which makes a new one.
pub fn restart(db: &Db, folder: &Path) -> Res<()> {
    let mut c = db.0.lock().unwrap_or_else(|e| e.into_inner());
    if c.is_err() {
        *c = open_in(folder);
    }
    c.as_ref().map(|_| ()).map_err(Clone::clone)
}

fn to_sql(v: &Json) -> Sql {
    match v {
        Json::Null => Sql::Null,
        Json::Bool(b) => Sql::Integer(*b as i64),
        Json::Number(n) => n.as_i64().map_or_else(|| Sql::Real(n.as_f64().unwrap_or(0.0)), Sql::Integer),
        Json::String(s) => Sql::Text(s.clone()),
        other => Sql::Text(other.to_string()),
    }
}
fn to_json(v: Sql) -> Json {
    match v {
        Sql::Null | Sql::Blob(_) => Json::Null,
        Sql::Integer(n) => n.into(),
        Sql::Real(n) => Number::from_f64(n).map_or(Json::Null, Json::Number),
        Sql::Text(s) => Json::String(s),
    }
}

pub fn batch(db: &Db, statements: &[Statement]) -> Res<()> {
    let mut c = db.0.lock().unwrap_or_else(|e| e.into_inner());
    let c = c.as_mut().map_err(|e| e.clone())?;
    let mut save = || {
        let t = c.transaction()?;
        for s in statements {
            t.prepare_cached(&s.sql)?.execute(params_from_iter(s.args.iter().map(to_sql)))?;
        }
        t.commit()
    };
    save().map_err(|e: rusqlite::Error| say(e))
}

pub fn select(db: &Db, sql: &str, args: &[Json]) -> Res<Vec<Map<String, Json>>> {
    let c = db.0.lock().unwrap_or_else(|e| e.into_inner());
    let c = c.as_ref().map_err(|e| e.clone())?;
    let mut st = c.prepare(sql).map_err(say)?;
    let names: Vec<String> = st.column_names().into_iter().map(String::from).collect();
    let rows = st.query_map(params_from_iter(args.iter().map(to_sql)), |r| {
        names.iter().enumerate().map(|(k, n)| Ok((n.clone(), to_json(r.get(k)?)))).collect()
    }).map_err(say)?;
    rows.collect::<rusqlite::Result<_>>().map_err(say)
}

/// The copy is written under another name first, so a crash never leaves half of one in place of a good one.
pub fn copy(db: &Db, folder: &Path, name: &str) -> Result<(), String> {
    if name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err("a copy can't have that name".into());
    }
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let (half, file) = (folder.join(format!("{name}.half")), folder.join(format!("{name}.db")));
    let _ = std::fs::remove_file(&half);
    let c = db.0.lock().unwrap_or_else(|e| e.into_inner());
    let c = c.as_ref().map_err(|e| e.clone())?;
    // The copy is locked with the same key.
    c.execute("VACUUM INTO ?", [half.to_str().ok_or("a strange folder name")?]).map_err(|e| e.to_string())?;
    std::fs::rename(&half, &file).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn one(sql: &str, args: Json) -> Statement {
        serde_json::from_value(json!({ "sql": sql, "args": args })).unwrap()
    }

    /// The screen adds columns to planners saved by older versions this way.
    #[test]
    fn a_missing_column_is_seen_and_added() {
        let db = Db(Mutex::new(Ok(Connection::open_in_memory().unwrap())));
        batch(&db, &[one("CREATE TABLE settings (id TEXT, name TEXT)", json!([])), one("INSERT INTO settings VALUES ('me', 'Sam')", json!([]))]).unwrap();
        let columns = || select(&db, "SELECT name FROM pragma_table_info('settings')", &[]).unwrap().len();
        assert_eq!(columns(), 2);
        batch(&db, &[one("ALTER TABLE settings ADD COLUMN \"photo\" TEXT", json!([]))]).unwrap();
        assert_eq!(columns(), 3);
        assert_eq!(select(&db, "SELECT name, photo FROM settings", &[]).unwrap()[0], json!({ "name": "Sam", "photo": null }).as_object().unwrap().clone());
    }

    #[test]
    fn a_copy_is_whole_and_replaces_the_last_one() {
        let folder = std::env::temp_dir().join(format!("help-copies-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        let db = start(&folder);
        batch(&db, &[one("CREATE TABLE t (n REAL)", json!([])), one("INSERT INTO t VALUES (1)", json!([]))]).unwrap();
        copy(&db, &folder.join("copies"), "before-sync").unwrap();
        batch(&db, &[one("INSERT INTO t VALUES (2)", json!([]))]).unwrap();
        let count = || select(&Db(Mutex::new(connect(&folder.join("copies/before-sync.db"), vault::key(&folder)))), "SELECT * FROM t", &[]).unwrap().len();
        assert_eq!(count(), 1);
        copy(&db, &folder.join("copies"), "before-sync").unwrap();
        assert_eq!(count(), 2);
        assert!(!is_open(&folder.join("copies/before-sync.db")));
        assert!(copy(&db, &folder, "../x").is_err());
        drop(db);
        let _ = std::fs::remove_dir_all(&folder);
    }

    fn folder(name: &str) -> PathBuf {
        let f = std::env::temp_dir().join(format!("help-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&f);
        fs::create_dir_all(f.join("copies")).unwrap();
        f
    }
    fn holds(folder: &Path, word: &str) -> bool {
        fn files(at: &Path) -> Vec<PathBuf> {
            fs::read_dir(at).unwrap().flatten().flat_map(|f| if f.path().is_dir() { files(&f.path()) } else { vec![f.path()] }).collect()
        }
        files(folder).iter().any(|f| fs::read(f).unwrap().windows(word.len()).any(|w| w == word.as_bytes()))
    }

    #[test]
    fn saves_survive_reopening_and_a_failed_batch_changes_nothing() {
        let f = folder("saves");
        let db = start(&f);
        batch(&db, &[one("CREATE TABLE t (id TEXT PRIMARY KEY, n REAL, b INTEGER)", json!([])), one("INSERT INTO t VALUES (?, ?, ?)", json!(["é “a”", 1.5, 1]))]).unwrap();
        assert!(batch(&db, &[one("INSERT INTO t VALUES (?, ?, ?)", json!(["b", 2, null])), one("INSERT INTO nowhere VALUES (1)", json!([]))]).is_err());
        drop(db);
        let rows = select(&start(&f), "SELECT * FROM t WHERE n > ?", &[json!(1)]).unwrap();
        assert_eq!(json!(rows), json!([{ "id": "é “a”", "n": 1.5, "b": 1 }]));
        let _ = fs::remove_dir_all(&f);
    }

    /// The step every planner from before 0.5.0 goes through once.
    #[test]
    fn an_older_planner_is_locked_with_everything_in_it() {
        let f = folder("older");
        let old = Connection::open(f.join(NAME)).unwrap();
        old.execute_batch("PRAGMA journal_mode = WAL; CREATE TABLE t (id TEXT PRIMARY KEY, n REAL, b INTEGER); CREATE INDEX i ON t (n);").unwrap();
        for k in 0..3000 {
            old.execute("INSERT INTO t VALUES (?, ?, ?)", (format!("private words {k}"), k as f64 / 3.0, (k % 2 == 0).then_some(k))).unwrap();
        }
        let before = contents(&old).unwrap();
        old.execute("VACUUM INTO ?", [f.join("copies/before-sync.db").to_str().unwrap()]).unwrap();
        // As after a crash: what was saved last is still in the side file.
        fs::create_dir_all(f.join("crash/copies")).unwrap();
        for n in [NAME, "planner.db-wal", "copies/before-sync.db"] {
            fs::copy(f.join(n), f.join("crash").join(n)).unwrap();
        }
        drop(old);
        for f in [f.join("crash"), f.clone()] {
            if f.join("crash").exists() {
                fs::remove_dir_all(f.join("crash")).unwrap();
            }
            assert!(holds(&f, "private words"));
            // Half a locked copy from a try that was cut off is no trouble.
            fs::write(f.join("planner.locking"), b"half").unwrap();
            let db = start(&f);
            assert_eq!(contents(db.0.lock().unwrap().as_ref().unwrap()).unwrap(), before);
            assert_eq!(select(&db, "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'i'", &[]).unwrap().len(), 1);
            batch(&db, &[one("INSERT INTO t VALUES ('more private words', 1, 1)", json!([]))]).unwrap();
            assert!(!holds(&f, "private words"), "something can still be read");
            drop(db);
            assert_eq!(select(&start(&f), "SELECT * FROM t", &[]).unwrap().len(), 3001);
            assert!(!f.join("planner.locking").exists());
            let copy = connect(&f.join("copies/before-sync.db"), vault::key(&f)).unwrap();
            assert_eq!(contents(&copy).unwrap(), before);
        }
        let _ = fs::remove_dir_all(&f);
    }

    #[test]
    fn without_its_key_a_planner_is_put_aside_and_nothing_is_lost() {
        let f = folder("lost");
        let db = start(&f);
        batch(&db, &[one("CREATE TABLE t (n REAL)", json!([])), one("INSERT INTO t VALUES (1)", json!([]))]).unwrap();
        assert!(set_aside(&db, &f).is_err(), "a planner that opens stays where it is");
        drop(db);
        let (key, whole) = (fs::read(f.join("planner.key")).unwrap(), fs::read(f.join(NAME)).unwrap());
        for wrong in [None, Some(b"damaged".as_slice())] {
            match wrong {
                None => fs::remove_file(f.join("planner.key")).unwrap(),
                Some(w) => fs::write(f.join("planner.key"), w).unwrap(),
            }
            let db = start(&f);
            assert!(select(&db, "SELECT * FROM t", &[]).unwrap_err().starts_with(LOCKED));
            assert!(batch(&db, &[one("DELETE FROM t", json!([]))]).is_err());
            assert_eq!(fs::read(f.join(NAME)).unwrap(), whole);
        }
        // With the key back, it opens again.
        fs::write(f.join("planner.key"), &key).unwrap();
        assert_eq!(select(&start(&f), "SELECT * FROM t", &[]).unwrap().len(), 1);
        fs::write(f.join("planner.key"), b"damaged").unwrap();
        let db = start(&f);
        let to = set_aside(&db, &f).unwrap();
        restart(&db, &f).unwrap();
        batch(&db, &[one("CREATE TABLE t (n REAL)", json!([]))]).unwrap();
        assert_eq!(fs::read(to.join(NAME)).unwrap(), whole);
        let _ = fs::remove_dir_all(&f);
    }
}
