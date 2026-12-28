<div align="center">
  <img src="src/assets/logo.svg" alt="Voice Desktop logo" width="84" />
  <h1>Voice Desktop</h1>
  <p>
    A fast, lightweight, standalone Windows desktop port of
    <a href="https://github.com/PaulWoitaschek/Voice">Voice Audiobook Player</a>
    built with <strong>Tauri 2</strong> and <strong>Rust</strong>.
  </p>
  <p>
    <a href="https://github.com/VitaCodez/Voice/releases/latest"><strong>Download for Windows (.exe)</strong></a>
    &nbsp;·&nbsp;
    <a href="#features">Features</a>
    &nbsp;·&nbsp;
    <a href="#cross-device-sync">Cross-Device Sync</a>
    &nbsp;·&nbsp;
    <a href="#keyboard-shortcuts">Shortcuts</a>
    &nbsp;·&nbsp;
    <a href="#building-from-source">Build</a>
  </p>
</div>

---

## Download

Grab the latest single-file portable Windows executable from **[Releases](https://github.com/VitaCodez/Voice/releases/latest)** (~7 MB, Windows 10/11).

- **Zero installation** — just double-click to run.
- **Zero external dependencies** — no Electron, no Node runtime, and no FFmpeg required.
- *(Because the binary is unsigned, Windows SmartScreen may show a prompt on first launch — click **More info → Run anyway**.)*

---

## Features

- **Familiar Voice look, designed for PC**
  - Material 3 Expressive design adapted to a desktop layout with a navigation sidebar, persistent bottom player bar, collapsible Chapters / Bookmarks / History inspector, and a full-screen cover-themed Aurora player.
  - `Literata` serif typography, dynamic cover color palettes (extracted natively in Rust), 6 built-in color schemes, Light / Dark / Follow System modes, and Pure Black mode.
- **Built for long-form audiobooks**
  - Playback speed (`0.50×–3.50×`), Volume Boost (`0–18 dB`), **Trim Silence**, smart auto-rewind on resume, configurable skip interval (`5s–120s`), and a `"Back to MM:SS"` jump-back pill after accidental seeks.
  - **Sleep Timer** with timed countdown (smooth 30-second fade-out + starry Night Mode) or **End of chapter** pause.
  - Categorized bookmarks (**Note**, **Favorite**, **Quote**, **Revisit**) shown directly on a segmented chapter timeline, plus listening history and weekly stats.
- **Native Rust audio engine & scanner**
  - Instant HTTP `206 Partial Content` byte-range seeking across multi-hour files.
  - Pure-Rust metadata, embedded cover, exact MPEG frame-count MP3 duration, and chapter parsing:
    - **M4B / M4A / MP4** (QuickTime `chap` text tracks & Nero `chpl` chapters)
    - **MP3** (exact frame-count duration + ID3v2 `CHAP` chapters)
    - **FLAC / OGG Vorbis / Opus** (`CHAPTERxxx` comments)
    - **WAV / AAC**
  - Multi-threaded folder scanning and drag-and-drop file/folder import.

---

## Cross-Device Sync

Voice Desktop is wire-compatible with **Voice for Android** (`PaulWoitaschek/Voice`) using `.voice/sync-<deviceId>.json` files and `SHA-256("${fileName}/${fileSize}\n")` fingerprints — so playback position, speed, bookmarks, and deletions merge cleanly across devices without creating cloud conflict copies.

- **Synced Folders (Zero setup):** Point Voice Desktop to any folder synced by **Google Drive for Desktop**, **OneDrive**, or **Syncthing** to share your library and progress with your phone or another PC.
- **Direct Google Drive:** Connect via OAuth 2.0 PKCE in **Folders & Cloud** to browse Drive folders, stream audiobooks directly with instant seeking, cache books for offline listening, and sync `.voice/sync-*.json` directly in Drive.
- **Audiobookshelf:** Connect your self-hosted Audiobookshelf server to stream libraries directly.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` / `→` | Rewind / Fast-forward |
| `Shift + ←` / `Shift + →` | Previous / Next chapter |
| `[` / `]` | Decrease / Increase playback speed |
| `B` | Add bookmark |
| `S` | Open Sleep Timer |
| `F` | Toggle full-screen Now Playing view |
| `Ctrl + K` | Focus library search |
| `Esc` | Close modal or return to Library |

---

## Building from Source

Requires [Rust](https://rustup.rs/) and [Node.js](https://nodejs.org/) (or [Bun](https://bun.sh/)).

```bash
git clone https://github.com/VitaCodez/Voice.git
cd Voice
npm install

# Run in development mode
npm run dev

# Run tests (audio engine + Rust unit tests)
npm test

# Build standalone Windows executable (src-tauri/target/release/voice-desktop.exe)
npm run build:exe

# Build Windows installers (.msi / NSIS .exe)
npm run build
```

---

## Credits & License

Desktop port inspired by [Paul Woitaschek's Voice](https://github.com/PaulWoitaschek/Voice) for Android.  
Licensed under the **[GNU General Public License v3.0](LICENSE)**.
