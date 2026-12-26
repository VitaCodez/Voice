# Voice Desktop

A calm, Material 3 Expressive desktop rewrite of [Voice Audiobook Player](https://github.com/PaulWoitaschek/Voice) adapted for PC (Spotify-desktop-style sidebar, persistent bottom player bar, collapsible chapters/bookmarks inspector, and full-screen cover-themed Aurora player), powered by **Bend 2** with **formal mathematical proofs** (`LAWS.bend` + `PROOF.bend`) and **parallel divide-and-conquer core algorithms**.

## Architecture

- **Bend 2 Parallel Core (`bend/`)**:
  - `bend/types.bend` — Pure `Data`-kinded domain ADTs and balanced binary trees (`ColorTree`, `EnergyTree`, `BookStatTree`, `SortTree`, `NatTree`).
  - `bend/playback.bend` — Formally verified playback state machine (position clamping, rewind/fast-forward, smart auto-rewind, speed `0.50×–3.50×`, skip `5s–120s`, gain `0–18 dB`, chapter lookup, book progress & category classification).
  - `bend/sleeptimer.bend` — Formally verified sleep timer countdown & final-30-second fade-out gain curve.
  - `bend/bookmarks.bend` — Clamped bookmark creation, category filtering, 2-row collision-free `BookBar` pin lifting, and history day bucketing.
  - `bend/parallel.bend` — Parallel fork-join (`a b = f(l) g(r)`) algorithms for cover dominant-color extraction, Material 3 Expressive Light/Dark/Pure-Black tonal palette derivation, audio PCM silence/energy analysis, library stats aggregation, divide-and-conquer merge sort, Aurora sparkle star field, and wavy seekbar geometry.
  - `bend/voice.bend` — Unified library module compiled via `bend bend/voice.bend -o src/generated/voice-bend.mjs`.
  - `bend/cli.bend` — Standalone parallel CLI entrypoint with `!` GPU/multi-core dispatch (`bend bend/cli.bend -o build/voice-engine.c`).
- **Formal Verification (`LAWS.bend` & `PROOF.bend`)**:
  - 21 formal safety, bounds, monotonicity, and parallel-equivalence laws mechanically proven with zero `@unsafe` definitions.
- **Desktop Shell (`electron/`)**:
  - Frameless native Electron window with dynamic `titleBarOverlay` synced to Voice's active Material 3 palette.
  - Custom `voice-media://` HTTP 206 byte-range audio streaming for instant seeking across multi-hour M4B/MP3/M4A/FLAC/OGG/WAV audiobooks.
  - Local folder scanner & drag-and-drop import using `ffprobe`/`ffmpeg` for chapters & embedded cover art, plus Audiobookshelf server support.
- **Material 3 Expressive Desktop UI (`src/`)**:
  - Authentic `Literata` optical-size serif typography, morphing `Cookie9Sided ↔ Squircle` play button, animated `WavySeekBar` with `"Back to MM:SS"` jump-back pill, segmented `BookBar` with lifted category pins, animated cover-themed `AuroraBackground` with starry Night Mode during sleep timer, Settings islands with live Theme previews & 6 color schemes, and real Web Audio playback with Volume Boost & Trim Silence.

## Commands

```bash
# 1. Verify all 21 formal laws in LAWS.bend via PROOF.bend
npm run bend:prove
# (or directly: bend PROOF.bend)

# 2. Build the Bend 2 core engine (.mjs)
npm run bend:build

# 3. Also emit parallel multi-core/GPU C source
npm run bend:c

# 4. Run Voice Desktop in development mode
npm run dev

# 5. Build and launch Voice Desktop
npm start
```
