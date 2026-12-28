mod audio_meta;
mod engine;
mod gdrive;
mod sync;

use engine::RgbColor;
use gdrive::{DriveFolderItem, GoogleDriveAuth};
use percent_encoding::{percent_decode_str, utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use sync::{
    build_own_sync_file, compute_sync_key, load_or_create_device_id, merge_remote_sync_files,
    own_sync_filename, read_local_sync_files, write_local_sync_file, SyncAllReq, SyncAllRes,
    SyncFile,
};
use tauri::http::{header, Response, StatusCode};
use tauri::window::Color;
use tauri::{AppHandle, Manager, Theme};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

pub const AUDIO_EXTS: &[&str] = &[
    "mp3", "m4b", "m4a", "ogg", "opus", "flac", "wav", "aac", "webm",
];
pub const COVER_NAMES: &[&str] = &[
    "cover.jpg",
    "cover.jpeg",
    "cover.png",
    "cover.webp",
    "folder.jpg",
    "folder.png",
    "front.jpg",
    "front.png",
];

// ============================================================================
// Domain Models (mirrors src/types.ts)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chapter {
    pub id: String,
    pub name: String,
    pub start_ms: u64,
    pub duration_ms: u64,
    pub file_url: String,
    pub file_offset_ms: u64,
    #[serde(default)]
    pub file_index: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remote_file_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sync_key: Option<String>,
    pub title: String,
    pub author: Option<String>,
    pub series: Option<String>,
    pub cover_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_seed: Option<RgbColor>,
    pub duration_ms: u64,
    pub position_ms: u64,
    pub playback_speed: f64,
    pub skip_silence: bool,
    pub gain_db: u32,
    pub chapters: Vec<Chapter>,
    pub source: String,
    pub folder_path: Option<String>,
    pub file_path: Option<String>,
    pub added_at: u64,
    pub last_played_at: u64,
    pub hidden: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub downloaded: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbsLoginReq {
    pub server_url: String,
    pub username: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AbsLoginRes {
    pub server_url: String,
    pub token: String,
    pub username: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbsFetchReq {
    pub server_url: String,
    pub token: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GDriveConnectReq {
    pub client_id: String,
    #[serde(default)]
    pub client_secret: String,
}

// ============================================================================
// Shared Helpers
// ============================================================================

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn fnv1a_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:016x}", hash)
}

pub fn encode_media_url(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let encoded = utf8_percent_encode(&raw, NON_ALPHANUMERIC).to_string();
    #[cfg(target_os = "windows")]
    {
        format!("http://voice-media.localhost/{}", encoded)
    }
    #[cfg(not(target_os = "windows"))]
    {
        format!("voice-media://localhost/{}", encoded)
    }
}

fn decode_media_path(uri_path: &str) -> Option<PathBuf> {
    let trimmed = uri_path.trim_start_matches('/');
    let decoded = percent_decode_str(trimmed).decode_utf8().ok()?;
    let p = PathBuf::from(decoded.as_ref());
    if p.exists() && p.is_file() {
        Some(p)
    } else {
        None
    }
}

pub fn is_audio_name(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn is_audio_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .map(is_audio_name)
        .unwrap_or(false)
}

pub fn clean_stem(path: &Path) -> String {
    path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .replace('_', " ")
        .trim()
        .to_string()
}

pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let mut ai = a.chars().peekable();
    let mut bi = b.chars().peekable();
    while ai.peek().is_some() && bi.peek().is_some() {
        let ac = *ai.peek().unwrap();
        let bc = *bi.peek().unwrap();
        if ac.is_ascii_digit() && bc.is_ascii_digit() {
            let mut an = String::new();
            while let Some(&c) = ai.peek() {
                if c.is_ascii_digit() {
                    an.push(c);
                    ai.next();
                } else {
                    break;
                }
            }
            let mut bn = String::new();
            while let Some(&c) = bi.peek() {
                if c.is_ascii_digit() {
                    bn.push(c);
                    bi.next();
                } else {
                    break;
                }
            }
            let av: u128 = an.parse().unwrap_or(0);
            let bv: u128 = bn.parse().unwrap_or(0);
            match av.cmp(&bv) {
                std::cmp::Ordering::Equal => {}
                ord => return ord,
            }
        } else {
            let al = ac.to_ascii_lowercase();
            let bl = bc.to_ascii_lowercase();
            ai.next();
            bi.next();
            match al.cmp(&bl) {
                std::cmp::Ordering::Equal => {}
                ord => return ord,
            }
        }
    }
    ai.count().cmp(&bi.count())
}

fn find_folder_cover(dir: &Path) -> Option<PathBuf> {
    let entries: Vec<PathBuf> = fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok().map(|x| x.path()))
        .filter(|p| p.is_file())
        .collect();

    for want in COVER_NAMES {
        if let Some(hit) = entries.iter().find(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.eq_ignore_ascii_case(want))
                .unwrap_or(false)
        }) {
            return Some(hit.clone());
        }
    }
    entries.into_iter().find(|p| {
        p.extension()
            .and_then(|e| e.to_str())
            .map(|e| matches!(e.to_ascii_lowercase().as_str(), "jpg" | "jpeg" | "png" | "webp"))
            .unwrap_or(false)
    })
}

