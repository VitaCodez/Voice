use crate::engine::{
    self, BookCategory, SyncBookmarkDecision, SyncPlace,
};
use crate::{now_ms, Book};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub book_id: String,
    pub position_ms: u64,
    pub title: String,
    pub kind: String,
    pub created_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub changed_at: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncAllReq {
    pub books: Vec<Book>,
    pub bookmarks: Vec<Bookmark>,
    #[serde(default)]
    pub deleted_bookmarks: HashMap<String, u64>,
    #[serde(default)]
    pub folders: Vec<String>,
    #[serde(default = "default_true")]
    pub folder_sync_enabled: bool,
    #[serde(default)]
    pub gdrive_folder_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncAllRes {
    pub books: Vec<Book>,
    pub bookmarks: Vec<Bookmark>,
    pub deleted_bookmarks: HashMap<String, u64>,
    pub updated_books_count: usize,
    pub updated_bookmarks_count: usize,
}

fn default_true() -> bool {
    true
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
    fs::rename(&tmp, &target)
        .or_else(|_| fs::copy(&tmp, &target).map(|_| ()))
        .map_err(|e| e.to_string())?;
    let _ = fs::remove_file(&tmp);
    Ok(())
}

// ============================================================================
// Native Rust Cross-Device LWW Sync Merge & Serialization
// ============================================================================

fn global_pos_to_file_pos(book: &Book, global_pos_ms: u64) -> (usize, u64) {
    let clamped = engine::clamp_pos(global_pos_ms, book.duration_ms);
    let ch_pos = engine::chapter_at_pos(&book.chapters, clamped);
    let Some(ch) = book.chapters.get(ch_pos.index) else {
        return (0, clamped);
    };
    (ch.file_index, ch.file_offset_ms.saturating_add(ch_pos.local_ms))
}

fn file_pos_to_global_pos(book: &Book, file_index: usize, pos_in_file_ms: u64) -> u64 {
    let ch = book
        .chapters
        .iter()
        .find(|c| c.file_index == file_index)
        .or_else(|| book.chapters.get(file_index))
        .or_else(|| book.chapters.first());
    let Some(ch) = ch else {
        return engine::clamp_pos(pos_in_file_ms, book.duration_ms);
    };
    let same_file_count = book
        .chapters
        .iter()
        .filter(|c| c.file_index == file_index)
        .count();
    if same_file_count > 1 {
        engine::clamp_pos(pos_in_file_ms, book.duration_ms)
    } else {
        engine::clamp_pos(ch.start_ms.saturating_add(pos_in_file_ms), book.duration_ms)
    }
}

fn category_to_wire(pos_ms: u64, duration_ms: u64) -> String {
    match engine::classify_category(pos_ms, duration_ms) {
        BookCategory::Finished => "FINISHED".to_string(),
        BookCategory::Current => "CURRENT".to_string(),
        BookCategory::NotStarted => "NOT_STARTED".to_string(),
    }
}

fn normalize_bookmark_kind(kind: &str) -> String {
    match kind {
        "Favorite" | "Quote" | "Revisit" => kind.to_string(),
        _ => "Note".to_string(),
    }
}

pub fn build_own_sync_file<F>(
    books: &[Book],
    bookmarks: &[Bookmark],
    deleted_bookmarks: &HashMap<String, u64>,
    previous_own: Option<&SyncFile>,
    folder_matcher: F,
) -> SyncFile
where
    F: Fn(&Book) -> bool,
{
    let mut out_books = previous_own
        .map(|sf| sf.books.clone())
        .unwrap_or_default();
    let ts_now = now_ms();

    for book in books {
        let Some(ref sync_key) = book.sync_key else {
            continue;
        };
        if !folder_matcher(book) {
            continue;
        }

        let mut bm_map = HashMap::new();
        for bm in bookmarks.iter().filter(|b| b.book_id == book.id) {
            let (file, pos) = global_pos_to_file_pos(book, bm.position_ms);
            bm_map.insert(
                bm.id.clone(),
                SyncedBookmark {
                    file,
                    time: pos,
                    title: Some(bm.title.clone()),
                    kind: normalize_bookmark_kind(&bm.kind),
                    added_at: bm.created_at,
                    changed_at: bm.changed_at.unwrap_or(bm.created_at),
                },
            );
        }

        let prev_book = previous_own.and_then(|sf| sf.books.get(sync_key));
        let mut del_map = prev_book
            .map(|pb| pb.deleted_bookmarks.clone())
            .unwrap_or_default();
        for (id, &ts) in deleted_bookmarks {
            if !bm_map.contains_key(id) {
                let entry = del_map.entry(id.clone()).or_insert(0);
                if ts > *entry {
                    *entry = ts;
                }
            }
        }

        let (file, pos) = global_pos_to_file_pos(book, book.position_ms);
        let has_progress = book.last_played_at > 0 || book.position_ms > 0;
        let place = if has_progress {
            Some(SyncedPlace {
                file,
                position: pos,
                played_at: if book.last_played_at > 0 {
                    book.last_played_at
                } else {
                    ts_now
                },
                status: Some(category_to_wire(book.position_ms, book.duration_ms)),
                speed: if (book.playback_speed - 1.0).abs() > 0.01 {
                    book.playback_speed as f32
                } else {
                    0.0
                },
            })
        } else {
            prev_book.and_then(|pb| pb.place.clone())
        };

        let hidden = if book.hidden {
            Some(SyncedFlag {
                value: true,
                changed_at: ts_now,
            })
        } else {
            prev_book.and_then(|pb| pb.hidden.clone())
        };

        let synced = SyncedBook {
            place,
            name: prev_book.and_then(|pb| pb.name.clone()),
            author: prev_book.and_then(|pb| pb.author.clone()),
            series: prev_book.and_then(|pb| pb.series.clone()),
            part: prev_book.and_then(|pb| pb.part.clone()),
            hidden,
            bookmarks: bm_map,
            deleted_bookmarks: del_map,
        };

        if synced.place.is_some()
            || !synced.bookmarks.is_empty()
            || !synced.deleted_bookmarks.is_empty()
            || synced.hidden.is_some()
        {
            out_books.insert(sync_key.clone(), synced);
        }
    }

    SyncFile { books: out_books }
}

pub fn merge_remote_sync_files<F>(
    books: &mut [Book],
    bookmarks: &mut Vec<Bookmark>,
    deleted_bookmarks: &mut HashMap<String, u64>,
    all_device_files: &HashMap<String, SyncFile>,
    own_filename: &str,
    folder_matcher: F,
) -> (usize, usize)
where
    F: Fn(&Book) -> bool,
{
    let remote_files: Vec<&SyncFile> = all_device_files
        .iter()
        .filter(|(fname, _)| fname.as_str() != own_filename)
        .map(|(_, sf)| sf)
        .collect();
    if remote_files.is_empty() {
        return (0, 0);
    }

    let mut updated_books_count = 0usize;
    let mut updated_bookmarks_count = 0usize;
    let ts_now = now_ms();

    for book in books.iter_mut() {
        let Some(ref sync_key) = book.sync_key else {
            continue;
        };
        if !folder_matcher(book) {
            continue;
        }

        let remote_entries: Vec<&SyncedBook> = remote_files
            .iter()
            .filter_map(|rf| rf.books.get(sync_key))
            .collect();
        if remote_entries.is_empty() {
            continue;
        }

        // 1. Merge playback position across this device + all remote devices (LWW)
        let (local_file, local_pos) = global_pos_to_file_pos(book, book.position_ms);
        let mut candidates = vec![SyncPlace {
            file_idx: local_file,
            pos_ms: local_pos,
            played_at: book.last_played_at,
        }];
        for entry in &remote_entries {
            if let Some(ref p) = entry.place {
                if p.played_at > 0 {
                    candidates.push(SyncPlace {
                        file_idx: p.file,
                        pos_ms: p.position,
                        played_at: p.played_at,
                    });
                }
            }
        }

        if let Some(winner) = engine::merge_sync_places(&candidates) {
            if winner.played_at > book.last_played_at {
                let winning_remote = remote_entries.iter().find(|e| {
                    e.place
                        .as_ref()
                        .map(|p| p.played_at == winner.played_at)
                        .unwrap_or(false)
                });
                let mut next_global = file_pos_to_global_pos(book, winner.file_idx, winner.pos_ms);
                if let Some(status) = winning_remote
                    .and_then(|e| e.place.as_ref())
                    .and_then(|p| p.status.as_deref())
                {
                    if status == "FINISHED" {
                        next_global = book.duration_ms;
                    } else if status == "NOT_STARTED" {
                        next_global = 0;
                    }
                }
                let clamped = engine::clamp_sync_place(
                    SyncPlace {
                        file_idx: winner.file_idx,
                        pos_ms: next_global,
                        played_at: winner.played_at,
                    },
                    book.duration_ms,
                );
                book.position_ms = clamped.pos_ms;
                book.last_played_at = clamped.played_at;
                if let Some(spd) = winning_remote.and_then(|e| e.place.as_ref()).map(|p| p.speed) {
                    if (0.5..=3.5).contains(&spd) {
                        book.playback_speed = engine::clamp_speed(spd as f64);
                    }
                }
                updated_books_count += 1;
            }
        }

        // 2. Merge custom metadata (title / author / series)
        for remote in &remote_entries {
            if let Some(ref name) = remote.name {
                if let Some(ref val) = name.value {
                    if name.changed_at > book.added_at && val != &book.title {
                        book.title = val.clone();
                    }
                }
            }
            if let Some(ref author) = remote.author {
                if let Some(ref val) = author.value {
                    if author.changed_at > book.added_at && book.author.as_deref() != Some(val) {
                        book.author = Some(val.clone());
                    }
                }
            }
            if let Some(ref series) = remote.series {
                if let Some(ref val) = series.value {
                    if series.changed_at > book.added_at && book.series.as_deref() != Some(val) {
                        book.series = Some(val.clone());
                    }
                }
            }
        }

        // 3. Merge bookmarks & tombstones using LWW conflict resolution
        let mut all_bm_ids: HashSet<String> = HashSet::new();
        let mut local_ts_by_id: HashMap<String, u64> = HashMap::new();
        for bm in bookmarks.iter().filter(|b| b.book_id == book.id) {
            all_bm_ids.insert(bm.id.clone());
            local_ts_by_id.insert(bm.id.clone(), bm.changed_at.unwrap_or(bm.created_at));
        }
        for remote in &remote_entries {
            for id in remote.bookmarks.keys() {
                all_bm_ids.insert(id.clone());
            }
            for id in remote.deleted_bookmarks.keys() {
                all_bm_ids.insert(id.clone());
            }
        }

        for bm_id in all_bm_ids {
            let local_ts = local_ts_by_id.get(&bm_id).copied().unwrap_or(0);
            let mut best_remote: Option<&SyncedBookmark> = None;
            let mut best_remote_ts = 0u64;
            let mut best_deleted_ts = deleted_bookmarks.get(&bm_id).copied().unwrap_or(0);

            for remote in &remote_entries {
                if let Some(rbm) = remote.bookmarks.get(&bm_id) {
                    if rbm.changed_at > best_remote_ts {
                        best_remote_ts = rbm.changed_at;
                        best_remote = Some(rbm);
                    }
                }
                if let Some(&del_ts) = remote.deleted_bookmarks.get(&bm_id) {
                    if del_ts > best_deleted_ts {
                        best_deleted_ts = del_ts;
                    }
                }
            }

            match engine::resolve_bookmark_conflict(local_ts, best_remote_ts, best_deleted_ts) {
                SyncBookmarkDecision::Tombstoned => {
                    deleted_bookmarks.insert(bm_id.clone(), best_deleted_ts);
                    let before = bookmarks.len();
                    bookmarks.retain(|b| b.id != bm_id);
                    if bookmarks.len() < before {
                        updated_bookmarks_count += 1;
                    }
                }
                SyncBookmarkDecision::TakeRemote => {
                    if let Some(rbm) = best_remote {
                        deleted_bookmarks.remove(&bm_id);
                        let global_pos = file_pos_to_global_pos(book, rbm.file, rbm.time);
                        let imported = Bookmark {
                            id: bm_id.clone(),
                            book_id: book.id.clone(),
                            position_ms: engine::clamp_pos(global_pos, book.duration_ms),
                            title: rbm
                                .title
                                .as_deref()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("Bookmark")
                                .to_string(),
                            kind: normalize_bookmark_kind(&rbm.kind),
                            created_at: if rbm.added_at > 0 { rbm.added_at } else { ts_now },
                            changed_at: Some(if rbm.changed_at > 0 {
                                rbm.changed_at
                            } else {
                                ts_now
                            }),
                        };
                        if let Some(existing) = bookmarks.iter_mut().find(|b| b.id == bm_id) {
                            *existing = imported;
                        } else {
                            bookmarks.push(imported);
                        }
                        updated_bookmarks_count += 1;
                    }
                }
                SyncBookmarkDecision::KeepLocal => {}
            }
        }
    }

    (updated_books_count, updated_bookmarks_count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Chapter;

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

    #[test]
    fn native_rust_merge_updates_position_speed_and_bookmarks() {
        let mut books = vec![Book {
            id: "b1".into(),
            sync_key: Some("k1".into()),
            title: "Test Book".into(),
            author: None,
            series: None,
            cover_url: None,
            cover_seed: None,
            duration_ms: 120_000,
            position_ms: 5_000,
            playback_speed: 1.0,
            skip_silence: false,
            gain_db: 0,
            chapters: vec![
                Chapter {
                    id: "c0".into(),
                    name: "Ch 1".into(),
                    start_ms: 0,
                    duration_ms: 60_000,
                    file_url: "u0".into(),
                    file_offset_ms: 0,
                    file_index: 0,
                    remote_file_id: None,
                },
                Chapter {
                    id: "c1".into(),
                    name: "Ch 2".into(),
                    start_ms: 60_000,
                    duration_ms: 60_000,
                    file_url: "u1".into(),
                    file_offset_ms: 0,
                    file_index: 1,
                    remote_file_id: None,
                },
            ],
            source: "local".into(),
            folder_path: Some("/books".into()),
            file_path: None,
            added_at: 100,
            last_played_at: 1000,
            hidden: false,
            downloaded: Some(true),
        }];
        let mut bookmarks = vec![Bookmark {
            id: "bm-del".into(),
            book_id: "b1".into(),
            position_ms: 2000,
            title: "To delete".into(),
            kind: "Note".into(),
            created_at: 500,
            changed_at: Some(500),
        }];
        let mut deleted = HashMap::new();

        let mut remote_bms = HashMap::new();
        remote_bms.insert(
            "bm-new".to_string(),
            SyncedBookmark {
                file: 1,
                time: 12_000,
                title: Some("From phone".into()),
                kind: "Favorite".into(),
                added_at: 2000,
                changed_at: 2000,
            },
        );
        let mut remote_del = HashMap::new();
        remote_del.insert("bm-del".to_string(), 3000u64);

        let mut remote_books = HashMap::new();
        remote_books.insert(
            "k1".to_string(),
            SyncedBook {
                place: Some(SyncedPlace {
                    file: 1,
                    position: 15_000,
                    played_at: 5000,
                    status: Some("CURRENT".into()),
                    speed: 1.5,
                }),
                bookmarks: remote_bms,
                deleted_bookmarks: remote_del,
                ..Default::default()
            },
        );
        let mut all_files = HashMap::new();
        all_files.insert("sync-phone.json".into(), SyncFile { books: remote_books });

        let (b_upd, bm_upd) = merge_remote_sync_files(
            &mut books,
            &mut bookmarks,
            &mut deleted,
            &all_files,
            "sync-pc.json",
            |b| b.folder_path.as_deref() == Some("/books"),
        );

        assert_eq!(b_upd, 1);
        assert_eq!(bm_upd, 2);
        assert_eq!(books[0].position_ms, 75_000);
        assert!((books[0].playback_speed - 1.5).abs() < 0.01);
        assert_eq!(bookmarks.len(), 1);
        assert_eq!(bookmarks[0].id, "bm-new");
        assert_eq!(bookmarks[0].position_ms, 72_000);
        assert_eq!(deleted.get("bm-del"), Some(&3000));
    }
}
