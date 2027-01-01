//! The SQLite file. The screen sends statements here, and each batch is saved whole or not at all.
use rusqlite::{params_from_iter, types::Value as Sql, Connection};
use serde::Deserialize;
use serde_json::{Map, Number, Value as Json};
use std::{path::Path, sync::Mutex};

pub struct Db(pub Mutex<Connection>);

#[derive(Deserialize)]
pub struct Statement {
    sql: String,
    args: Vec<Json>,
}

pub fn open(file: &Path) -> rusqlite::Result<Db> {
    let c = Connection::open(file)?;
    // A finished save is on the disk, so a crash or power cut can't undo it.
    c.pragma_update(None, "journal_mode", "WAL")?;
    c.pragma_update(None, "synchronous", "FULL")?;
    Ok(Db(Mutex::new(c)))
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

pub fn batch(db: &Db, statements: &[Statement]) -> rusqlite::Result<()> {
    let mut c = db.0.lock().unwrap_or_else(|e| e.into_inner());
    let t = c.transaction()?;
    for s in statements {
        t.prepare_cached(&s.sql)?.execute(params_from_iter(s.args.iter().map(to_sql)))?;
    }
    t.commit()
}

pub fn select(db: &Db, sql: &str, args: &[Json]) -> rusqlite::Result<Vec<Map<String, Json>>> {
    let c = db.0.lock().unwrap_or_else(|e| e.into_inner());
    let mut st = c.prepare(sql)?;
    let names: Vec<String> = st.column_names().into_iter().map(String::from).collect();
    let rows = st.query_map(params_from_iter(args.iter().map(to_sql)), |r| {
        names.iter().enumerate().map(|(k, n)| Ok((n.clone(), to_json(r.get(k)?)))).collect()
    })?;
    rows.collect()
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
        let db = Db(Mutex::new(Connection::open_in_memory().unwrap()));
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
        let db = open(&folder.join("planner.db")).unwrap();
        batch(&db, &[one("CREATE TABLE t (n REAL)", json!([])), one("INSERT INTO t VALUES (1)", json!([]))]).unwrap();
        copy(&db, &folder.join("copies"), "before-sync").unwrap();
        batch(&db, &[one("INSERT INTO t VALUES (2)", json!([]))]).unwrap();
        let count = || select(&open(&folder.join("copies/before-sync.db")).unwrap(), "SELECT * FROM t", &[]).unwrap().len();
        assert_eq!(count(), 1);
        copy(&db, &folder.join("copies"), "before-sync").unwrap();
        assert_eq!(count(), 2);
        assert!(copy(&db, &folder, "../x").is_err());
        drop(db);
        let _ = std::fs::remove_dir_all(&folder);
    }

    #[test]
    fn saves_survive_reopening_and_a_failed_batch_changes_nothing() {
        let file = std::env::temp_dir().join(format!("help-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&file);
        let db = open(&file).unwrap();
        batch(&db, &[one("CREATE TABLE t (id TEXT PRIMARY KEY, n REAL, b INTEGER)", json!([])), one("INSERT INTO t VALUES (?, ?, ?)", json!(["é “a”", 1.5, 1]))]).unwrap();
        assert!(batch(&db, &[one("INSERT INTO t VALUES (?, ?, ?)", json!(["b", 2, null])), one("INSERT INTO nowhere VALUES (1)", json!([]))]).is_err());
        drop(db);
        let rows = select(&open(&file).unwrap(), "SELECT * FROM t WHERE n > ?", &[json!(1)]).unwrap();
        assert_eq!(json!(rows), json!([{ "id": "é “a”", "n": 1.5, "b": 1 }]));
        let _ = std::fs::remove_file(&file);
    }
}