fn build_single_file_book(file: &Path, folder_root: &Path, covers_dir: &Path) -> Book {
    let meta = audio_meta::probe_local_file(file);
    let duration_ms = if meta.duration_ms > 0 {
        meta.duration_ms.max(1000)
    } else {
        60_000
    };

    let title = meta.best_book_title(clean_stem(file));
    let author = meta.best_author();
    let series = meta.series.clone();
    let id = format!("local-{}", fnv1a_hex(&file.to_string_lossy()));
    let media_url = encode_media_url(file);

    let file_name = file.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
    let file_size = fs::metadata(file).map(|m| m.len()).unwrap_or(0);
    let sync_key = compute_sync_key(&[(file_name, file_size)]);

    let mut chapters = Vec::new();
    for (idx, ch) in meta.chapters.iter().enumerate() {
        let start_ms = ch.start_ms;
        let end_ms = ch.end_ms.max(start_ms + 500);
        chapters.push(Chapter {
            id: format!("{}-ch-{}", id, idx),
            name: ch.title.clone(),
            start_ms,
            duration_ms: end_ms.saturating_sub(start_ms).max(500),
            file_url: media_url.clone(),
            file_offset_ms: start_ms,
            file_index: 0,
            remote_file_id: None,
        });
    }

    if chapters.is_empty() {
        chapters.push(Chapter {
            id: format!("{}-ch-0", id),
            name: title.clone(),
            start_ms: 0,
            duration_ms,
            file_url: media_url,
            file_offset_ms: 0,
            file_index: 0,
            remote_file_id: None,
        });
    }

    let cover = meta
        .cover
        .as_ref()
        .and_then(|c| audio_meta::save_cover_bytes(c, &id, covers_dir))
        .or_else(|| file.parent().and_then(find_folder_cover));
    let cover_seed = cover
        .as_deref()
        .and_then(engine::extract_cover_seed_from_file);

    Book {
        id,
        sync_key,
        title,
        author,
        series,
        cover_url: cover.as_deref().map(encode_media_url),
        cover_seed,
        duration_ms,
        position_ms: 0,
        playback_speed: 1.0,
        skip_silence: false,
        gain_db: 0,
        chapters,
        source: "local".to_string(),
        folder_path: Some(folder_root.to_string_lossy().to_string()),
        file_path: Some(file.to_string_lossy().to_string()),
        added_at: now_ms(),
        last_played_at: 0,
        hidden: false,
        downloaded: Some(true),
    }
}

