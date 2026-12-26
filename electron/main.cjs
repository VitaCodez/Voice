const { app, BrowserWindow, dialog, ipcMain, protocol, shell } = require("electron");
const { execFile } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");

const AUDIO_EXTS = new Set([".mp3", ".m4b", ".m4a", ".ogg", ".opus", ".flac", ".wav", ".aac", ".webm"]);
const COVER_NAMES = ["cover.jpg", "cover.jpeg", "cover.png", "cover.webp", "folder.jpg", "folder.png", "front.jpg", "front.png"];

const MIME_MAP = {
  ".mp3": "audio/mpeg",
  ".m4b": "audio/mp4",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: "voice-media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow = null;

function stateFilePath() {
  return path.join(app.getPath("userData"), "voice-state.json");
}

function coversCacheDir() {
  const dir = path.join(app.getPath("userData"), "covers");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function encodeMediaUrl(filePath) {
  return "voice-media://local/" + encodeURIComponent(filePath);
}

function decodeMediaUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const encoded = u.pathname.replace(/^\/+/, "");
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

function execFileAsync(bin, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, stdout: "", stderr: String(err.message || stderr) });
      resolve({ ok: true, stdout, stderr });
    });
  });
}

async function probeAudioFile(filePath) {
  const res = await execFileAsync("ffprobe", [
    "-v", "quiet",
    "-print_format", "json",
    "-show_format",
    "-show_chapters",
    "-show_streams",
    filePath,
  ]);
  if (!res.ok) return null;
  try {
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
}

async function extractEmbeddedCover(filePath, bookHash) {
  const outPath = path.join(coversCacheDir(), `${bookHash}.jpg`);
  if (fs.existsSync(outPath)) return outPath;
  const res = await execFileAsync("ffmpeg", [
    "-y",
    "-v", "quiet",
    "-i", filePath,
    "-an",
    "-vcodec", "mjpeg",
    "-frames:v", "1",
    "-vf", "scale=512:-1",
    outPath,
  ], 10000);
  if (res.ok && fs.existsSync(outPath) && fs.statSync(outPath).size > 200) {
    return outPath;
  }
  try { fs.rmSync(outPath, { force: true }); } catch {}
  return null;
}

function findFolderCover(dirPath) {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const want of COVER_NAMES) {
      const hit = entries.find((e) => e.isFile() && e.name.toLowerCase() === want);
      if (hit) return path.join(dirPath, hit.name);
    }
    const anyImg = entries.find((e) => e.isFile() && /\.(jpe?g|png|webp)$/i.test(e.name));
    if (anyImg) return path.join(dirPath, anyImg.name);
  } catch {}
  return null;
}

