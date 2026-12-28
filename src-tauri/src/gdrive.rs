use crate::audio_meta::{self, AudioFileMeta};
use crate::sync::{
    compute_sync_key, own_sync_filename, parse_sync_file, SyncFile, VOICE_SYNC_DIR,
};
use crate::{clean_stem, fnv1a_hex, is_audio_name, natural_cmp, now_ms, Book, Chapter, COVER_NAMES};
use std::io::{Read, Seek, SeekFrom};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::http::{header, Response, StatusCode};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;
use uuid::Uuid;

const DRIVE_API: &str = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API: &str = "https://www.googleapis.com/upload/drive/v3";
const GOOGLE_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleDriveAuth {
    pub client_id: String,
    #[serde(default)]
    pub client_secret: String,
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: String,
    pub expires_at_ms: u64,
    pub email: String,
    pub display_name: String,
    #[serde(default)]
    pub folder_id: Option<String>,
    #[serde(default)]
    pub folder_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveFolderItem {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DriveFileMeta {
    id: String,
    name: String,
    mime_type: String,
    #[serde(default)]
    size: Option<String>,
}

fn auth_file_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("gdrive-auth.json")
}

pub fn gdrive_cache_dir(app_data_dir: &Path) -> PathBuf {
    let d = app_data_dir.join("gdrive-cache");
    let _ = fs::create_dir_all(&d);
    d
}

pub fn load_auth(app_data_dir: &Path) -> Option<GoogleDriveAuth> {
    let text = fs::read_to_string(auth_file_path(app_data_dir)).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn save_auth(app_data_dir: &Path, auth: &GoogleDriveAuth) -> Result<(), String> {
    let _ = fs::create_dir_all(app_data_dir);
    let json = serde_json::to_string_pretty(auth).map_err(|e| e.to_string())?;
    fs::write(auth_file_path(app_data_dir), json).map_err(|e| e.to_string())
}

pub fn clear_auth(app_data_dir: &Path) {
    let _ = fs::remove_file(auth_file_path(app_data_dir));
}

pub fn encode_gdrive_media_url(file_id: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("http://voice-media.localhost/gdrive/{}", file_id)
    }
    #[cfg(not(target_os = "windows"))]
    {
        format!("voice-media://localhost/gdrive/{}", file_id)
    }
}

fn make_pkce_pair() -> (String, String) {
    let mut raw = Vec::with_capacity(48);
    raw.extend_from_slice(Uuid::new_v4().as_bytes());
    raw.extend_from_slice(Uuid::new_v4().as_bytes());
    raw.extend_from_slice(Uuid::new_v4().as_bytes());
    let verifier = URL_SAFE_NO_PAD.encode(&raw);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    (verifier, challenge)
}

/// Interactive RFC 8252 Native Desktop OAuth 2.0 PKCE loopback sign-in for Google Drive.
pub async fn oauth_connect(
    app_data_dir: &Path,
    client_id: String,
    client_secret: String,
    open_browser: impl FnOnce(String) -> Result<(), String>,
) -> Result<GoogleDriveAuth, String> {
    let cid = client_id.trim().to_string();
    let csec = client_secret.trim().to_string();
    if cid.is_empty() {
        return Err("Google OAuth Client ID is required".to_string());
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to start local OAuth callback listener: {}", e))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{}/callback", port);

    let (verifier, challenge) = make_pkce_pair();
    let state = Uuid::new_v4().to_string();

    let mut auth_url = Url::parse(GOOGLE_AUTH_URL).map_err(|e| e.to_string())?;
    auth_url
        .query_pairs_mut()
        .append_pair("client_id", &cid)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", DRIVE_SCOPE)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent")
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &state);

    open_browser(auth_url.to_string())?;

    // Wait up to 180 seconds for the browser redirect callback
    let code = tokio::time::timeout(std::time::Duration::from_secs(180), async {
        loop {
            let (mut socket, _) = listener
                .accept()
                .await
                .map_err(|e| format!("Callback accept error: {}", e))?;
            let mut buf = vec![0u8; 8192];
            let n = socket.read(&mut buf).await.unwrap_or(0);
            let req_text = String::from_utf8_lossy(&buf[..n]);
            let first_line = req_text.lines().next().unwrap_or("");
            let req_path = first_line.split_whitespace().nth(1).unwrap_or("/");
            if !req_path.starts_with("/callback") {
                let _ = socket
                    .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                    .await;
                continue;
            }

            let full_url = Url::parse(&format!("http://127.0.0.1:{}{}", port, req_path))
                .map_err(|e| e.to_string())?;
            let params: HashMap<String, String> = full_url.query_pairs().into_owned().collect();

            if let Some(err) = params.get("error") {
                let html = format!(
                    "<!doctype html><html><body style='font-family:system-ui;background:#0d1420;color:#e7eefc;display:grid;place-items:center;height:100vh;margin:0'><div style='text-align:center'><h2>Sign-in cancelled</h2><p>{}</p><p>You can close this tab.</p></div></body></html>",
                    err
                );
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html.len(),
                    html
                );
                let _ = socket.write_all(resp.as_bytes()).await;
                return Err(format!("Google sign-in declined: {}", err));
            }

            if params.get("state").map(|s| s.as_str()) != Some(state.as_str()) {
                return Err("OAuth state mismatch".to_string());
            }

            if let Some(code) = params.get("code").cloned() {
                let html = "<!doctype html><html><body style='font-family:system-ui;background:#0d1420;color:#e7eefc;display:grid;place-items:center;height:100vh;margin:0'><div style='text-align:center;max-width:360px'><h2 style='margin-bottom:8px'>Connected to Voice</h2><p style='opacity:.8'>Google Drive is linked. You can close this tab and return to Voice.</p></div></body></html>";
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html.len(),
                    html
                );
                let _ = socket.write_all(resp.as_bytes()).await;
                return Ok(code);
            }
        }
    })
    .await
    .map_err(|_| "Timed out waiting for Google sign-in".to_string())??;

    // Exchange authorization code for access + refresh tokens
    let mut form = vec![
        ("client_id", cid.clone()),
        ("code", code),
        ("code_verifier", verifier),
        ("grant_type", "authorization_code".to_string()),
        ("redirect_uri", redirect_uri),
    ];
    if !csec.is_empty() {
        form.push(("client_secret", csec.clone()));
    }

    let client = reqwest::Client::new();
    let tok_res = client
        .post(GOOGLE_TOKEN_URL)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Token exchange failed: {}", e))?;

    if !tok_res.status().is_success() {
        let body = tok_res.text().await.unwrap_or_default();
        return Err(format!("Google token exchange rejected: {}", body));
    }

    let tok_json: Value = tok_res.json().await.map_err(|e| e.to_string())?;
    let access_token = tok_json
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing access_token in response".to_string())?
        .to_string();
    let refresh_token = tok_json
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let expires_in = tok_json
        .get("expires_in")
        .and_then(|v| v.as_u64())
        .unwrap_or(3600);

    let (email, display_name) = fetch_drive_user(&client, &access_token).await;

    let existing = load_auth(app_data_dir);
    let auth = GoogleDriveAuth {
        client_id: cid,
        client_secret: csec,
        access_token,
        refresh_token: if !refresh_token.is_empty() {
            refresh_token
        } else {
            existing.as_ref().map(|e| e.refresh_token.clone()).unwrap_or_default()
        },
        expires_at_ms: now_ms() + expires_in * 1000,
        email,
        display_name,
        folder_id: existing.as_ref().and_then(|e| e.folder_id.clone()),
        folder_name: existing.as_ref().and_then(|e| e.folder_name.clone()),
    };

    save_auth(app_data_dir, &auth)?;
    Ok(auth)
}