fn build_multi_file_book(
    dir: &Path,
    audio_files: &[PathBuf],
    folder_root: &Path,
    covers_dir: &Path,
) -> Book {
    let mut sorted = audio_files.to_vec();
    sorted.sort_by(|a, b| {
        let an = a.file_name().and_then(|s| s.to_str()).unwrap_or("");
        let bn = b.file_name().and_then(|s| s.to_str()).unwrap_or("");
        natural_cmp(an, bn)
    });

    let id = format!("local-{}", fnv1a_hex(&dir.to_string_lossy()));

    let probed: Vec<audio_meta::AudioFileMeta> = std::thread::scope(|s| {
        let handles: Vec<_> = sorted
            .iter()
            .map(|f| s.spawn(move || audio_meta::probe_local_file(f)))
            .collect();
        handles
            .into_iter()
            .map(|h| h.join().unwrap_or_default())
            .collect()
    });

    let mut book_title = dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Audiobook")
        .to_string();
    let mut author = None;
    let mut series = None;
    let mut chapters = Vec::with_capacity(sorted.len());
    let mut fingerprints = Vec::with_capacity(sorted.len());
    let mut cursor_ms: u64 = 0;

    for (i, (file, meta)) in sorted.iter().zip(probed.iter()).enumerate() {
        let fname = file.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
        let fsize = fs::metadata(file).map(|m| m.len()).unwrap_or(0);
        fingerprints.push((fname, fsize));

        if i == 0 {
            if let Some(ref alb) = meta.album {
                book_title = alb.clone();
            }
            author = meta.best_author();
            series = meta.series.clone();
        }

        let dur_ms = if meta.duration_ms > 0 {
            meta.duration_ms.max(1000)
        } else {
            60_000
        };
        let ch_name = meta.title.clone().unwrap_or_else(|| clean_stem(file));

        chapters.push(Chapter {
            id: format!("{}-ch-{}", id, i),
            name: ch_name,
            start_ms: cursor_ms,
            duration_ms: dur_ms,
            file_url: encode_media_url(file),
            file_offset_ms: 0,
            file_index: i,
            remote_file_id: None,
        });
        cursor_ms += dur_ms;
    }

    let sync_key = compute_sync_key(&fingerprints);
    let cover = find_folder_cover(dir).or_else(|| {
        probed
            .iter()
            .find_map(|m| m.cover.as_ref())
            .and_then(|c| audio_meta::save_cover_bytes(c, &id, covers_dir))
    });
    let cover_seed = cover
        .as_deref()
        .and_then(engine::extract_cover_seed_from_file);

    Book {
        id,
        sync_key,
        title: book_title,
        author,
        series,
        cover_url: cover.as_deref().map(encode_media_url),
        cover_seed,
        duration_ms: cursor_ms.max(1000),
        position_ms: 0,
        playback_speed: 1.0,
        skip_silence: false,
        gain_db: 0,
        chapters,
        source: "local".to_string(),
        folder_path: Some(folder_root.to_string_lossy().to_string()),
        file_path: Some(dir.to_string_lossy().to_string()),
        added_at: now_ms(),
        last_played_at: 0,
        hidden: false,
        downloaded: Some(true),
    }
}

enum ScanJob {
    Single(PathBuf),
    Multi(PathBuf, Vec<PathBuf>),
}

fn scan_directory_parallel(root_dir: &Path, covers_dir: &Path) -> Vec<Book> {
    let mut jobs = Vec::new();
    let mut queue = VecDeque::new();
    let mut visited = HashSet::new();
    queue.push_back(root_dir.to_path_buf());

    while let Some(dir) = queue.pop_front() {
        if !visited.insert(dir.clone()) {
            continue;
        }
        let Ok(rd) = fs::read_dir(&dir) else {
            continue;
        };

        let mut subdirs = Vec::new();
        let mut audio_files = Vec::new();
        for entry in rd.flatten() {
            let path = entry.path();
            let hidden = entry
                .file_name()
                .to_str()
                .map(|s| s.starts_with('.'))
                .unwrap_or(false);
            if hidden {
                continue;
            }
            if path.is_dir() {
                subdirs.push(path);
            } else if path.is_file() && is_audio_file(&path) {
                audio_files.push(path);
            }
        }

        if !audio_files.is_empty() {
            let all_m4b = audio_files.iter().all(|f| {
                f.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("m4b"))
                    .unwrap_or(false)
            });
            if dir == root_dir && (!subdirs.is_empty() || all_m4b) {
                audio_files.sort_by(|a, b| natural_cmp(&a.to_string_lossy(), &b.to_string_lossy()));
                for f in audio_files {
                    jobs.push(ScanJob::Single(f));
                }
            } else if audio_files.len() == 1 {
                jobs.push(ScanJob::Single(audio_files.remove(0)));
            } else {
                jobs.push(ScanJob::Multi(dir.clone(), audio_files));
            }
        }

        subdirs.sort_by(|a, b| natural_cmp(&a.to_string_lossy(), &b.to_string_lossy()));
        for sd in subdirs {
            queue.push_back(sd);
        }
    }

    std::thread::scope(|s| {
        let handles: Vec<_> = jobs
            .into_iter()
            .map(|job| {
                s.spawn(move || match job {
                    ScanJob::Single(f) => build_single_file_book(&f, root_dir, covers_dir),
                    ScanJob::Multi(d, fs) => build_multi_file_book(&d, &fs, root_dir, covers_dir),
                })
            })
            .collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    })
}

// ============================================================================
// HTTP 206 Byte-Range Media Protocol (Local Files + Google Drive Streaming!)
// ============================================================================