function naturalSort(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function hashStr(s) {
  return crypto.createHash("sha1").update(s).digest("hex").slice(0, 14);
}

function cleanName(name) {
  return name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
}

async function buildSingleFileBook(filePath, folderRoot) {
  const probe = await probeAudioFile(filePath);
  const tags = probe?.format?.tags || {};
  const tagGet = (...keys) => {
    for (const k of keys) {
      const hit = Object.keys(tags).find((tk) => tk.toLowerCase() === k.toLowerCase());
      if (hit && tags[hit]) return String(tags[hit]).trim();
    }
    return null;
  };

  const durationSec = Number(probe?.format?.duration || 0);
  const durationMs = Math.max(1000, Math.round(durationSec * 1000));
  const title = tagGet("album", "title") || cleanName(path.basename(filePath));
  const author = tagGet("artist", "album_artist", "composer", "author") || null;
  const series = tagGet("series", "grouping") || null;
  const id = "local-" + hashStr(filePath);
  const mediaUrl = encodeMediaUrl(filePath);

  let chapters = [];
  if (Array.isArray(probe?.chapters) && probe.chapters.length > 0) {
    chapters = probe.chapters.map((ch, idx) => {
      const startMs = Math.max(0, Math.round(Number(ch.start_time || 0) * 1000));
      const endMs = Math.max(startMs + 500, Math.round(Number(ch.end_time || durationSec) * 1000));
      const chName = ch.tags?.title || ch.tags?.TITLE || `Chapter ${idx + 1}`;
      return {
        id: `${id}-ch-${idx}`,
        name: String(chName),
        startMs,
        durationMs: endMs - startMs,
        fileUrl: mediaUrl,
        fileOffsetMs: startMs,
      };
    });
  } else {
    chapters = [
      {
        id: `${id}-ch-0`,
        name: title,
        startMs: 0,
        durationMs,
        fileUrl: mediaUrl,
        fileOffsetMs: 0,
      },
    ];
  }

  let coverPath = await extractEmbeddedCover(filePath, id);
  if (!coverPath) coverPath = findFolderCover(path.dirname(filePath));

  return {
    id,
    title,
    author,
    series,
    coverUrl: coverPath ? encodeMediaUrl(coverPath) : null,
    durationMs,
    positionMs: 0,
    playbackSpeed: 1.0,
    skipSilence: false,
    gainDb: 0,
    chapters,
    source: "local",
    folderPath: folderRoot,
    filePath,
    addedAt: Date.now(),
    lastPlayedAt: 0,
    hidden: false,
  };
}

async function buildMultiFileBook(dirPath, audioFiles, folderRoot) {
  const sorted = [...audioFiles].sort((a, b) => naturalSort(path.basename(a), path.basename(b)));
  const id = "local-" + hashStr(dirPath);
  const chapters = [];
  let cursorMs = 0;
  let bookTitle = path.basename(dirPath);
  let author = null;
  let series = null;
  let embeddedCover = null;

  for (let i = 0; i < sorted.length; i++) {
    const file = sorted[i];
    const probe = await probeAudioFile(file);
    const tags = probe?.format?.tags || {};
    const tagGet = (...keys) => {
      for (const k of keys) {
        const hit = Object.keys(tags).find((tk) => tk.toLowerCase() === k.toLowerCase());
        if (hit && tags[hit]) return String(tags[hit]).trim();
      }
      return null;
    };
    if (i === 0) {
      bookTitle = tagGet("album") || path.basename(dirPath);
      author = tagGet("album_artist", "artist", "author") || null;
      series = tagGet("series", "grouping") || null;
      embeddedCover = await extractEmbeddedCover(file, id);
    }
    const durMs = Math.max(1000, Math.round(Number(probe?.format?.duration || 60) * 1000));
    const chName = tagGet("title") || cleanName(path.basename(file));
    chapters.push({
      id: `${id}-ch-${i}`,
      name: chName,
      startMs: cursorMs,
      durationMs: durMs,
      fileUrl: encodeMediaUrl(file),
      fileOffsetMs: 0,
    });
    cursorMs += durMs;
  }

  const coverPath = findFolderCover(dirPath) || embeddedCover;

  return {
    id,
    title: bookTitle,
    author,
    series,
    coverUrl: coverPath ? encodeMediaUrl(coverPath) : null,
    durationMs: Math.max(1000, cursorMs),
    positionMs: 0,
    playbackSpeed: 1.0,
    skipSilence: false,
    gainDb: 0,
    chapters,
    source: "local",
    folderPath: folderRoot,
    filePath: dirPath,
    addedAt: Date.now(),
    lastPlayedAt: 0,
    hidden: false,
  };
}

async function scanDirectory(rootDir) {
  const books = [];
  const queue = [rootDir];
  const visited = new Set();

  while (queue.length > 0) {
    const dir = queue.shift();
    if (visited.has(dir)) continue;
    visited.add(dir);

    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    const subdirs = [];
    const audioFiles = [];
    for (const ent of entries) {
      if (ent.name.startsWith(".")) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        subdirs.push(full);
      } else if (ent.isFile() && AUDIO_EXTS.has(path.extname(ent.name).toLowerCase())) {
        audioFiles.push(full);
      }
    }

    if (audioFiles.length > 0) {
      // Root folder directly containing loose files -> each file is its own book if subdirs also exist or single-file m4b
      if (dir === rootDir && (subdirs.length > 0 || audioFiles.every((f) => path.extname(f).toLowerCase() === ".m4b"))) {
        for (const f of audioFiles.sort(naturalSort)) {
          books.push(await buildSingleFileBook(f, rootDir));
        }
      } else if (audioFiles.length === 1) {
        books.push(await buildSingleFileBook(audioFiles[0], rootDir));
      } else {
        books.push(await buildMultiFileBook(dir, audioFiles, rootDir));
      }
    }

    for (const sd of subdirs.sort(naturalSort)) {
      queue.push(sd);
    }
  }

  return books;
}