async fn fetch_drive_user(client: &reqwest::Client, access_token: &str) -> (String, String) {
    let res = client
        .get(format!("{}/about?fields=user(displayName,emailAddress)", DRIVE_API))
        .bearer_auth(access_token)
        .send()
        .await;
    if let Ok(resp) = res {
        if let Ok(json) = resp.json::<Value>().await {
            let email = json
                .pointer("/user/emailAddress")
                .and_then(|v| v.as_str())
                .unwrap_or("Google Drive")
                .to_string();
            let name = json
                .pointer("/user/displayName")
                .and_then(|v| v.as_str())
                .unwrap_or(&email)
                .to_string();
            return (email, name);
        }
    }
    ("Google Drive".to_string(), "Google Drive".to_string())
}

pub async fn ensure_fresh_token_async(app_data_dir: &Path) -> Result<GoogleDriveAuth, String> {
    let mut auth = load_auth(app_data_dir).ok_or_else(|| "Google Drive not connected".to_string())?;
    if now_ms() + 60_000 < auth.expires_at_ms {
        return Ok(auth);
    }
    if auth.refresh_token.is_empty() {
        return Err("Google Drive session expired. Please reconnect.".to_string());
    }

    let mut form = vec![
        ("client_id", auth.client_id.clone()),
        ("refresh_token", auth.refresh_token.clone()),
        ("grant_type", "refresh_token".to_string()),
    ];
    if !auth.client_secret.is_empty() {
        form.push(("client_secret", auth.client_secret.clone()));
    }

    let client = reqwest::Client::new();
    let res = client
        .post(GOOGLE_TOKEN_URL)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Token refresh failed: {}", e))?;
    if !res.status().is_success() {
        return Err("Google Drive token refresh failed. Please reconnect.".to_string());
    }
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    if let Some(tok) = json.get("access_token").and_then(|v| v.as_str()) {
        auth.access_token = tok.to_string();
        let exp = json.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(3600);
        auth.expires_at_ms = now_ms() + exp * 1000;
        let _ = save_auth(app_data_dir, &auth);
    }
    Ok(auth)
}