fn sniff_audio_mime(file: &mut File) -> &'static str {
    let mut header = [0u8; 16];
    let n = file.read(&mut header).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(0));
    if n >= 8 && &header[4..8] == b"ftyp" {
        return "audio/mp4";
    }
    if n >= 4 && &header[0..4] == b"fLaC" {
        return "audio/flac";
    }
    if n >= 4 && &header[0..4] == b"OggS" {
        return "audio/ogg";
    }
    if n >= 12 && &header[0..4] == b"RIFF" && &header[8..12] == b"WAVE" {
        return "audio/wav";
    }
    if n >= 3 && &header[0..3] == b"ID3" {
        return "audio/mpeg";
    }
    if n >= 2 && header[0] == 0xFF && (header[1] & 0xE0) == 0xE0 {
        return "audio/mpeg";
    }
    "audio/mpeg"
}

pub fn serve_local_file(file_path: &Path, range_header: Option<&str>) -> Response<Vec<u8>> {
    let Ok(mut file) = File::open(file_path) else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(b"Unreadable".to_vec())
            .unwrap();
    };

    let total = file.metadata().map(|m| m.len()).unwrap_or(0);
    let mime = match file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .as_deref()
    {
        Some("m4b") | Some("m4a") => "audio/mp4".to_string(),
        Some("mp3") => "audio/mpeg".to_string(),
        Some("ogg") => "audio/ogg".to_string(),
        Some("opus") => "audio/opus".to_string(),
        Some("flac") => "audio/flac".to_string(),
        Some("wav") => "audio/wav".to_string(),
        Some("aac") => "audio/aac".to_string(),
        Some("webp") => "image/webp".to_string(),
        Some(_) => mime_guess::from_path(file_path)
            .first_or_octet_stream()
            .to_string(),
        None => sniff_audio_mime(&mut file).to_string(),
    };

    if let Some(range_val) = range_header {
        if let Some(spec) = range_val.strip_prefix("bytes=") {
            let mut parts = spec.splitn(2, '-');
            let start = parts
                .next()
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            let max_chunk: u64 = 2 * 1024 * 1024;
            let requested_end = parts
                .next()
                .filter(|s| !s.is_empty())
                .and_then(|s| s.parse::<u64>().ok());
            let end = match requested_end {
                Some(e) => e.min(total.saturating_sub(1)),
                None => (start.saturating_add(max_chunk).saturating_sub(1))
                    .min(total.saturating_sub(1)),
            };

            if start >= total || start > end {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{}", total))
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(Vec::new())
                    .unwrap();
            }

            let len = end - start + 1;
            let mut buf = vec![0u8; len as usize];
            if file.seek(SeekFrom::Start(start)).is_ok() {
                let n = file.read(&mut buf).unwrap_or(0);
                buf.truncate(n);
                let actual_end = start + (n as u64).saturating_sub(1);
                return Response::builder()
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header(header::CONTENT_TYPE, mime)
                    .header(header::CONTENT_LENGTH, n.to_string())
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {}-{}/{}", start, actual_end, total),
                    )
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(buf)
                    .unwrap();
            }
        }
    }

    let mut buf = Vec::with_capacity(total.min(8 * 1024 * 1024) as usize);
    let _ = file.read_to_end(&mut buf);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, buf.len().to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(buf)
        .unwrap()
}

fn handle_media_request(app: &AppHandle, req: tauri::http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let uri_path = req.uri().path();
    let range_header = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());

    // Stream directly from Google Drive (or local offline cache!)
    if let Some(file_id) = uri_path.strip_prefix("/gdrive/") {
        let (base_dir, _, _) = app_paths(app);
        return gdrive::stream_gdrive_media(&base_dir, file_id, range_header);
    }

    let Some(file_path) = decode_media_path(uri_path) else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(b"Not Found".to_vec())
            .unwrap();
    };
    serve_local_file(&file_path, range_header)
}

// ============================================================================
// Tauri IPC Commands
// ============================================================================

fn app_paths(app: &AppHandle) -> (PathBuf, PathBuf, PathBuf) {
    let base = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("voice-desktop"));
    let _ = fs::create_dir_all(&base);
    let state_file = base.join("voice-state.json");
    let covers_dir = base.join("covers");
    let _ = fs::create_dir_all(&covers_dir);
    (base, state_file, covers_dir)
}

