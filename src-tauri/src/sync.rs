use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use uuid::Uuid;

pub const VOICE_SYNC_DIR: &str = ".voice";

/// Compatible with PaulWoitaschek/Voice Android `core/foldersync/SyncFile.kt`.
/// Each device writes `.voice/sync-<deviceId>.json` and reads every `sync-*.json`
/// inside the library folder so cloud sync tools (Google Drive, Syncthing, OneDrive)
/// never produce file-conflict duplicates.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SyncFile {
    #[serde(default)]
    pub books: HashMap<String, SyncedBook>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncedBook {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<SyncedPlace>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<SyncedText>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<SyncedText>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub series: Option<SyncedText>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part: Option<SyncedText>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hidden: Option<SyncedFlag>,
    #[serde(default)]
    pub bookmarks: HashMap<String, SyncedBookmark>,
    #[serde(default)]
    pub deleted_bookmarks: HashMap<String, u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncedPlace {
    pub file: usize,
    pub position: u64,
    pub played_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>, // "CURRENT" | "NOT_STARTED" | "FINISHED"
    #[serde(default)]
    pub speed: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncedText {
    pub value: Option<String>,
    pub changed_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncedFlag {
    pub value: bool,
    pub changed_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncedBookmark {
    pub file: usize,
    pub time: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default = "default_note_kind")]
    pub kind: String, // "Note" | "Favorite" | "Quote" | "Revisit"
    pub added_at: u64,
    pub changed_at: u64,
}

fn default_note_kind() -> String {
    "Note".to_string()
}

/// Computes the exact Voice Android `FileFingerprint.syncKey()` SHA-256 hex digest:
/// `SHA-256(concat("${fileName}/${fileSize}\n"))`.
pub fn compute_sync_key(fingerprints: &[(String, u64)]) -> Option<String> {
    if fingerprints.is_empty() || fingerprints.iter().any(|(_, sz)| *sz == 0) {
        return None;
    }
    let mut text = String::new();
    for (name, size) in fingerprints {
        text.push_str(name);
        text.push('/');
        text.push_str(&size.to_string());
        text.push('\n');
    }
    let digest = Sha256::digest(text.as_bytes());
    let mut hex = String::with_capacity(64);
    for b in digest {
        hex.push_str(&format!("{:02x}", b));
    }
    Some(hex)
}

pub fn load_or_create_device_id(app_data_dir: &Path) -> String {
    let file = app_data_dir.join("device-id.txt");
    if let Ok(existing) = fs::read_to_string(&file) {
        let trimmed = existing.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    let id = Uuid::new_v4().to_string();
    let _ = fs::create_dir_all(app_data_dir);
    let _ = fs::write(&file, &id);
    id
}

pub fn own_sync_filename(device_id: &str) -> String {
    format!("sync-{}.json", device_id)
}

pub fn parse_sync_file(text: &str) -> Option<SyncFile> {
    serde_json::from_str::<SyncFile>(text).ok()
}

/// Reads every `.voice/sync-*.json` file inside a local library folder.
pub fn read_local_sync_files(folder: &Path) -> HashMap<String, SyncFile> {
    let mut map = HashMap::new();
    let voice_dir = folder.join(VOICE_SYNC_DIR);
    let Ok(rd) = fs::read_dir(&voice_dir) else {
        return map;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !(name.starts_with("sync-") && name.ends_with(".json")) {
            continue;
        }
        if let Ok(text) = fs::read_to_string(&path) {
            if let Some(parsed) = parse_sync_file(&text) {
                map.insert(name.to_string(), parsed);
            }
        }
    }
    map
}

/// Atomically writes `.voice/sync-<deviceId>.json` inside a local library folder.
pub fn write_local_sync_file(folder: &Path, device_id: &str, file: &SyncFile) -> Result<(), String> {
    if !folder.exists() {
        return Err("Folder does not exist".to_string());
    }
    let voice_dir = folder.join(VOICE_SYNC_DIR);
    fs::create_dir_all(&voice_dir).map_err(|e| e.to_string())?;
    let target = voice_dir.join(own_sync_filename(device_id));
    let tmp = voice_dir.join(format!(".{}.tmp", own_sync_filename(device_id)));
    let json = serde_json::to_string_pretty(file).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &target).or_else(|_| fs::copy(&tmp, &target).map(|_| ())).map_err(|e| e.to_string())?;
    let _ = fs::remove_file(&tmp);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_key_matches_voice_android_sha256_format() {
        let key = compute_sync_key(&[("chapter1.mp3".to_string(), 12345)]).unwrap();
        assert_eq!(key.len(), 64);
        let expected: String = Sha256::digest(b"chapter1.mp3/12345\n")
            .iter()
            .map(|b| format!("{:02x}", b))
            .collect();
        assert_eq!(key, expected);

        let multi = compute_sync_key(&[
            ("01.mp3".to_string(), 100),
            ("02.mp3".to_string(), 200),
        ])
        .unwrap();
        let expected_multi: String = Sha256::digest(b"01.mp3/100\n02.mp3/200\n")
            .iter()
            .map(|b| format!("{:02x}", b))
            .collect();
        assert_eq!(multi, expected_multi);
    }

    #[test]
    fn sync_key_rejects_empty_or_zero_size() {
        assert_eq!(compute_sync_key(&[]), None);
        assert_eq!(compute_sync_key(&[("book.m4b".to_string(), 0)]), None);
    }

    #[test]
    fn sync_file_parses_voice_android_json() {
        let raw = r#"{
          "books": {
            "abc123": {
              "place": { "file": 2, "position": 90500, "playedAt": 1730000000000, "status": "CURRENT", "speed": 1.25 },
              "bookmarks": {
                "bm-1": { "file": 2, "time": 90000, "title": "Great line", "kind": "Quote", "addedAt": 1730000000000, "changedAt": 1730000001000 }
              },
              "deletedBookmarks": { "bm-old": 1730000002000 }
            }
          }
        }"#;
        let parsed = parse_sync_file(raw).expect("should parse Voice Android SyncFile");
        let book = parsed.books.get("abc123").expect("book present");
        let place = book.place.as_ref().expect("place present");
        assert_eq!(place.file, 2);
        assert_eq!(place.position, 90500);
        assert_eq!(place.status.as_deref(), Some("CURRENT"));
        assert!((place.speed - 1.25).abs() < 0.001);
        assert_eq!(book.bookmarks.get("bm-1").unwrap().kind, "Quote");
        assert_eq!(book.deleted_bookmarks.get("bm-old"), Some(&1730000002000));
    }
}
