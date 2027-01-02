//! What src/background.ts may ask for while the phone app is closed. There is no window then, so scripts/Background.kt calls this directly.
use crate::{db, relay::{self, Secret}};
use serde::{Deserialize, Serialize};
use serde_json::Value;

fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn give(v: impl Serialize) -> Result<String, String> {
    serde_json::to_string(&v).map_err(say)
}
/// Answers one call, given and returned as JSON. Only the few commands this needs are here.
pub fn call(db: &db::Db, server: &str, command: &str, args: &str) -> Result<String, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Args {
        #[serde(default)]
        statements: Vec<db::Statement>,
        #[serde(default)]
        sql: String,
        #[serde(default)]
        args: Vec<Value>,
        #[serde(default)]
        code: String,
        #[serde(default)]
        after: u64,
        #[serde(default)]
        body: String,
        up_to: Option<u64>,
        #[serde(default)]
        at: u64,
        #[serde(default)]
        id: String,
        #[serde(default)]
        list: String,
    }
    let a: Args = serde_json::from_str(args).map_err(say)?;
    let secret = || Secret::read(&a.code).ok_or_else(|| "code".to_string());
    match command {
        "db_batch" => db::batch(db, &a.statements).and_then(give),
        "db_select" => db::select(db, &a.sql, &a.args).and_then(give),
        "relay_pull" => relay::pull(server, &secret()?, a.after).and_then(give),
        "relay_push" => relay::push(server, &secret()?, &a.body, a.up_to).and_then(give),
        "relay_remind" => relay::remind(server, &secret()?, a.at, &a.id, &a.list).and_then(give),
        _ => Err(format!("{command} isn't there while the app is closed")),
    }
}

/// `Background.call` in scripts/Background.kt. The answer starts with "+" when it worked and "-" when it didn't.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_planner_help_phone_Background_call<'a>(mut env: jni::JNIEnv<'a>, _: jni::objects::JObject<'a>, file: jni::objects::JString<'a>, command: jni::objects::JString<'a>, args: jni::objects::JString<'a>) -> jni::objects::JString<'a> {
    use std::{path::PathBuf, sync::Mutex};
    static OPEN: Mutex<Option<(PathBuf, db::Db)>> = Mutex::new(None);
    let mut text = |s: &jni::objects::JString| env.get_string(s).map(String::from).map_err(say);
    let answer = (|| {
        let (file, command, args) = (PathBuf::from(text(&file)?), text(&command)?, text(&args)?);
        let mut open = OPEN.lock().unwrap_or_else(|e| e.into_inner());
        if command == "close" {
            *open = None;
            return Ok(String::new());
        }
        if open.as_ref().is_none_or(|(f, _)| *f != file) {
            *open = Some((file.clone(), db::open_quietly(&file)?));
        }
        call(&open.as_ref().unwrap().1, relay::SERVER, &command, &args)
    })();
    let answer = answer.map_or_else(|e: String| format!("-{e}"), |a| format!("+{a}"));
    env.new_string(answer).unwrap_or_default()
}