fn parse_hex_color(hex: &str) -> Option<Color> {
    let h = hex.trim().trim_start_matches('#');
    if h.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&h[0..2], 16).ok()?;
    let g = u8::from_str_radix(&h[2..4], 16).ok()?;
    let b = u8::from_str_radix(&h[4..6], 16).ok()?;
    Some(Color(r, g, b, 255))
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn set_window_background(app: AppHandle, hex: String) {
    if let (Some(win), Some(color)) = (app.get_webview_window("main"), parse_hex_color(&hex)) {
        let _ = win.set_background_color(Some(color));
    }
}

#[tauri::command]
fn get_device_id(app: AppHandle) -> String {
    let (base, _, _) = app_paths(&app);
    load_or_create_device_id(&base)
}

#[tauri::command]
fn load_state(app: AppHandle) -> Option<Value> {
    let (_, state_file, _) = app_paths(&app);
    let text = fs::read_to_string(state_file).ok()?;
    serde_json::from_str(&text).ok()
}

#[tauri::command]
fn save_state(app: AppHandle, state: Value) -> bool {
    let (_, state_file, _) = app_paths(&app);
    match serde_json::to_string_pretty(&state) {
        Ok(json) => fs::write(state_file, json).is_ok(),
        Err(_) => false,
    }
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> Option<String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Select Audiobook Folder")
        .pick_folder(move |folder| {
            let path = folder.and_then(|fp| match fp {
                FilePath::Path(p) => Some(p.to_string_lossy().to_string()),
                FilePath::Url(u) => u.to_file_path().ok().map(|p| p.to_string_lossy().to_string()),
            });
            let _ = tx.send(path);
        });
    rx.await.ok().flatten()
}