fn ensure_fresh_token_blocking(app_data_dir: &Path) -> Result<GoogleDriveAuth, String> {
    let mut auth = load_auth(app_data_dir).ok_or_else(|| "Google Drive not connected".to_string())?;
    if now_ms() + 60_000 < auth.expires_at_ms {
        return Ok(auth);
    }
    if auth.refresh_token.is_empty() {
        return Err("Google Drive session expired".to_string());
    }

    let mut form = vec![
        ("client_id", auth.client_id.clone()),
        ("refresh_token", auth.refresh_token.clone()),
        ("grant_type", "refresh_token".to_string()),
    ];
    if !auth.client_secret.is_empty() {
        form.push(("client_secret", auth.client_secret.clone()));
    }
    let client = reqwest::blocking::Client::new();
    let res = client
        .post(GOOGLE_TOKEN_URL)
        .form(&form)
        .send()
        .map_err(|e| e.to_string())?;
    if res.status().is_success() {
        if let Ok(json) = res.json::<Value>() {
            if let Some(tok) = json.get("access_token").and_then(|v| v.as_str()) {
                auth.access_token = tok.to_string();
                let exp = json.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(3600);
                auth.expires_at_ms = now_ms() + exp * 1000;
                let _ = save_auth(app_data_dir, &auth);
            }
        }
    }
    Ok(auth)
}

async fn list_children(
    client: &reqwest::Client,
    token: &str,
    parent_id: &str,
    only_folders: bool,
) -> Result<Vec<DriveFileMeta>, String> {
    let mut all = Vec::new();
    let mut page_token: Option<String> = None;

    let q = if only_folders {
        format!(
            "'{}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
            parent_id.replace('\'', "\\'")
        )
    } else {
        format!(
            "'{}' in parents and trashed = false",
            parent_id.replace('\'', "\\'")
        )
    };

    loop {
        let mut req = client
            .get(format!("{}/files", DRIVE_API))
            .bearer_auth(token)
            .query(&[
                ("q", q.as_str()),
                ("fields", "nextPageToken,files(id,name,mimeType,size)"),
                ("pageSize", "200"),
                ("orderBy", "folder,name_natural"),
                ("supportsAllDrives", "true"),
                ("includeItemsFromAllDrives", "true"),
            ]);
        if let Some(ref pt) = page_token {
            req = req.query(&[("pageToken", pt.as_str())]);
        }
        let res = req.send().await.map_err(|e| e.to_string())?;
        if !res.status().is_success() {
            let status = res.status().as_u16();
            let txt = res.text().await.unwrap_or_default();
            return Err(format!("Google Drive API error ({}): {}", status, txt));
        }
        let json: Value = res.json().await.map_err(|e| e.to_string())?;
        if let Some(arr) = json.get("files").and_then(|v| v.as_array()) {
            for item in arr {
                if let Ok(meta) = serde_json::from_value::<DriveFileMeta>(item.clone()) {
                    all.push(meta);
                }
            }
        }
        page_token = json
            .get("nextPageToken")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        if page_token.is_none() {
            break;
        }
    }
    Ok(all)
}

pub async fn list_folders(
    app_data_dir: &Path,
    parent_id: Option<String>,
) -> Result<Vec<DriveFolderItem>, String> {
    let auth = ensure_fresh_token_async(app_data_dir).await?;
    let client = reqwest::Client::new();
    let pid = parent_id.unwrap_or_else(|| "root".to_string());
    let items = list_children(&client, &auth.access_token, &pid, true).await?;
    Ok(items
        .into_iter()
        .filter(|f| !f.name.starts_with('.'))
        .map(|f| DriveFolderItem {
            id: f.id,
            name: f.name,
        })
        .collect())
}

const HTTP_RANGE_BLOCK_SIZE: u64 = 64 * 1024;
const HTTP_RANGE_MAX_BLOCKS: usize = 64;