function registerMediaProtocol() {
  protocol.handle("voice-media", async (request) => {
    const filePath = decodeMediaUrl(request.url);
    if (!filePath || !fs.existsSync(filePath)) {
      return new Response("Not Found", { status: 404 });
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_MAP[ext] || "application/octet-stream";
    const range = request.headers.get("range");

    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
        if (start >= total || start > end) {
          return new Response(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${total}` },
          });
        }
        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(filePath, { start, end });
        return new Response(Readable.toWeb(nodeStream), {
          status: 206,
          headers: {
            "Content-Type": contentType,
            "Content-Length": String(chunkSize),
            "Content-Range": `bytes ${start}-${end}/${total}`,
            "Accept-Ranges": "bytes",
          },
        });
      }
    }

    const nodeStream = fs.createReadStream(filePath);
    return new Response(Readable.toWeb(nodeStream), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(total),
        "Accept-Ranges": "bytes",
      },
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: "#f8f9ff",
    title: "Voice",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#f8f9ff",
      symbolColor: "#191c22",
      height: 40,
    },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const devUrl = process.env.VOICE_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

app.whenReady().then(() => {
  registerMediaProtocol();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// ============================================================================
// IPC Handlers
// ============================================================================

ipcMain.handle("voice:setTitleBarColors", (_ev, { backgroundColor, symbolColor }) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.setBackgroundColor(backgroundColor);
    if (typeof mainWindow.setTitleBarOverlay === "function") {
      mainWindow.setTitleBarOverlay({
        color: backgroundColor,
        symbolColor,
        height: 40,
      });
    }
  } catch {}
});

ipcMain.handle("voice:loadState", async () => {
  try {
    const p = stateFilePath();
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
});

ipcMain.handle("voice:saveState", async (_ev, state) => {
  try {
    const p = stateFilePath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(state, null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle("voice:pickFolder", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Select Audiobook Folder",
    properties: ["openDirectory"],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

ipcMain.handle("voice:pickAudioFiles", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Import Audiobook Files",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Audiobooks", extensions: ["m4b", "mp3", "m4a", "ogg", "opus", "flac", "wav", "aac"] },
    ],
  });
  if (res.canceled || res.filePaths.length === 0) return [];
  const books = [];
  for (const fp of res.filePaths) {
    books.push(await buildSingleFileBook(fp, path.dirname(fp)));
  }
  return books;
});

ipcMain.handle("voice:scanFolder", async (_ev, folderPath) => {
  if (!folderPath || !fs.existsSync(folderPath)) return [];
  return scanDirectory(folderPath);
});

ipcMain.handle("voice:importDroppedPaths", async (_ev, paths) => {
  const books = [];
  for (const p of paths || []) {
    if (!p || !fs.existsSync(p)) continue;
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      const found = await scanDirectory(p);
      books.push(...found);
    } else if (st.isFile() && AUDIO_EXTS.has(path.extname(p).toLowerCase())) {
      books.push(await buildSingleFileBook(p, path.dirname(p)));
    }
  }
  return books;
});

ipcMain.handle("voice:openExternal", async (_ev, targetUrl) => {
  if (typeof targetUrl === "string" && /^https?:\/\//i.test(targetUrl)) {
    await shell.openExternal(targetUrl);
  }
});

// Audiobookshelf REST API client
ipcMain.handle("voice:absLogin", async (_ev, { serverUrl, username, password }) => {
  const base = String(serverUrl || "").trim().replace(/\/+$/, "");
  if (!base) throw new Error("Server URL is required");
  const url = /^https?:\/\//i.test(base) ? base : `https://${base}`;
  const res = await fetch(`${url}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error(`Login failed (${res.status})`);
  const data = await res.json();
  return {
    serverUrl: url,
    token: data?.user?.token || "",
    username: data?.user?.username || username,
  };
});

ipcMain.handle("voice:absFetchBooks", async (_ev, { serverUrl, token }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const libsRes = await fetch(`${serverUrl}/api/libraries`, { headers });
  if (!libsRes.ok) throw new Error(`Failed to fetch libraries (${libsRes.status})`);
  const libsData = await libsRes.json();
  const libs = (libsData?.libraries || []).filter((l) => l.mediaType === "book");
  const books = [];

  for (const lib of libs) {
    const itemsRes = await fetch(`${serverUrl}/api/libraries/${lib.id}/items?limit=100`, { headers });
    if (!itemsRes.ok) continue;
    const itemsData = await itemsRes.json();
    for (const item of itemsData?.results || []) {
      const meta = item?.media?.metadata || {};
      const durMs = Math.max(1000, Math.round(Number(item?.media?.duration || 3600) * 1000));
      const rawChaps = Array.isArray(item?.media?.chapters) ? item.media.chapters : [];
      const streamUrl = `${serverUrl}/api/items/${item.id}/file/0?token=${encodeURIComponent(token)}`;
      const chapters = rawChaps.length > 0
        ? rawChaps.map((ch, idx) => ({
            id: `abs-${item.id}-ch-${idx}`,
            name: ch.title || `Chapter ${idx + 1}`,
            startMs: Math.round(Number(ch.start || 0) * 1000),
            durationMs: Math.max(1000, Math.round((Number(ch.end || 0) - Number(ch.start || 0)) * 1000)),
            fileUrl: streamUrl,
            fileOffsetMs: Math.round(Number(ch.start || 0) * 1000),
          }))
        : [
            {
              id: `abs-${item.id}-ch-0`,
              name: meta.title || "Audiobook",
              startMs: 0,
              durationMs: durMs,
              fileUrl: streamUrl,
              fileOffsetMs: 0,
            },
          ];

      books.push({
        id: `abs-${item.id}`,
        title: meta.title || "Untitled",
        author: meta.authorName || null,
        series: meta.seriesName || null,
        coverUrl: `${serverUrl}/api/items/${item.id}/cover?token=${encodeURIComponent(token)}`,
        durationMs: durMs,
        positionMs: 0,
        playbackSpeed: 1.0,
        skipSilence: false,
        gainDb: 0,
        chapters,
        source: "audiobookshelf",
        folderPath: serverUrl,
        filePath: item.id,
        addedAt: Date.now(),
        lastPlayedAt: 0,
        hidden: false,
      });
    }
  }
  return books;
});