#[tauri::command]
async fn pick_audio_files(app: AppHandle) -> Vec<Book> {
    let (_, _, covers_dir) = app_paths(&app);
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Import Audiobook Files")
        .add_filter("Audiobooks", AUDIO_EXTS)
        .pick_files(move |files| {
            let paths: Vec<PathBuf> = files
                .unwrap_or_default()
                .into_iter()
                .filter_map(|fp| match fp {
                    FilePath::Path(p) => Some(p),
                    FilePath::Url(u) => u.to_file_path().ok(),
                })
                .collect();
            let _ = tx.send(paths);
        });

    let paths = rx.await.unwrap_or_default();
    tokio::task::spawn_blocking(move || {
        std::thread::scope(|s| {
            let handles: Vec<_> = paths
                .into_iter()
                .map(|p| {
                    let cd = covers_dir.clone();
                    s.spawn(move || {
                        let parent = p.parent().unwrap_or(Path::new(".")).to_path_buf();
                        build_single_file_book(&p, &parent, &cd)
                    })
                })
                .collect();
            handles.into_iter().filter_map(|h| h.join().ok()).collect()
        })
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn scan_folder(app: AppHandle, folder_path: String) -> Vec<Book> {
    let (_, _, covers_dir) = app_paths(&app);
    let root = PathBuf::from(folder_path);
    if !root.exists() {
        return Vec::new();
    }
    tokio::task::spawn_blocking(move || scan_directory_parallel(&root, &covers_dir))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn import_dropped_paths(app: AppHandle, paths: Vec<String>) -> Vec<Book> {
    let (_, _, covers_dir) = app_paths(&app);
    tokio::task::spawn_blocking(move || {
        let mut out = Vec::new();
        for raw in paths {
            let p = PathBuf::from(raw);
            if !p.exists() {
                continue;
            }
            if p.is_dir() {
                out.extend(scan_directory_parallel(&p, &covers_dir));
            } else if p.is_file() && is_audio_file(&p) {
                let parent = p.parent().unwrap_or(Path::new("."));
                out.push(build_single_file_book(&p, parent, &covers_dir));
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
fn open_external(app: AppHandle, target_url: String) -> Result<(), String> {
    if target_url.starts_with("http://") || target_url.starts_with("https://") {
        app.opener()
            .open_url(target_url, None::<&str>)
            .map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

// --- Native Rust Cover Seed Extraction & Full Cross-Device Sync Orchestrator ---

#[tauri::command]
async fn extract_cover_seed(cover_url: String) -> Option<RgbColor> {
    let uri_path = cover_url
        .strip_prefix("http://voice-media.localhost")
        .or_else(|| cover_url.strip_prefix("voice-media://localhost"))?;
    let path = decode_media_path(uri_path)?;
    tokio::task::spawn_blocking(move || engine::extract_cover_seed_from_file(&path))
        .await
        .ok()
        .flatten()
}

#[tauri::command]
async fn sync_all_sources(app: AppHandle, mut req: SyncAllReq) -> Result<SyncAllRes, String> {
    let (base, _, _) = app_paths(&app);
    let device_id = load_or_create_device_id(&base);
    let own_fname = own_sync_filename(&device_id);
    let mut total_books = 0usize;
    let mut total_bms = 0usize;

    // 1. Local synced folders (Google Drive for Desktop / OneDrive / Syncthing / Android Voice)
    if req.folder_sync_enabled {
        for folder in &req.folders {
            let folder_path = PathBuf::from(folder);
            let all_files = tokio::task::spawn_blocking({
                let p = folder_path.clone();
                move || read_local_sync_files(&p)
            })
            .await
            .unwrap_or_default();

            let (bu, bmu) = merge_remote_sync_files(
                &mut req.books,
                &mut req.bookmarks,
                &mut req.deleted_bookmarks,
                &all_files,
                &own_fname,
                |b| b.folder_path.as_deref() == Some(folder.as_str()),
            );
            total_books += bu;
            total_bms += bmu;

            let own_out = build_own_sync_file(
                &req.books,
                &req.bookmarks,
                &req.deleted_bookmarks,
                all_files.get(&own_fname),
                |b| b.folder_path.as_deref() == Some(folder.as_str()),
            );
            if !own_out.books.is_empty() {
                let did = device_id.clone();
                let _ = tokio::task::spawn_blocking(move || {
                    write_local_sync_file(&folder_path, &did, &own_out)
                })
                .await;
            }
        }
    }

    // 2. Direct Google Drive folder sync
    if let Some(ref gd_folder_id) = req.gdrive_folder_id {
        let drive_key = format!("gdrive:{}", gd_folder_id);
        let all_files = gdrive::read_gdrive_sync_files(&base, gd_folder_id).await?;
        let (bu, bmu) = merge_remote_sync_files(
            &mut req.books,
            &mut req.bookmarks,
            &mut req.deleted_bookmarks,
            &all_files,
            &own_fname,
            |b| b.folder_path.as_deref() == Some(drive_key.as_str()),
        );
        total_books += bu;
        total_bms += bmu;

        let own_out = build_own_sync_file(
            &req.books,
            &req.bookmarks,
            &req.deleted_bookmarks,
            all_files.get(&own_fname),
            |b| b.folder_path.as_deref() == Some(drive_key.as_str()),
        );
        if !own_out.books.is_empty() {
            gdrive::write_gdrive_sync_file(&base, gd_folder_id, &device_id, &own_out).await?;
        }
    }

    Ok(SyncAllRes {
        books: req.books,
        bookmarks: req.bookmarks,
        deleted_bookmarks: req.deleted_bookmarks,
        updated_books_count: total_books,
        updated_bookmarks_count: total_bms,
    })
}

// --- Local `.voice/sync-<device>.json` Folder Sync Commands ---

#[tauri::command]
async fn folder_sync_read(folder_path: String) -> HashMap<String, SyncFile> {
    let path = PathBuf::from(folder_path);
    tokio::task::spawn_blocking(move || read_local_sync_files(&path))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn folder_sync_write(
    app: AppHandle,
    folder_path: String,
    sync_file: SyncFile,
) -> Result<(), String> {
    let (base, _, _) = app_paths(&app);
    let device_id = load_or_create_device_id(&base);
    let path = PathBuf::from(folder_path);
    tokio::task::spawn_blocking(move || write_local_sync_file(&path, &device_id, &sync_file))
        .await
        .map_err(|e| e.to_string())?
}

// --- Google Drive OAuth, Browse, Scan, Stream, Download & Sync Commands ---

#[tauri::command]
fn gdrive_get_status(app: AppHandle) -> Option<GoogleDriveAuth> {
    let (base, _, _) = app_paths(&app);
    gdrive::load_auth(&base)
}

#[tauri::command]
async fn gdrive_connect(app: AppHandle, req: GDriveConnectReq) -> Result<GoogleDriveAuth, String> {
    let (base, _, _) = app_paths(&app);
    let app_for_open = app.clone();
    gdrive::oauth_connect(&base, req.client_id, req.client_secret, move |url| {
        app_for_open
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
fn gdrive_disconnect(app: AppHandle) {
    let (base, _, _) = app_paths(&app);
    gdrive::clear_auth(&base);
}

#[tauri::command]
async fn gdrive_list_folders(
    app: AppHandle,
    parent_id: Option<String>,
) -> Result<Vec<DriveFolderItem>, String> {
    let (base, _, _) = app_paths(&app);
    gdrive::list_folders(&base, parent_id).await
}

#[tauri::command]
async fn gdrive_scan_folder(
    app: AppHandle,
    folder_id: String,
    folder_name: String,
) -> Result<Vec<Book>, String> {
    let (base, _, covers_dir) = app_paths(&app);
    gdrive::scan_folder(&base, &covers_dir, folder_id, folder_name).await
}

#[tauri::command]
async fn gdrive_download_book(app: AppHandle, file_ids: Vec<String>) -> Result<usize, String> {
    let (base, _, _) = app_paths(&app);
    gdrive::download_files_offline(&base, file_ids).await
}

#[tauri::command]
async fn gdrive_sync_read(
    app: AppHandle,
    folder_id: String,
) -> Result<HashMap<String, SyncFile>, String> {
    let (base, _, _) = app_paths(&app);
    gdrive::read_gdrive_sync_files(&base, &folder_id).await
}

#[tauri::command]
async fn gdrive_sync_write(
    app: AppHandle,
    folder_id: String,
    sync_file: SyncFile,
) -> Result<(), String> {
    let (base, _, _) = app_paths(&app);
    let device_id = load_or_create_device_id(&base);
    gdrive::write_gdrive_sync_file(&base, &folder_id, &device_id, &sync_file).await
}

// --- Audiobookshelf REST Client ---

#[tauri::command]
async fn abs_login(req: AbsLoginReq) -> Result<AbsLoginRes, String> {
    let trimmed = req.server_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Server URL is required".to_string());
    }
    let url = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{}", trimmed)
    };

    let client = reqwest::Client::new();
    let res = client
        .post(format!("{}/login", url))
        .json(&serde_json::json!({
            "username": req.username,
            "password": req.password
        }))
        .send()
        .await
        .map_err(|e| format!("Connection error: {}", e))?;

    if !res.status().is_success() {
        return Err(format!("Login failed ({})", res.status().as_u16()));
    }

    let data: Value = res.json().await.map_err(|e| e.to_string())?;
    let token = data
        .pointer("/user/token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let username = data
        .pointer("/user/username")
        .and_then(|v| v.as_str())
        .unwrap_or(&req.username)
        .to_string();

    Ok(AbsLoginRes {
        server_url: url,
        token,
        username,
    })
}

#[tauri::command]
async fn abs_fetch_books(req: AbsFetchReq) -> Result<Vec<Book>, String> {
    let client = reqwest::Client::new();
    let auth = format!("Bearer {}", req.token);
    let libs_res = client
        .get(format!("{}/api/libraries", req.server_url))
        .header(header::AUTHORIZATION, &auth)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !libs_res.status().is_success() {
        return Err(format!(
            "Failed to fetch libraries ({})",
            libs_res.status().as_u16()
        ));
    }

    let libs_json: Value = libs_res.json().await.map_err(|e| e.to_string())?;
    let libs = libs_json
        .get("libraries")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let encoded_token = utf8_percent_encode(&req.token, NON_ALPHANUMERIC).to_string();
    let mut books = Vec::new();

    for lib in libs {
        if lib.get("mediaType").and_then(|v| v.as_str()) != Some("book") {
            continue;
        }
        let Some(lib_id) = lib.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let items_res = client
            .get(format!(
                "{}/api/libraries/{}/items?limit=100",
                req.server_url, lib_id
            ))
            .header(header::AUTHORIZATION, &auth)
            .send()
            .await;

        let Ok(resp) = items_res else { continue };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(items_json) = resp.json::<Value>().await else {
            continue;
        };
        let results = items_json
            .get("results")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        for item in results {
            let Some(item_id) = item.get("id").and_then(|v| v.as_str()) else {
                continue;
            };
            let meta = item.pointer("/media/metadata");
            let title = meta
                .and_then(|m| m.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("Untitled")
                .to_string();
            let author = meta
                .and_then(|m| m.get("authorName"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let series = meta
                .and_then(|m| m.get("seriesName"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let dur_sec = item
                .pointer("/media/duration")
                .and_then(|v| v.as_f64())
                .unwrap_or(3600.0);
            let dur_ms = ((dur_sec * 1000.0).round() as u64).max(1000);
            let stream_url = format!(
                "{}/api/items/{}/file/0?token={}",
                req.server_url, item_id, encoded_token
            );

            let mut chapters = Vec::new();
            if let Some(arr) = item
                .pointer("/media/chapters")
                .and_then(|v| v.as_array())
            {
                for (idx, ch) in arr.iter().enumerate() {
                    let st = ch.get("start").and_then(|v| v.as_f64()).unwrap_or(0.0);
                    let en = ch.get("end").and_then(|v| v.as_f64()).unwrap_or(st + 1.0);
                    let st_ms = (st.max(0.0) * 1000.0).round() as u64;
                    let d_ms = (((en - st).max(1.0)) * 1000.0).round() as u64;
                    let ch_name = ch
                        .get("title")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| format!("Chapter {}", idx + 1));
                    chapters.push(Chapter {
                        id: format!("abs-{}-ch-{}", item_id, idx),
                        name: ch_name,
                        start_ms: st_ms,
                        duration_ms: d_ms,
                        file_url: stream_url.clone(),
                        file_offset_ms: st_ms,
                        file_index: 0,
                        remote_file_id: None,
                    });
                }
            }
            if chapters.is_empty() {
                chapters.push(Chapter {
                    id: format!("abs-{}-ch-0", item_id),
                    name: title.clone(),
                    start_ms: 0,
                    duration_ms: dur_ms,
                    file_url: stream_url,
                    file_offset_ms: 0,
                    file_index: 0,
                    remote_file_id: None,
                });
            }

            books.push(Book {
                id: format!("abs-{}", item_id),
                sync_key: None,
                title,
                author,
                series,
                cover_url: Some(format!(
                    "{}/api/items/{}/cover?token={}",
                    req.server_url, item_id, encoded_token
                )),
                cover_seed: None,
                duration_ms: dur_ms,
                position_ms: 0,
                playback_speed: 1.0,
                skip_silence: false,
                gain_db: 0,
                chapters,
                source: "audiobookshelf".to_string(),
                folder_path: Some(req.server_url.clone()),
                file_path: Some(item_id.to_string()),
                added_at: now_ms(),
                last_played_at: 0,
                hidden: false,
                downloaded: Some(false),
            });
        }
    }

    Ok(books)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                // Pre-paint the native Win32/WebView2 backing surface with the exact saved
                // theme surface color before showing the window (eliminates startup white flash).
                let (_, state_file, _) = app_paths(app.handle());
                let saved: Option<Value> = fs::read_to_string(&state_file)
                    .ok()
                    .and_then(|t| serde_json::from_str(&t).ok());
                let theme_mode = saved
                    .as_ref()
                    .and_then(|v| v.pointer("/settings/themeMode"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("FollowSystem");
                let color_scheme = saved
                    .as_ref()
                    .and_then(|v| v.pointer("/settings/colorScheme"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("VoiceBlue");
                let pure_black = saved
                    .as_ref()
                    .and_then(|v| v.pointer("/settings/pureBlack"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let is_dark = match theme_mode {
                    "Dark" => true,
                    "Light" => false,
                    _ => matches!(win.theme(), Ok(Theme::Dark)),
                };
                let pal = engine::derive_palette(
                    engine::scheme_seed(color_scheme),
                    is_dark,
                    pure_black,
                    false,
                );
                if let Some(bg) = parse_hex_color(&pal.surface) {
                    let _ = win.set_background_color(Some(bg));
                }
                let _ = win.set_theme(Some(if is_dark { Theme::Dark } else { Theme::Light }));

                // Safety fallback: ensure window always becomes visible even if WebView startup stalls
                let win_fallback = win.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(1200));
                    if !win_fallback.is_visible().unwrap_or(true) {
                        let _ = win_fallback.show();
                    }
                });
            }
            Ok(())
        })
        .register_uri_scheme_protocol("voice-media", |ctx, req| {
            handle_media_request(ctx.app_handle(), req)
        })
        .invoke_handler(tauri::generate_handler![
            show_main_window,
            set_window_background,
            get_device_id,
            load_state,
            save_state,
            pick_folder,
            pick_audio_files,
            scan_folder,
            import_dropped_paths,
            open_external,
            extract_cover_seed,
            sync_all_sources,
            folder_sync_read,
            folder_sync_write,
            gdrive_get_status,
            gdrive_connect,
            gdrive_disconnect,
            gdrive_list_folders,
            gdrive_scan_folder,
            gdrive_download_book,
            gdrive_sync_read,
            gdrive_sync_write,
            abs_login,
            abs_fetch_books
        ])
        .run(tauri::generate_context!())
        .expect("error while running Voice Desktop");
}