/// Pure-Rust `Read + Seek` adapter over Google Drive HTTP Range requests (zero ffprobe/ffmpeg).
struct DriveRangeReader {
    client: reqwest::blocking::Client,
    url: String,
    token: String,
    len: u64,
    pos: u64,
    blocks: HashMap<u64, Vec<u8>>,
}

impl DriveRangeReader {
    fn new(file_id: &str, token: &str, len: u64) -> Self {
        Self {
            client: reqwest::blocking::Client::new(),
            url: format!("{}/files/{}?alt=media&supportsAllDrives=true", DRIVE_API, file_id),
            token: token.to_string(),
            len,
            pos: 0,
            blocks: HashMap::new(),
        }
    }

    fn fetch_block(&mut self, block_idx: u64) -> std::io::Result<&[u8]> {
        if !self.blocks.contains_key(&block_idx) {
            if self.blocks.len() >= HTTP_RANGE_MAX_BLOCKS {
                self.blocks.clear();
            }
            let start = block_idx * HTTP_RANGE_BLOCK_SIZE;
            if start >= self.len {
                return Ok(&[]);
            }
            let end = (start + HTTP_RANGE_BLOCK_SIZE - 1).min(self.len.saturating_sub(1));
            let res = self
                .client
                .get(&self.url)
                .bearer_auth(&self.token)
                .header(header::RANGE, format!("bytes={}-{}", start, end))
                .send()
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?;
            if !res.status().is_success() {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    format!("HTTP {}", res.status().as_u16()),
                ));
            }
            let bytes = res
                .bytes()
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?
                .to_vec();
            self.blocks.insert(block_idx, bytes);
        }
        Ok(self.blocks.get(&block_idx).map(|v| v.as_slice()).unwrap_or(&[]))
    }
}

impl Read for DriveRangeReader {
    fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
        if self.pos >= self.len || out.is_empty() {
            return Ok(0);
        }
        let block_idx = self.pos / HTTP_RANGE_BLOCK_SIZE;
        let offset_in_block = (self.pos % HTTP_RANGE_BLOCK_SIZE) as usize;
        let block = self.fetch_block(block_idx)?;
        if offset_in_block >= block.len() {
            return Ok(0);
        }
        let avail = block.len() - offset_in_block;
        let to_copy = avail.min(out.len());
        out[..to_copy].copy_from_slice(&block[offset_in_block..offset_in_block + to_copy]);
        self.pos += to_copy as u64;
        Ok(to_copy)
    }
}

impl Seek for DriveRangeReader {
    fn seek(&mut self, style: SeekFrom) -> std::io::Result<u64> {
        let next = match style {
            SeekFrom::Start(o) => o as i128,
            SeekFrom::End(o) => self.len as i128 + o as i128,
            SeekFrom::Current(o) => self.pos as i128 + o as i128,
        };
        if next < 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "negative seek",
            ));
        }
        self.pos = (next as u64).min(self.len);
        Ok(self.pos)
    }
}

fn probe_gdrive_audio(
    file: &DriveFileMeta,
    token: &str,
    cache_dir: &Path,
) -> AudioFileMeta {
    let cached = cache_dir.join(&file.id);
    if cached.exists() && cached.is_file() {
        if let Ok(f) = fs::File::open(&cached) {
            let mut reader = std::io::BufReader::with_capacity(64 * 1024, f);
            return audio_meta::probe_reader(&mut reader, &file.name, true);
        }
    }
    let size_bytes = file
        .size
        .as_deref()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    if size_bytes == 0 {
        return AudioFileMeta::default();
    }
    let mut reader = DriveRangeReader::new(&file.id, token, size_bytes);
    audio_meta::probe_reader(&mut reader, &file.name, false)
}

fn download_cover_blocking(
    file_id: &str,
    ext: &str,
    token: &str,
    covers_dir: &Path,
) -> Option<PathBuf> {
    let _ = fs::create_dir_all(covers_dir);
    let out_path = covers_dir.join(format!("gdrive-{}.{}", file_id, ext));
    if out_path.exists() && fs::metadata(&out_path).map(|m| m.len() > 200).unwrap_or(false) {
        return Some(out_path);
    }
    let client = reqwest::blocking::Client::new();
    let res = client
        .get(format!("{}/files/{}?alt=media&supportsAllDrives=true", DRIVE_API, file_id))
        .bearer_auth(token)
        .send()
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let bytes = res.bytes().ok()?;
    if bytes.len() > 200 && fs::write(&out_path, &bytes).is_ok() {
        return Some(out_path);
    }
    None
}

