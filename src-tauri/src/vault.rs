//! The key that locks the planner file. It is made on the device and never leaves it. Windows itself locks the key to the person's Windows
//! account, and Android to the phone's own key store (scripts/Vault.kt), so a copied planner file can't be read anywhere else.
//! On other systems, which are only used for the checks, the key lies open beside the planner.
use chacha20poly1305::{aead::{Aead, KeyInit}, XChaCha20Poly1305};
use std::{fs, path::Path};

pub type Key = [u8; 32];
type Res<T> = Result<T, String>;
fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn random<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    getrandom::fill(&mut b).expect("the system has no randomness");
    b
}

/// The device's key. It is made the first time, and only used once it has been read back from the disk.
#[cfg(not(target_os = "android"))]
pub fn key(folder: &Path) -> Res<Key> {
    let file = folder.join("planner.key");
    let read = || -> Res<Key> { device::open(&fs::read(&file).map_err(say)?)?.try_into().map_err(|_| "the key is damaged".to_string()) };
    if file.exists() {
        return read();
    }
    let new: Key = random();
    write(&file, &device::lock(&new)?)?;
    (read()? == new).then_some(new).ok_or_else(|| "the key wasn't saved".into())
}

/// On Android, Vault.kt reads the key and hands it over before anything opens the planner.
#[cfg(target_os = "android")]
static KEY: std::sync::Mutex<Option<Key>> = std::sync::Mutex::new(None);
#[cfg(target_os = "android")]
pub fn key(_: &Path) -> Res<Key> {
    KEY.lock().unwrap_or_else(|e| e.into_inner()).ok_or_else(|| "the phone didn't give the key".into())
}
/// `Vault.give` in scripts/Vault.kt. Nothing means that the phone couldn't open the key.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_planner_help_phone_Vault_give<'a>(env: jni::JNIEnv<'a>, _: jni::objects::JObject<'a>, key: jni::objects::JByteArray<'a>) {
    let key = if key.is_null() { None } else { env.convert_byte_array(&key).ok().and_then(|k| k.try_into().ok()) };
    *KEY.lock().unwrap_or_else(|e| e.into_inner()) = key;
}

#[cfg(windows)]
mod device {
    use windows::{core::PCWSTR, Win32::{Foundation::{LocalFree, HLOCAL}, Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB}}};

    fn run(data: &[u8], what: impl Fn(&CRYPT_INTEGER_BLOB, &mut CRYPT_INTEGER_BLOB) -> windows::core::Result<()>) -> Result<Vec<u8>, String> {
        let from = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut to = CRYPT_INTEGER_BLOB::default();
        what(&from, &mut to).map_err(|e| e.to_string())?;
        // Windows made this piece of memory, so it is copied and given back.
        unsafe {
            let out = std::slice::from_raw_parts(to.pbData, to.cbData as usize).to_vec();
            LocalFree(Some(HLOCAL(to.pbData as *mut _)));
            Ok(out)
        }
    }
    pub fn lock(data: &[u8]) -> Result<Vec<u8>, String> {
        run(data, |from, to| unsafe { CryptProtectData(from, PCWSTR::null(), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, to) })
    }
    pub fn open(data: &[u8]) -> Result<Vec<u8>, String> {
        run(data, |from, to| unsafe { CryptUnprotectData(from, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, to) })
    }
}
#[cfg(not(any(windows, target_os = "android")))]
mod device {
    pub fn lock(data: &[u8]) -> Result<Vec<u8>, String> {
        Ok(data.to_vec())
    }
    pub fn open(data: &[u8]) -> Result<Vec<u8>, String> {
        Ok(data.to_vec())
    }
}

/// Written under another name first, and really on the disk before it takes the place of an older one.
pub fn write(file: &Path, data: &[u8]) -> Res<()> {
    use std::io::Write;
    let half = file.with_extension("half");
    let mut f = fs::File::create(&half).map_err(say)?;
    f.write_all(data).and_then(|_| f.sync_all()).map_err(say)?;
    drop(f);
    fs::rename(&half, file).map_err(say)
}

const MARK: &[u8] = b"help-locked-1\n";
/// Locks a backup that stays on this device.
pub fn lock(key: &Key, text: &str) -> Res<Vec<u8>> {
    let nonce: [u8; 24] = random();
    let body = XChaCha20Poly1305::new(&(*key).into()).encrypt(&nonce.into(), text.as_bytes()).map_err(say)?;
    Ok([MARK, &nonce, &body].concat())
}
/// Opens a locked backup. One from before backups were locked is given back as it is.
pub fn open(key: Res<Key>, data: Vec<u8>) -> Res<String> {
    let Some(rest) = data.strip_prefix(MARK) else { return String::from_utf8(data).map_err(say) };
    let (nonce, body) = rest.split_at_checked(24).ok_or("the backup is damaged")?;
    let nonce: [u8; 24] = nonce.try_into().unwrap();
    let text = XChaCha20Poly1305::new(&key?.into()).decrypt(&nonce.into(), body).map_err(say)?;
    String::from_utf8(text).map_err(say)
}
pub fn is_locked(data: &[u8]) -> bool {
    data.starts_with(MARK)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_stays_the_same_and_is_not_on_the_disk_as_it_is() {
        let folder = std::env::temp_dir().join(format!("help-key-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        let k = key(&folder).unwrap();
        assert_eq!(key(&folder).unwrap(), k);
        #[cfg(windows)]
        assert!(!fs::read(folder.join("planner.key")).unwrap().windows(32).any(|w| w == k));
        fs::write(folder.join("planner.key"), b"damaged").unwrap();
        assert!(key(&folder).is_err());
        let _ = fs::remove_dir_all(&folder);
    }

    #[test]
    fn a_backup_opens_only_with_its_key() {
        let locked = lock(&[1; 32], "é secret").unwrap();
        assert!(is_locked(&locked) && !String::from_utf8_lossy(&locked).contains("secret"));
        assert_eq!(open(Ok([1; 32]), locked.clone()).unwrap(), "é secret");
        assert!(open(Ok([2; 32]), locked).is_err());
        assert_eq!(open(Err("none".into()), b"{\"old\":1}".to_vec()).unwrap(), "{\"old\":1}");
    }
}
