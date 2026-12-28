// Core UI math, Material 3 Expressive palette derivation, and real-time audio helpers.
// Mirrors src-tauri/src/engine.rs for zero-latency 60fps UI rendering while native Rust
// handles scanning, cover color extraction, metadata/chapters, streaming, and cross-device sync.

import { DesktopBridge } from "../desktop/bridge";
import type {
  Book,
  BookCategory,
  BookmarkKind,
  Chapter,
  M3Palette,
  RgbColor,
  SleepTimerMode,
  StarSpec,
  ThemeColorScheme,
} from "../types";

function safeNat(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

const SCHEME_SEEDS: Record<ThemeColorScheme, RgbColor> = {
  VoiceBlue: { r: 0, g: 59, b: 127 },
  Lagoon: { r: 0, g: 105, b: 110 },
  Forest: { r: 59, g: 109, b: 42 },
  Sunset: { r: 196, g: 80, b: 31 },
  Berry: { r: 163, g: 48, b: 95 },
  Lavender: { r: 107, g: 78, b: 184 },
};

function hueToRgb(p: number, q: number, tIn: number): number {
  let t = tIn;
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 0.5) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToHex(hDeg: number, s: number, l: number): string {
  const hw = ((hDeg % 360) + 360) % 360;
  const h = hw / 360;
  const sc = Math.max(0, Math.min(1, s));
  const lc = Math.max(0, Math.min(1, l));
  const q = lc < 0.5 ? lc * (1 + sc) : lc + sc - lc * sc;
  const p = 2 * lc - q;
  const r = Math.max(0, Math.min(255, Math.round(hueToRgb(p, q, h + 1 / 3) * 255)));
  const g = Math.max(0, Math.min(255, Math.round(hueToRgb(p, q, h) * 255)));
  const b = Math.max(0, Math.min(255, Math.round(hueToRgb(p, q, h - 1 / 3) * 255)));
  return (
    "#" +
    ((r << 16) | (g << 8) | b)
      .toString(16)
      .padStart(6, "0")
  );
}

function rgbToHsl(rgb: RgbColor): { h: number; s: number; l: number } {
  const rf = (rgb.r & 255) / 255;
  const gf = (rgb.g & 255) / 255;
  const bf = (rgb.b & 255) / 255;
  const hi = Math.max(rf, gf, bf);
  const lo = Math.min(rf, gf, bf);
  const d = hi - lo;
  const l = (hi + lo) * 0.5;
  if (d < 0.001) return { h: 212, s: 0, l };
  const sDen = l > 0.5 ? 2 - hi - lo : hi + lo;
  const s = sDen < 0.001 ? 0 : d / sDen;
  let hRaw: number;
  if (rf >= gf && rf >= bf) {
    hRaw = (gf - bf) / d + (gf < bf ? 6 : 0);
  } else if (gf >= rf && gf >= bf) {
    hRaw = (bf - rf) / d + 2;
  } else {
    hRaw = (rf - gf) / d + 4;
  }
  return { h: hRaw * 60, s, l };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function derivePalette(
  seed: RgbColor,
  dark: boolean,
  pureBlack: boolean,
  vibrant: boolean,
): M3Palette {
  const { h, s } = rgbToHsl(seed);
  const ns = clamp(s * 0.45, 0.1, 0.35);

  const surfs = !dark
    ? {
        surface: hslToHex(h, ns * 0.25, 0.985),
        surfaceContainer: hslToHex(h, ns * 0.35, 0.948),
        surfaceContainerHigh: hslToHex(h, ns * 0.4, 0.918),
        surfaceContainerHighest: hslToHex(h, ns * 0.45, 0.885),
        onSurface: hslToHex(h, ns * 0.35, 0.115),
        onSurfaceVariant: hslToHex(h, ns * 0.28, 0.32),
        outline: hslToHex(h, ns * 0.22, 0.5),
        outlineVariant: hslToHex(h, ns * 0.25, 0.8),
      }
    : {
        surface: hslToHex(h, pureBlack ? 0 : ns * 0.35, pureBlack ? 0 : 0.085),
        surfaceContainer: hslToHex(h, ns * 0.38, 0.125),
        surfaceContainerHigh: hslToHex(h, ns * 0.42, 0.165),
        surfaceContainerHighest: hslToHex(h, ns * 0.45, 0.215),
        onSurface: hslToHex(h, ns * 0.22, 0.925),
        onSurfaceVariant: hslToHex(h, ns * 0.25, 0.75),
        outline: hslToHex(h, ns * 0.22, 0.55),
        outlineVariant: hslToHex(h, ns * 0.28, 0.28),
      };

  const accs = !dark
    ? (() => {
        const ps = clamp(vibrant ? s * 1.1 : s, 0.42, 0.88);
        const ss = clamp(ps * 0.48, 0.18, 0.44);
        const th = h + 48;
        const ts = clamp(ps * 0.72, 0.3, 0.72);
        const isWarm = h >= 25 && h <= 72;
        const pL = isWarm ? 0.32 : 0.33;
        const pcL = isWarm ? 0.8 : 0.84;
        const pcS = vibrant ? clamp(ps * 1.05, 0.55, 0.94) : clamp(ps * 0.85, 0.45, 0.85);
        return {
          primary: hslToHex(h, ps, pL),
          onPrimary: "#ffffff",
          primaryContainer: hslToHex(h, pcS, pcL),
          onPrimaryContainer: hslToHex(h, ps, 0.13),
          secondary: hslToHex(h + 12, ss, 0.38),
          secondaryContainer: hslToHex(h + 12, clamp(ss * 1.15, 0.24, 0.55), 0.88),
          onSecondaryContainer: hslToHex(h + 12, ss, 0.16),
          tertiary: hslToHex(th, ts, 0.38),
          tertiaryContainer: hslToHex(th, clamp(ts * 1.05, 0.38, 0.85), 0.86),
          onTertiaryContainer: hslToHex(th, ts, 0.14),
        };
      })()
    : (() => {
        const ps = clamp(vibrant ? s * 1.05 : s, 0.45, 0.9);
        const ss = clamp(ps * 0.48, 0.2, 0.45);
        const th = h + 48;
        const ts = clamp(ps * 0.72, 0.3, 0.72);
        return {
          primary: hslToHex(h, clamp(ps * 0.95, 0.48, 0.92), 0.76),
          onPrimary: hslToHex(h, ps, 0.13),
          primaryContainer: hslToHex(h, clamp(ps * 0.82, 0.36, 0.78), 0.26),
          onPrimaryContainer: hslToHex(h, clamp(ps * 0.9, 0.42, 0.88), 0.9),
          secondary: hslToHex(h + 12, ss, 0.74),
          secondaryContainer: hslToHex(h + 12, ss, 0.25),
          onSecondaryContainer: hslToHex(h + 12, ss, 0.9),
          tertiary: hslToHex(th, ts, 0.76),
          tertiaryContainer: hslToHex(th, clamp(ts * 0.8, 0.3, 0.68), 0.27),
          onTertiaryContainer: hslToHex(th, ts, 0.9),
        };
      })();

  return { ...surfs, ...accs };
}

function hashU32(x: number): number {
  let h = (x >>> 0) ^ (x >>> 16);
  h = Math.imul(h, 73244475) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 73244475) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export const VoiceEngine = {
  // 1. Playback & Chapter State Transitions
  clampPos(posMs: number, durationMs: number): number {
    return Math.min(safeNat(posMs), safeNat(durationMs));
  },

  clampInSpan(localMs: number, spanDurationMs: number): number {
    const dur = safeNat(spanDurationMs);
    if (dur === 0) return 0;
    return Math.min(safeNat(localMs), dur - 1);
  },

  rewind(posMs: number, skipMs: number): number {
    return Math.max(0, safeNat(posMs) - safeNat(skipMs));
  },

  fastForward(posMs: number, durationMs: number, skipMs: number): number {
    return Math.min(safeNat(posMs) + safeNat(skipMs), safeNat(durationMs));
  },

  autoRewind(posMs: number, pauseSecs: number, thresholdSecs: number, rewindMs: number): number {
    const p = safeNat(posMs);
    return safeNat(pauseSecs) >= safeNat(thresholdSecs) ? Math.max(0, p - safeNat(rewindMs)) : p;
  },

  clampSpeed(speed: number): number {
    if (!Number.isFinite(speed)) return 1.0;
    const centis = clamp(Math.round(speed * 100), 50, 350);
    return centis / 100;
  },

  clampSkipAmount(secs: number): number {
    return clamp(Math.round(Number.isFinite(secs) ? secs : 30), 5, 120);
  },

  clampGainDb(db: number): number {
    return clamp(Math.round(Number.isFinite(db) ? db : 0), 0, 18);
  },

  classifyCategory(posMs: number, durationMs: number): BookCategory {
    const p = safeNat(posMs);
    const d = safeNat(durationMs);
    if (d === 0) return "NotStarted";
    if (p >= d) return "Finished";
    if (p === 0) return "NotStarted";
    return "Current";
  },

  progressPermille(posMs: number, durationMs: number): number {
    const d = safeNat(durationMs);
    if (d === 0) return 0;
    const p = Math.min(safeNat(posMs), d);
    return Math.min(1000, Math.floor((p * 1000) / d));
  },

  remainingAtSpeed(posMs: number, durationMs: number, speed: number): number {
    const d = safeNat(durationMs);
    const rem = d - Math.min(safeNat(posMs), d);
    const spdCentis = clamp(Math.round((Number.isFinite(speed) ? speed : 1) * 100), 50, 350);
    return Math.floor((rem * 100) / spdCentis);
  },

  chapterAtPos(chapters: Chapter[], posMs: number): { index: number; localMs: number; durationMs: number } {
    if (chapters.length === 0) return { index: 0, localMs: 0, durationMs: 0 };
    const pos = safeNat(posMs);
    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      const start = safeNat(ch.startMs);
      const dur = safeNat(ch.durationMs);
      if (pos < start + dur) {
        return { index: i, localMs: Math.max(0, pos - start), durationMs: dur };
      }
    }
    const lastIdx = chapters.length - 1;
    const lastDur = safeNat(chapters[lastIdx].durationMs);
    return { index: lastIdx, localMs: lastDur, durationMs: lastDur };
  },

  prevChapterTarget(localMs: number, curStartMs: number, prevStartMs: number): number {
    return safeNat(localMs) > 3000 ? safeNat(curStartMs) : safeNat(prevStartMs);
  },

  // 2. Sleep Timer
  tickSleepTimer(mode: SleepTimerMode, dtMs: number): SleepTimerMode {
    if (mode.type === "off") return { type: "off" };
    if (mode.type === "end_of_chapter") return { type: "end_of_chapter" };
    const rem = Math.max(0, safeNat(mode.remainingMs) - safeNat(dtMs));
    if (rem === 0) return { type: "off" };
    return { type: "timed", remainingMs: rem, totalMs: mode.totalMs };
  },

  extendSleepTimer(mode: SleepTimerMode, extraMs: number): SleepTimerMode {
    const extra = safeNat(extraMs);
    if (mode.type === "end_of_chapter") return { type: "end_of_chapter" };
    if (mode.type === "off") return { type: "timed", remainingMs: extra, totalMs: extra };
    const rem = safeNat(mode.remainingMs) + extra;
    return { type: "timed", remainingMs: rem, totalMs: Math.max(mode.totalMs, rem) };
  },

  isSleepActive(mode: SleepTimerMode): boolean {
    return mode.type !== "off";
  },

  sleepFadeGain(remainingMs: number): number {
    const rem = safeNat(remainingMs);
    if (rem >= 30_000) return 1.0;
    return Math.min(1000, Math.floor(rem / 30)) / 1000;
  },

  // 3. Bookmarks & 2-Row Collision-Free Pin Lifting
  clampBookmarkPos(posMs: number, durationMs: number, _kind: BookmarkKind): number {
    return Math.min(safeNat(posMs), safeNat(durationMs));
  },

  pinLifts(sortedXs: number[], pinWidthPx: number): number[] {
    const pinW = Math.max(1, Math.round(pinWidthPx));
    let r0 = 0;
    let r1 = 0;
    const out: number[] = [];
    for (const rawX of sortedXs) {
      const x = safeNat(Math.round(rawX));
      const fits0 = x >= r0;
      const fits1 = x >= r1;
      const use0 = fits0 || (!fits1 && r0 <= r1);
      const nextX = x + pinW;
      if (use0) {
        out.push(0);
        r0 = nextX;
      } else {
        out.push(1);
        r1 = nextX;
      }
    }
    return out;
  },

  dayBucket(timestampMs: number): "Today" | "Yesterday" | "Earlier" {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (timestampMs >= startOfToday) return "Today";
    const daysAgo = Math.floor((startOfToday - timestampMs) / 86400000) + 1;
    return daysAgo === 1 ? "Yesterday" : "Earlier";
  },

  // 4. Material 3 Expressive Palettes & Cover Seed Extraction
  deriveSchemePalette(scheme: ThemeColorScheme, dark: boolean, pureBlack: boolean): M3Palette {
    return derivePalette(SCHEME_SEEDS[scheme] ?? SCHEME_SEEDS.VoiceBlue, dark, pureBlack, false);
  },

  deriveCoverPalette(seed: RgbColor, dark: boolean, pureBlack: boolean): M3Palette {
    return derivePalette(seed, dark, pureBlack, true);
  },

  extractCoverSeed(pixels: RgbColor[]): RgbColor {
    if (pixels.length === 0) return SCHEME_SEEDS.VoiceBlue;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let totalW = 0;
    let bestScore = 0;
    let bestR = 0;
    let bestG = 59;
    let bestB = 127;

    for (const p of pixels) {
      const r = p.r & 255;
      const g = p.g & 255;
      const b = p.b & 255;
      const hi = Math.max(r, g, b);
      const lo = Math.min(r, g, b);
      const chroma = hi - lo;
      const lum = Math.floor((r * 299 + g * 587 + b * 114) / 1000);
      const lumDist = Math.abs(lum - 128);
      const lumBonus = lumDist < 110 ? 110 - lumDist : 4;
      const satWeight = Math.floor((chroma * chroma) / 32);
      const w = chroma > 28 ? Math.floor((satWeight * lumBonus) / 100) + 1 : 1;
      const score = chroma * 4 + lumBonus * 2;
      sumR += r * w;
      sumG += g * w;
      sumB += b * w;
      totalW += w;
      if (score > bestScore) {
        bestScore = score;
        bestR = r;
        bestG = g;
        bestB = b;
      }
    }

    if (totalW === 0) return SCHEME_SEEDS.VoiceBlue;
    const avgR = Math.floor(sumR / totalW);
    const avgG = Math.floor(sumG / totalW);
    const avgB = Math.floor(sumB / totalW);
    if (bestScore > 160) {
      return {
        r: clamp(Math.floor((avgR * 65 + bestR * 35) / 100), 0, 255),
        g: clamp(Math.floor((avgG * 65 + bestG * 35) / 100), 0, 255),
        b: clamp(Math.floor((avgB * 65 + bestB * 35) / 100), 0, 255),
      };
    }
    return { r: clamp(avgR, 0, 255), g: clamp(avgG, 0, 255), b: clamp(avgB, 0, 255) };
  },

  // 5. Real-time Audio Energy & Silence Analysis (for Trim Silence)
  analyzeAudioEnergy(timeDomainBytes: Uint8Array, silenceThreshold = 14): {
    peak: number;
    avg: number;
    silentRatio: number;
    isSilent: boolean;
  } {
    const count = 64;
    const step = Math.max(1, Math.floor(timeDomainBytes.length / count));
    let peak = 0;
    let sumAmp = 0;
    let silentCount = 0;
    for (let i = 0; i < count; i++) {
      const v = timeDomainBytes[Math.min(i * step, timeDomainBytes.length - 1)] ?? 128;
      const amp = Math.min(1000, Math.round((Math.abs(v - 128) / 128) * 1000));
      if (amp > peak) peak = amp;
      sumAmp += amp;
      if (amp < silenceThreshold) silentCount++;
    }
    const avg = sumAmp / count;
    const silentRatio = silentCount / count;
    return {
      peak,
      avg,
      silentRatio,
      isSilent: silentRatio >= 0.88 && peak < silenceThreshold * 2.2,
    };
  },

  // 6. Library Statistics & Recency Sorting
  summarizeLibrary(books: Book[]): {
    totalBooks: number;
    inProgress: number;
    finished: number;
    totalDurationMs: number;
    totalListenedMs: number;
  } {
    let totalBooks = 0;
    let inProgress = 0;
    let finished = 0;
    let totalDurationMs = 0;
    let totalListenedMs = 0;
    for (const b of books) {
      if (b.hidden) continue;
      totalBooks++;
      const dur = safeNat(b.durationMs);
      const pos = Math.min(safeNat(b.positionMs), dur);
      const cat = VoiceEngine.classifyCategory(pos, dur);
      if (cat === "Current") inProgress++;
      else if (cat === "Finished") finished++;
      totalDurationMs += dur;
      totalListenedMs += pos;
    }
    return { totalBooks, inProgress, finished, totalDurationMs, totalListenedMs };
  },

  sortByScoreDesc<T>(items: T[], scoreOf: (item: T) => number): T[] {
    return [...items].sort((a, b) => safeNat(scoreOf(b)) - safeNat(scoreOf(a)));
  },

  // 7. Aurora Star Field & Wavy Seekbar Geometry
  generateAuroraStars(): StarSpec[] {
    const out: StarSpec[] = [];
    for (let idx = 0; idx < 36; idx++) {
      const s1 = hashU32(idx * 73 + 42);
      const s2 = hashU32(idx * 137 + 101);
      const s3 = hashU32(idx * 251 + 7);
      const s4 = hashU32(idx * 389 + 19);
      const s5 = hashU32(idx * 509 + 61);
      out.push({
        x: (s1 % 1000) / 1000,
        y: (s2 % 600) / 1000,
        size: (20 + (s3 % 40)) / 10,
        phase: (s4 % 6283) / 1000,
        speed: (1200 + (s5 % 2400)) / 1000,
      });
    }
    return out;
  },

  generateWavePoints(
    phaseRad: number,
    amplitudePx: number,
    wavelengthPx: number,
    widthPx: number,
  ): Array<{ x: number; dy: number }> {
    const w = Math.max(1, widthPx);
    const wl = Math.max(8, wavelengthPx);
    const amp = Math.max(0, amplitudePx);
    const total = 64;
    const out: Array<{ x: number; dy: number }> = [];
    for (let i = 0; i < total; i++) {
      const x = (i / (total - 1)) * w;
      const dy = Math.sin((x / wl) * Math.PI * 2 + phaseRad) * amp;
      out.push({ x, dy });
    }
    return out;
  },
};

// Cover dominant-color seed resolver: prefers native Rust extraction for local/cached covers,
// falling back to canvas sampling for bundled demo or remote HTTP covers.
const seedCache = new Map<string, RgbColor>();

export async function extractCoverSeedFromUrl(url: string | null): Promise<RgbColor | null> {
  if (!url) return null;
  const cached = seedCache.get(url);
  if (cached) return cached;

  // Prefer native Rust image decoding for local & cached Google Drive covers
  if (
    DesktopBridge.isDesktop() &&
    (url.startsWith("http://voice-media.localhost/") || url.startsWith("voice-media://localhost/")) &&
    !url.includes("/gdrive/")
  ) {
    const rustSeed = await DesktopBridge.extractCoverSeed(url);
    if (rustSeed) {
      seedCache.set(url, rustSeed);
      return rustSeed;
    }
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 32;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const pixels: RgbColor[] = [];
        for (let i = 0; i < data.length; i += 4) {
          pixels.push({ r: data[i], g: data[i + 1], b: data[i + 2] });
        }
        const seed = VoiceEngine.extractCoverSeed(pixels);
        seedCache.set(url, seed);
        resolve(seed);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function formatTime(ms: number, totalMs?: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const showHours = hrs > 0 || (totalMs !== undefined && totalMs >= 3600000);
  if (showHours) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatLeftLabel(ms: number): string {
  return `${formatTime(ms)} left`;
}