fn find_drive_cover(files: &[DriveFileMeta]) -> Option<&DriveFileMeta> {
    for want in COVER_NAMES {
        if let Some(hit) = files.iter().find(|f| f.name.eq_ignore_ascii_case(want)) {
            return Some(hit);
        }
    }
    files.iter().find(|f| {
        let lower = f.name.to_ascii_lowercase();
        lower.ends_with(".jpg") || lower.ends_with(".jpeg") || lower.ends_with(".png") || lower.ends_with(".webp")
    })
}

enum DriveBookJob {
    Single {
        file: DriveFileMeta,
        cover: Option<DriveFileMeta>,
        root_folder_id: String,
    },
    Multi {
        dir_id: String,
        dir_name: String,
        files: Vec<DriveFileMeta>,
        cover: Option<DriveFileMeta>,
        root_folder_id: String,
    },
}

/// Scans a Google Drive folder recursively, computes Voice-compatible SHA-256 `syncKey`s,
/// caches cover images, and probes chapters/durations via pure-Rust HTTP range reading in parallel.
pub async fn scan_folder(
    app_data_dir: &Path,
    covers_dir: &Path,
    folder_id: String,
    folder_name: String,
) -> Result<Vec<Book>, String> {
    let mut auth = ensure_fresh_token_async(app_data_dir).await?;
    auth.folder_id = Some(folder_id.clone());
    auth.folder_name = Some(folder_name.clone());
    let _ = save_auth(app_data_dir, &auth);

    let client = reqwest::Client::new();
    let mut queue = VecDeque::new();
    let mut visited = HashSet::new();
    let mut jobs = Vec::new();
    queue.push_back((folder_id.clone(), folder_name.clone()));

    while let Some((cur_id, cur_name)) = queue.pop_front() {
        if !visited.insert(cur_id.clone()) {
            continue;
        }
        let entries = list_children(&client, &auth.access_token, &cur_id, false).await?;
        let mut subdirs = Vec::new();
        let mut audio_files = Vec::new();
        let mut other_files = Vec::new();

        for ent in entries {
            if ent.name.starts_with('.') {
                continue;
            }
            if ent.mime_type == "application/vnd.google-apps.folder" {
                subdirs.push(ent);
            } else if is_audio_name(&ent.name) {
                audio_files.push(ent);
            } else {
                other_files.push(ent);
            }
        }

        let cover = find_drive_cover(&other_files).cloned();

        if !audio_files.is_empty() {
            let all_m4b = audio_files
                .iter()
                .all(|f| f.name.to_ascii_lowercase().ends_with(".m4b"));
            if cur_id == folder_id && (!subdirs.is_empty() || all_m4b) {
                audio_files.sort_by(|a, b| natural_cmp(&a.name, &b.name));
                for f in audio_files {
                    jobs.push(DriveBookJob::Single {
                        file: f,
                        cover: cover.clone(),
                        root_folder_id: folder_id.clone(),
                    });
                }
            } else if audio_files.len() == 1 {
                jobs.push(DriveBookJob::Single {
                    file: audio_files.remove(0),
                    cover,
                    root_folder_id: folder_id.clone(),
                });
            } else {
                audio_files.sort_by(|a, b| natural_cmp(&a.name, &b.name));
                jobs.push(DriveBookJob::Multi {
                    dir_id: cur_id.clone(),
                    dir_name: cur_name.clone(),
                    files: audio_files,
                    cover,
                    root_folder_id: folder_id.clone(),
                });
            }
        }

        subdirs.sort_by(|a, b| natural_cmp(&a.name, &b.name));
        for sd in subdirs {
            queue.push_back((sd.id, sd.name));
        }
    }

    let token = auth.access_token.clone();
    let covers = covers_dir.to_path_buf();
    let cache_dir = gdrive_cache_dir(app_data_dir);

    let books = tokio::task::spawn_blocking(move || {
        std::thread::scope(|s| {
            let handles: Vec<_> = jobs
                .into_iter()
                .map(|job| {
                    let tok = token.clone();
                    let cd = covers.clone();
                    let cache = cache_dir.clone();
                    s.spawn(move || build_drive_book(job, &tok, &cd, &cache))
                })
                .collect();
            handles.into_iter().filter_map(|h| h.join().ok()).collect()
        })
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok(books)
}

fn build_drive_book(
    job: DriveBookJob,
    token: &str,
    covers_dir: &Path,
    cache_dir: &Path,
) -> Book {
    match job {
        DriveBookJob::Single {
            file,
            cover,
            root_folder_id,
        } => {
            let meta = probe_gdrive_audio(&file, token, cache_dir);
            let duration_ms = if meta.duration_ms > 0 {
                meta.duration_ms.max(1000)
            } else {
                1_800_000
            };

            let title = meta.best_book_title(clean_stem(Path::new(&file.name)));
            let author = meta.best_author();
            let series = meta.series.clone();
            let id = format!("gdrive-{}", fnv1a_hex(&file.id));
            let media_url = encode_gdrive_media_url(&file.id);
            let size_bytes = file.size.as_deref().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let sync_key = compute_sync_key(&[(file.name.clone(), size_bytes)]);
            let downloaded = cache_dir.join(&file.id).exists();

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
                    remote_file_id: Some(file.id.clone()),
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
                    remote_file_id: Some(file.id.clone()),
                });
            }

            let cover_path = cover
                .and_then(|c| {
                    let ext = Path::new(&c.name)
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("jpg");
                    download_cover_blocking(&c.id, ext, token, covers_dir)
                })
                .or_else(|| {
                    meta.cover.as_ref().and_then(|c| {
                        audio_meta::save_cover_bytes(c, &format!("gdrive-emb-{}", file.id), covers_dir)
                    })
                });
            let cover_seed = cover_path
                .as_deref()
                .and_then(crate::engine::extract_cover_seed_from_file);
            let cover_url = cover_path.as_deref().map(crate::encode_media_url);

            Book {
                id,
                sync_key,
                title,
                author,
                series,
                cover_url,
                cover_seed,
                duration_ms,
                position_ms: 0,
                playback_speed: 1.0,
                skip_silence: false,
                gain_db: 0,
                chapters,
                source: "gdrive".to_string(),
                folder_path: Some(format!("gdrive:{}", root_folder_id)),
                file_path: Some(file.id),
                added_at: now_ms(),
                last_played_at: 0,
                hidden: false,
                downloaded: Some(downloaded),
            }
        }
        DriveBookJob::Multi {
            dir_id,
            dir_name,
            files,
            cover,
            root_folder_id,
        } => {
            let id = format!("gdrive-{}", fnv1a_hex(&dir_id));
            let probed: Vec<AudioFileMeta> = std::thread::scope(|s| {
                let handles: Vec<_> = files
                    .iter()
                    .map(|f| s.spawn(move || probe_gdrive_audio(f, token, cache_dir)))
                    .collect();
                handles
                    .into_iter()
                    .map(|h| h.join().unwrap_or_default())
                    .collect()
            });

            let mut title = dir_name;
            let mut author = None;
            let mut series = None;
            let mut chapters = Vec::with_capacity(files.len());
            let mut fingerprints = Vec::with_capacity(files.len());
            let mut cursor_ms = 0u64;
            let mut all_downloaded = true;

            for (i, (file, meta)) in files.iter().zip(probed.iter()).enumerate() {
                if !cache_dir.join(&file.id).exists() {
                    all_downloaded = false;
                }
                let size_bytes = file.size.as_deref().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
                fingerprints.push((file.name.clone(), size_bytes));

                if i == 0 {
                    if let Some(ref alb) = meta.album {
                        title = alb.clone();
                    }
                    author = meta.best_author();
                    series = meta.series.clone();
                }
                let dur_ms = if meta.duration_ms > 0 {
                    meta.duration_ms.max(1000)
                } else {
                    600_000
                };
                let ch_name = meta
                    .title
                    .clone()
                    .unwrap_or_else(|| clean_stem(Path::new(&file.name)));

                chapters.push(Chapter {
                    id: format!("{}-ch-{}", id, i),
                    name: ch_name,
                    start_ms: cursor_ms,
                    duration_ms: dur_ms,
                    file_url: encode_gdrive_media_url(&file.id),
                    file_offset_ms: 0,
                    file_index: i,
                    remote_file_id: Some(file.id.clone()),
                });
                cursor_ms += dur_ms;
            }

            let sync_key = compute_sync_key(&fingerprints);
            let first_file_id = files.first().map(|f| f.id.as_str()).unwrap_or(&id);
            let cover_path = cover
                .and_then(|c| {
                    let ext = Path::new(&c.name)
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("jpg");
                    download_cover_blocking(&c.id, ext, token, covers_dir)
                })
                .or_else(|| {
                    probed
                        .iter()
                        .find_map(|m| m.cover.as_ref())
                        .and_then(|c| {
                            audio_meta::save_cover_bytes(
                                c,
                                &format!("gdrive-emb-{}", first_file_id),
                                covers_dir,
                            )
                        })
                });
            let cover_seed = cover_path
                .as_deref()
                .and_then(crate::engine::extract_cover_seed_from_file);
            let cover_url = cover_path.as_deref().map(crate::encode_media_url);

            Book {
                id,
                sync_key,
                title,
                author,
                series,
                cover_url,
                cover_seed,
                duration_ms: cursor_ms.max(1000),
                position_ms: 0,
                playback_speed: 1.0,
                skip_silence: false,
                gain_db: 0,
                chapters,
                source: "gdrive".to_string(),
                folder_path: Some(format!("gdrive:{}", root_folder_id)),
                file_path: Some(dir_id),
                added_at: now_ms(),
                last_played_at: 0,
                hidden: false,
                downloaded: Some(all_downloaded),
            }
        }
    }
}

