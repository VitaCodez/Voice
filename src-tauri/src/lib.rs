use percent_encoding::{percent_decode_str, utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const AUDIO_EXTS: &[&str] = &[
    "mp3", "m4b", "m4a", "ogg", "opus", "flac", "wav", "aac", "webm",
];
const COVER_NAMES: &[&str] = &[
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub series: Option<String>,
    pub cover_url: Option<String>,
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

// ============================================================================
// Helpers
// ============================================================================

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn fnv1a_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:016x}", hash)
}

fn encode_media_url(path: &Path) -> String {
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

fn is_audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn clean_stem(path: &Path) -> String {
    path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .replace('_', " ")
        .trim()
        .to_string()
}

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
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

fn run_hidden(bin: &str, args: &[&str]) -> Option<std::process::Output> {
    let mut cmd = Command::new(bin);
    cmd.args(args);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.output().ok()
}

fn probe_audio(file: &Path) -> Option<Value> {
    let f = file.to_string_lossy();
    let out = run_hidden(
        "ffprobe",
        &[
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_chapters",
            &f,
        ],
    )?;
    if !out.status.success() {
        return None;
    }
    serde_json::from_slice(&out.stdout).ok()
}

fn tag_get(tags: &serde_json::Map<String, Value>, keys: &[&str]) -> Option<String> {
    for want in keys {
        for (k, v) in tags {
            if k.eq_ignore_ascii_case(want) {
                if let Some(s) = v.as_str() {
                    let t = s.trim();
                    if !t.is_empty() {
                        return Some(t.to_string());
                    }
                }
            }
        }
    }
    None
}

fn extract_embedded_cover(file: &Path, book_id: &str, covers_dir: &Path) -> Option<PathBuf> {
    let _ = fs::create_dir_all(covers_dir);
    let out_path = covers_dir.join(format!("{}.jpg", book_id));
    if out_path.exists() && fs::metadata(&out_path).map(|m| m.len() > 200).unwrap_or(false) {
        return Some(out_path);
    }
    let f = file.to_string_lossy();
    let o = out_path.to_string_lossy();
    let res = run_hidden(
        "ffmpeg",
        &[
            "-y",
            "-v",
            "quiet",
            "-i",
            &f,
            "-an",
            "-vcodec",
            "mjpeg",
            "-frames:v",
            "1",
            "-vf",
            "scale=512:-1",
            &o,
        ],
    );
    if res.map(|r| r.status.success()).unwrap_or(false)
        && fs::metadata(&out_path).map(|m| m.len() > 200).unwrap_or(false)
    {
        return Some(out_path);
    }
    let _ = fs::remove_file(&out_path);
    None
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
    entries
        .into_iter()
        .find(|p| {
            p.extension()
                .and_then(|e| e.to_str())
                .map(|e| matches!(e.to_ascii_lowercase().as_str(), "jpg" | "jpeg" | "png" | "webp"))
                .unwrap_or(false)
        })
}

fn build_single_file_book(file: &Path, folder_root: &Path, covers_dir: &Path) -> Book {
    let probe = probe_audio(file);
    let empty_map = serde_json::Map::new();
    let tags = probe
        .as_ref()
        .and_then(|v| v.get("format"))
        .and_then(|f| f.get("tags"))
        .and_then(|t| t.as_object())
        .unwrap_or(&empty_map);

    let duration_sec = probe
        .as_ref()
        .and_then(|v| v.get("format"))
        .and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(60.0);
    let duration_ms = ((duration_sec * 1000.0).round() as u64).max(1000);

    let title = tag_get(tags, &["album", "title"]).unwrap_or_else(|| clean_stem(file));
    let author = tag_get(tags, &["artist", "album_artist", "composer", "author"]);
    let series = tag_get(tags, &["series", "grouping"]);
    let id = format!("local-{}", fnv1a_hex(&file.to_string_lossy()));
    let media_url = encode_media_url(file);

    let mut chapters = Vec::new();
    if let Some(arr) = probe
        .as_ref()
        .and_then(|v| v.get("chapters"))
        .and_then(|c| c.as_array())
    {
        for (idx, ch) in arr.iter().enumerate() {
            let start_s = ch
                .get("start_time")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<f64>().ok())
                .unwrap_or(0.0);
            let end_s = ch
                .get("end_time")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<f64>().ok())
                .unwrap_or(duration_sec);
            let start_ms = (start_s.max(0.0) * 1000.0).round() as u64;
            let end_ms = ((end_s.max(0.0) * 1000.0).round() as u64).max(start_ms + 500);
            let ch_tags = ch.get("tags").and_then(|t| t.as_object());
            let name = ch_tags
                .and_then(|m| tag_get(m, &["title"]))
                .unwrap_or_else(|| format!("Chapter {}", idx + 1));
            chapters.push(Chapter {
                id: format!("{}-ch-{}", id, idx),
                name,
                start_ms,
                duration_ms: end_ms.saturating_sub(start_ms).max(500),
                file_url: media_url.clone(),
                file_offset_ms: start_ms,
            });
        }
    }

    if chapters.is_empty() {
        chapters.push(Chapter {
            id: format!("{}-ch-0", id),
            name: title.clone(),
            start_ms: 0,
            duration_ms,
            file_url: media_url,
            file_offset_ms: 0,
        });
    }

    let cover = extract_embedded_cover(file, &id, covers_dir)
        .or_else(|| file.parent().and_then(find_folder_cover));

    Book {
        id,
        title,
        author,
        series,
        cover_url: cover.as_deref().map(encode_media_url),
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

    // Probe chapters in parallel across CPU cores!
    let probed: Vec<Option<Value>> = std::thread::scope(|s| {
        let handles: Vec<_> = sorted
            .iter()
            .map(|f| s.spawn(move || probe_audio(f)))
            .collect();
        handles
            .into_iter()
            .map(|h| h.join().ok().flatten())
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
    let mut cursor_ms: u64 = 0;

    let empty_map = serde_json::Map::new();
    for (i, (file, probe)) in sorted.iter().zip(probed.iter()).enumerate() {
        let tags = probe
            .as_ref()
            .and_then(|v| v.get("format"))
            .and_then(|f| f.get("tags"))
            .and_then(|t| t.as_object())
            .unwrap_or(&empty_map);

        if i == 0 {
            if let Some(alb) = tag_get(tags, &["album"]) {
                book_title = alb;
            }
            author = tag_get(tags, &["album_artist", "artist", "author"]);
            series = tag_get(tags, &["series", "grouping"]);
        }

        let dur_sec = probe
            .as_ref()
            .and_then(|v| v.get("format"))
            .and_then(|f| f.get("duration"))
            .and_then(|d| d.as_str())
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(60.0);
        let dur_ms = ((dur_sec * 1000.0).round() as u64).max(1000);
        let ch_name = tag_get(tags, &["title"]).unwrap_or_else(|| clean_stem(file));

        chapters.push(Chapter {
            id: format!("{}-ch-{}", id, i),
            name: ch_name,
            start_ms: cursor_ms,
            duration_ms: dur_ms,
            file_url: encode_media_url(file),
            file_offset_ms: 0,
        });
        cursor_ms += dur_ms;
    }

    let cover = find_folder_cover(dir)
        .or_else(|| sorted.first().and_then(|f| extract_embedded_cover(f, &id, covers_dir)));

    Book {
        id,
        title: book_title,
        author,
        series,
        cover_url: cover.as_deref().map(encode_media_url),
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

    // Run all book metadata/cover scans in parallel across CPU threads!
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
// HTTP 206 Byte-Range Media Protocol (Instant Seeking for Multi-Hour M4B/MP3)
// ============================================================================

fn handle_media_request(req: tauri::http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let Some(file_path) = decode_media_path(req.uri().path()) else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(b"Not Found".to_vec())
            .unwrap();
    };

    let Ok(mut file) = File::open(&file_path) else {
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
        _ => mime_guess::from_path(&file_path)
            .first_or_octet_stream()
            .to_string(),
    };

    if let Some(range_val) = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
    {
        if let Some(spec) = range_val.strip_prefix("bytes=") {
            let mut parts = spec.splitn(2, '-');
            let start = parts
                .next()
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            // Cap each streaming chunk to 2 MiB for snappy low-RAM seeking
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

// ============================================================================
// Tauri IPC Commands
// ============================================================================

fn app_paths(app: &AppHandle) -> (PathBuf, PathBuf) {
    let base = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("voice-desktop"));
    let _ = fs::create_dir_all(&base);
    let state_file = base.join("voice-state.json");
    let covers_dir = base.join("covers");
    let _ = fs::create_dir_all(&covers_dir);
    (state_file, covers_dir)
}

#[tauri::command]
fn load_state(app: AppHandle) -> Option<Value> {
    let (state_file, _) = app_paths(&app);
    let text = fs::read_to_string(state_file).ok()?;
    serde_json::from_str(&text).ok()
}

#[tauri::command]
fn save_state(app: AppHandle, state: Value) -> bool {
    let (state_file, _) = app_paths(&app);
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
    let (_, covers_dir) = app_paths(&app);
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
    let (_, covers_dir) = app_paths(&app);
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
    let (_, covers_dir) = app_paths(&app);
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
                });
            }

            books.push(Book {
                id: format!("abs-{}", item_id),
                title,
                author,
                series,
                cover_url: Some(format!(
                    "{}/api/items/{}/cover?token={}",
                    req.server_url, item_id, encoded_token
                )),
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
        .register_uri_scheme_protocol("voice-media", |_ctx, req| handle_media_request(req))
        .invoke_handler(tauri::generate_handler![
            load_state,
            save_state,
            pick_folder,
            pick_audio_files,
            scan_folder,
            import_dropped_paths,
            open_external,
            abs_login,
            abs_fetch_books
        ])
        .run(tauri::generate_context!())
        .expect("error while running Voice Desktop");
}
