# Voice Desktop

A fast, lightweight, standalone **Tauri 2 + Rust** Windows desktop port of [Voice Audiobook Player](https://github.com/PaulWoitaschek/Voice) adapted for PC — with a Spotify-style desktop sidebar, persistent bottom player bar, collapsible chapters & bookmarks inspector, and full-screen cover-themed Aurora player.

## Download

Grab the latest standalone Windows executable (~7 MB, zero external dependencies) from [Releases](https://github.com/VitaCodez/Voice/releases/latest).

## Features

- **Lightweight & Standalone:** Native Tauri 2 + Rust binary (~7 MB) using Windows' built-in Edge WebView2 — no bundled Chromium, no Node runtime, and no FFmpeg required.
- **Material 3 Expressive Desktop UI:** `Literata` serif typography, morphing play button, animated wavy seekbar with `"Back to MM:SS"` jump-back pill, segmented chapter/bookmark timeline, full-screen cover-themed Aurora player with starry Night Mode during sleep timer, and 6 color schemes (Light, Dark, Pure Black).
- **Rich Playback Controls:** Playback speed (`0.50×–3.50×`), Volume Boost (`0–18 dB`), Trim Silence, smart auto-rewind on resume, configurable skip interval (`5s–120s`), and Sleep Timer (timed with 30-second fade-out or end of chapter).
- **Native Metadata & Chapter Parsing:** Multi-threaded pure-Rust scanner supporting MP3 (exact MPEG frame-count duration + ID3v2 `CHAP`), M4B/M4A (QuickTime `chap` & Nero `chpl` chapters), FLAC/OGG/Opus (`CHAPTERxxx`), WAV, AAC, and embedded cover art.
- **Cross-Device Sync & Cloud Sources:**
  - **Voice Android-compatible folder sync:** Reads and writes `.voice/sync-<deviceId>.json` using `SHA-256("${fileName}/${fileSize}\n")` fingerprints — syncs progress, speed, and bookmarks seamlessly with Voice on Android via Google Drive for Desktop, OneDrive, or Syncthing.
  - **Direct Google Drive integration:** OAuth 2.0 PKCE sign-in, folder browser, HTTP 206 byte-range streaming, optional offline download cache, and cloud progress sync.
  - **Audiobookshelf** REST client + local folder watching & drag-and-drop import.

## Development

```bash
# Run in Tauri 2 dev mode
npm run dev

# Build standalone Windows executable (src-tauri/target/release/voice-desktop.exe)
npm run build:exe

# Build full Windows installers (.msi / NSIS .exe)
npm run build
```

## License

Licensed under the [GNU General Public License v3.0](LICENSE), matching upstream [PaulWoitaschek/Voice](https://github.com/PaulWoitaschek/Voice).