/// Streams a Google Drive audio file via HTTP 206 Partial Content (or from local offline cache).
pub fn stream_gdrive_media(
    app_data_dir: &Path,
    file_id: &str,
    range_header: Option<&str>,
) -> Response<Vec<u8>> {
    if file_id.is_empty()
        || !file_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Response::builder()
            .status(StatusCode::BAD_REQUEST)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(b"Invalid Google Drive file id".to_vec())
            .unwrap();
    }

    // 1. Serve instantly from local offline cache if downloaded!
    let cached = gdrive_cache_dir(app_data_dir).join(file_id);
    if cached.exists() && cached.is_file() {
        return crate::serve_local_file(&cached, range_header);
    }

    // 2. Otherwise stream byte-ranges directly from Google Drive API v3!
    let Ok(auth) = ensure_fresh_token_blocking(app_data_dir) else {
        return Response::builder()
            .status(StatusCode::UNAUTHORIZED)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(b"Google Drive unauthorized".to_vec())
            .unwrap();
    };

    let client = reqwest::blocking::Client::new();
    let url = format!("{}/files/{}?alt=media&supportsAllDrives=true", DRIVE_API, file_id);
    let mut req = client.get(&url).bearer_auth(&auth.access_token);

    // Clamp open-ended Range requests to 2 MiB chunks for snappy seeking
    if let Some(rh) = range_header {
        if let Some(spec) = rh.strip_prefix("bytes=") {
            let mut parts = spec.splitn(2, '-');
            let start = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let end_opt = parts.next().filter(|s| !s.is_empty()).and_then(|s| s.parse::<u64>().ok());
            let clamped_range = match end_opt {
                Some(e) => format!("bytes={}-{}", start, e.min(start + 2 * 1024 * 1024)),
                None => format!("bytes={}-{}", start, start + 2 * 1024 * 1024 - 1),
            };
            req = req.header(header::RANGE, clamped_range);
        } else {
            req = req.header(header::RANGE, rh);
        }
    } else {
        req = req.header(header::RANGE, "bytes=0-2097151");
    }

    let Ok(upstream) = req.send() else {
        return Response::builder()
            .status(StatusCode::BAD_GATEWAY)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(b"Google Drive stream error".to_vec())
            .unwrap();
    };

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::OK);
    let content_type = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("audio/mpeg")
        .to_string();
    let content_range = upstream
        .headers()
        .get(header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let bytes = upstream.bytes().map(|b| b.to_vec()).unwrap_or_default();
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, bytes.len().to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    if let Some(cr) = content_range {
        builder = builder.header(header::CONTENT_RANGE, cr);
    }
    builder.body(bytes).unwrap()
}

