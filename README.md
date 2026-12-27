# Voice Desktop

A fast, lightweight, standalone **Tauri 2 + Rust** Windows desktop port of [Voice Audiobook Player](https://github.com/PaulWoitaschek/Voice) adapted for PC (Spotify-desktop-style sidebar, persistent bottom player bar, collapsible chapters/bookmarks inspector, and full-screen cover-themed Aurora player), powered by **Bend 2** with **28 formal mathematical proofs** (`LAWS.bend` + `PROOF.bend`) and **parallel divide-and-conquer core algorithms**.

## Download

Grab the latest standalone Windows executable (~7 MB, zero external dependencies) from [Releases](https://github.com/VitaCodez/Voice/releases/latest).

## Architecture

- **Bend 2 Parallel Core (`bend/`)**:
  - `bend/types.bend` — Pure `Data`-kinded domain ADTs and balanced binary trees (`ColorTree`, `EnergyTree`, `BookStatTree`, `SortTree`, `NatTree`).
  - `bend/playback.bend` — Formally verified playback state machine (position clamping, rewind/fast-forward, smart auto-rewind, speed `0.50×–3.50×`, skip `5s–120s`, gain `0–18 dB`, chapter lookup, book progress & category classification).
  - `bend/sleeptimer.bend` — Formally verified sleep timer countdown & final-30-second fade-out gain curve.
  - `bend/bookmarks.bend` — Clamped bookmark creation, category filtering, 2-row collision-free `BookBar` pin lifting, and history day bucketing.
  - `bend/sync.bend` — Formally verified Last-Write-Wins cross-device playback place merge (`SyncPlace`, `par_merge_places`) and bookmark tombstone conflict resolution.
  - `bend/parallel.bend` — Parallel fork-join (`a b = f(l) g(r)`) algorithms for cover dominant-color extraction, Material 3 Expressive Light/Dark/Pure-Black tonal palette derivation, audio PCM silence/energy analysis, library stats aggregation, divide-and-conquer merge sort, Aurora sparkle star field, and wavy seekbar geometry.
  - `bend/voice.bend` — Unified library module compiled via `bend bend/voice.bend -o src/generated/voice-bend.mjs`.
  - `bend/cli.bend` — Standalone parallel CLI entrypoint with `!` GPU/multi-core dispatch (`bend bend/cli.bend -o build/voice-engine.c`).
- **Formal Verification (`LAWS.bend` & `PROOF.bend`)**:
  - 28 formal safety, bounds, monotonicity, sync convergence, and parallel-equivalence laws mechanically proven with zero `@unsafe` definitions.
- **Native Rust / Tauri 2 Desktop Shell (`src-tauri/`)**:
  - Zero bundled Chromium / zero Node runtime — uses Windows' built-in Edge WebView2 for a tiny native `.exe` and low RAM usage.
  - Custom `voice-media` HTTP `206 Partial Content` byte-range streaming protocol in Rust for instant seeking across multi-hour M4B/MP3/M4A/FLAC/OGG/WAV audiobooks — both local files and direct **Google Drive** streams with optional offline caching.
  - Direct **Google Drive** OAuth 2.0 PKCE integration (`src-tauri/src/gdrive.rs`) with Drive folder browsing, parallel metadata scanning, streaming playback, offline download, and `.voice/sync-<deviceId>.json` cloud sync.
  - **Voice Android wire-compatible folder sync** (`src-tauri/src/sync.rs`): uses `SHA-256("${fileName}/${fileSize}\n")` fingerprints and `.voice/sync-<deviceId>.json` files so progress & bookmarks sync seamlessly across PC, Android Voice, Google Drive for Desktop, OneDrive, and Syncthing.
  - Multi-threaded pure-Rust local & cloud scanner (`std::thread::scope` + `lofty` + native MP3 frame-count, M4B `chap`/`chpl`, ID3v2 `CHAP`, and Vorbis chapter parsing — zero external `ffmpeg`/`ffprobe` dependencies), native OS dialogs, drag-and-drop file/folder import, persistent JSON store, and native Audiobookshelf REST client.
- **Material 3 Expressive Desktop UI (`src/`)**:
  - Authentic `Literata` optical-size serif typography, morphing `Cookie9Sided ↔ Squircle` play button, animated `WavySeekBar` with `"Back to MM:SS"` jump-back pill, segmented `BookBar` with lifted category pins, animated cover-themed `AuroraBackground` with starry Night Mode during sleep timer, Settings islands with live Theme previews & 6 color schemes, and Web Audio playback with Volume Boost & Trim Silence.

## Commands

```bash
# 1. Verify all 28 formal laws in LAWS.bend via PROOF.bend
npm run bend:prove
# (or directly: bend PROOF.bend)

# 2. Build the Bend 2 core engine (.mjs) & run runtime tests
npm run bend:build
npm run test:bend

# 3. Emit parallel multi-core/GPU C source
npm run bend:c

# 4. Run Voice Desktop in Tauri 2 dev mode
npm run dev

# 5. Build lightweight native release executable (src-tauri/target/release/voice-desktop.exe)
npm run build:exe

# 6. Build full Windows installer (.msi / .exe NSIS)
npm run build
```