/// Downloads all audio files of a Google Drive book into local offline cache.
pub async fn download_files_offline(
    app_data_dir: &Path,
    file_ids: Vec<String>,
) -> Result<usize, String> {
    let auth = ensure_fresh_token_async(app_data_dir).await?;
    let cache = gdrive_cache_dir(app_data_dir);
    let client = reqwest::Client::new();
    let mut downloaded = 0usize;

    let unique: HashSet<String> = file_ids.into_iter().collect();
    for fid in unique {
        let target = cache.join(&fid);
        if target.exists() {
            downloaded += 1;
            continue;
        }
        let res = client
            .get(format!("{}/files/{}?alt=media&supportsAllDrives=true", DRIVE_API, fid))
            .bearer_auth(&auth.access_token)
            .send()
            .await
            .map_err(|e| format!("Download failed: {}", e))?;
        if !res.status().is_success() {
            return Err(format!("Google Drive download error ({})", res.status().as_u16()));
        }
        let bytes = res.bytes().await.map_err(|e| e.to_string())?;
        let tmp = cache.join(format!(".{}.part", fid));
        fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
        downloaded += 1;
    }
    Ok(downloaded)
}

// ============================================================================
// Google Drive `.voice/sync-<deviceId>.json` Cross-Device Sync
// ============================================================================

async fn find_or_create_voice_dir(
    client: &reqwest::Client,
    token: &str,
    folder_id: &str,
    create_if_missing: bool,
) -> Result<Option<String>, String> {
    let q = format!(
        "'{}' in parents and name = '{}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
        folder_id.replace('\'', "\\'"),
        VOICE_SYNC_DIR
    );
    let res = client
        .get(format!("{}/files", DRIVE_API))
        .bearer_auth(token)
        .query(&[
            ("q", q.as_str()),
            ("fields", "files(id,name)"),
            ("supportsAllDrives", "true"),
            ("includeItemsFromAllDrives", "true"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let json: Value = res.json().await.map_err(|e| e.to_string())?;
    if let Some(id) = json
        .pointer("/files/0/id")
        .and_then(|v| v.as_str())
    {
        return Ok(Some(id.to_string()));
    }
    if !create_if_missing {
        return Ok(None);
    }

    let create_res = client
        .post(format!("{}/files?supportsAllDrives=true", DRIVE_API))
        .bearer_auth(token)
        .json(&serde_json::json!({
            "name": VOICE_SYNC_DIR,
            "mimeType": "application/vnd.google-apps.folder",
            "parents": [folder_id]
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !create_res.status().is_success() {
        return Err(format!("Could not create .voice folder on Drive ({})", create_res.status().as_u16()));
    }
    let created: Value = create_res.json().await.map_err(|e| e.to_string())?;
    Ok(created.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()))
}

pub async fn read_gdrive_sync_files(
    app_data_dir: &Path,
    folder_id: &str,
) -> Result<HashMap<String, SyncFile>, String> {
    let auth = ensure_fresh_token_async(app_data_dir).await?;
    let client = reqwest::Client::new();
    let Some(voice_dir_id) = find_or_create_voice_dir(&client, &auth.access_token, folder_id, false).await? else {
        return Ok(HashMap::new());
    };
    let children = list_children(&client, &auth.access_token, &voice_dir_id, false).await?;
    let mut out = HashMap::new();
    for ch in children {
        if !(ch.name.starts_with("sync-") && ch.name.ends_with(".json")) {
            continue;
        }
        if let Ok(res) = client
            .get(format!("{}/files/{}?alt=media&supportsAllDrives=true", DRIVE_API, ch.id))
            .bearer_auth(&auth.access_token)
            .send()
            .await
        {
            if res.status().is_success() {
                if let Ok(txt) = res.text().await {
                    if let Some(parsed) = parse_sync_file(&txt) {
                        out.insert(ch.name, parsed);
                    }
                }
            }
        }
    }
    Ok(out)
}

pub async fn write_gdrive_sync_file(
    app_data_dir: &Path,
    folder_id: &str,
    device_id: &str,
    file: &SyncFile,
) -> Result<(), String> {
    let auth = ensure_fresh_token_async(app_data_dir).await?;
    let client = reqwest::Client::new();
    let voice_dir_id = find_or_create_voice_dir(&client, &auth.access_token, folder_id, true)
        .await?
        .ok_or_else(|| "Failed to resolve .voice directory on Google Drive".to_string())?;
    let name = own_sync_filename(device_id);
    let body_json = serde_json::to_string_pretty(file).map_err(|e| e.to_string())?;

    // Check if our device's sync file already exists in `.voice`
    let children = list_children(&client, &auth.access_token, &voice_dir_id, false).await?;
    if let Some(existing) = children.iter().find(|c| c.name == name) {
        let res = client
            .patch(format!(
                "{}/files/{}?uploadType=media&supportsAllDrives=true",
                DRIVE_UPLOAD_API, existing.id
            ))
            .bearer_auth(&auth.access_token)
            .header(header::CONTENT_TYPE, "application/json")
            .body(body_json)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !res.status().is_success() {
            return Err(format!("Drive sync update failed ({})", res.status().as_u16()));
        }
        return Ok(());
    }

    // Create new multipart upload in `.voice`
    let boundary = format!("voice_sync_{}", Uuid::new_v4().simple());
    let meta = serde_json::json!({
        "name": name,
        "parents": [voice_dir_id],
        "mimeType": "application/json"
    })
    .to_string();
    let multipart = format!(
        "--{b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{b}\r\nContent-Type: application/json\r\n\r\n{body}\r\n--{b}--",
        b = boundary,
        meta = meta,
        body = body_json
    );
    let res = client
        .post(format!(
            "{}/files?uploadType=multipart&supportsAllDrives=true",
            DRIVE_UPLOAD_API
        ))
        .bearer_auth(&auth.access_token)
        .header(
            header::CONTENT_TYPE,
            format!("multipart/related; boundary={}", boundary),
        )
        .body(multipart)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Drive sync upload failed ({})", res.status().as_u16()));
    }
    Ok(())
}
