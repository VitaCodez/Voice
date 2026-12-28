//! Native Rust core engine for Voice Desktop:
//! - Playback clamping, file-span bounding, rewind/fast-forward, smart auto-rewind, chapter lookup
//! - Sleep timer countdown & final-30-second fade-out curve
//! - Bookmark clamping, 2-row collision-free pin lifting, and history day bucketing
//! - Multi-threaded cover dominant-color extraction & Material 3 Expressive palette derivation
//! - Conflict-free Last-Write-Wins (LWW) cross-device sync merge & tombstone resolution

#![allow(dead_code)]

use crate::Chapter;
use serde::{Deserialize, Serialize};
use std::path::Path;

// ============================================================================
// 1. Playback & Chapter State Machine
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BookCategory {
    NotStarted,
    Current,
    Finished,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChapterPos {
    pub index: usize,
    pub local_ms: u64,
    pub duration_ms: u64,
}

/// Clamps a playback position to `[0, duration_ms]`.
pub fn clamp_pos(pos_ms: u64, duration_ms: u64) -> u64 {
    pos_ms.min(duration_ms)
}

/// Clamps a raw local audio timestamp strictly inside a file span `[0, span_dur_ms)`,
/// preventing bitrate-estimated MP3 overshoots from spilling into a different chapter file.
pub fn clamp_in_span(local_ms: u64, span_dur_ms: u64) -> u64 {
    if span_dur_ms == 0 {
        0
    } else {
        local_ms.min(span_dur_ms - 1)
    }
}

/// Rewinds by `skip_ms`, saturating cleanly at `0`.
pub fn rewind(pos_ms: u64, skip_ms: u64) -> u64 {
    pos_ms.saturating_sub(skip_ms)
}

/// Fast-forwards by `skip_ms`, clamping cleanly to `duration_ms`.
pub fn fast_forward(pos_ms: u64, duration_ms: u64, skip_ms: u64) -> u64 {
    clamp_pos(pos_ms.saturating_add(skip_ms), duration_ms)
}

/// Smart auto-rewind on resume: rewinds by `rewind_ms` if paused at least `threshold_secs`.
pub fn auto_rewind(pos_ms: u64, pause_secs: u64, threshold_secs: u64, rewind_ms: u64) -> u64 {
    if pause_secs >= threshold_secs {
        pos_ms.saturating_sub(rewind_ms)
    } else {
        pos_ms
    }
}

/// Clamps playback speed (in hundredths, e.g. 100 = 1.00x) to `[50, 350]` (`0.50x..3.50x`).
pub fn clamp_speed_centis(speed_centis: u32) -> u32 {
    speed_centis.clamp(50, 350)
}

pub fn clamp_speed(speed: f64) -> f64 {
    if !speed.is_finite() {
        return 1.0;
    }
    let centis = clamp_speed_centis((speed * 100.0).round().max(0.0) as u32);
    centis as f64 / 100.0
}

/// Clamps skip amount (in seconds) to `[5, 120]`.
pub fn clamp_skip_amount(secs: u32) -> u32 {
    secs.clamp(5, 120)
}

/// Clamps volume boost gain (in dB) to `[0, 18]`.
pub fn clamp_gain_db(gain_db: u32) -> u32 {
    gain_db.min(18)
}

/// Classifies a book into NotStarted, Current, or Finished.
pub fn classify_category(pos_ms: u64, duration_ms: u64) -> BookCategory {
    if duration_ms == 0 {
        BookCategory::NotStarted
    } else if pos_ms >= duration_ms {
        BookCategory::Finished
    } else if pos_ms == 0 {
        BookCategory::NotStarted
    } else {
        BookCategory::Current
    }
}

/// Computes book progress in permille `[0, 1000]`.
pub fn progress_permille(pos_ms: u64, duration_ms: u64) -> u32 {
    if duration_ms == 0 {
        return 0;
    }
    let p = clamp_pos(pos_ms, duration_ms) as u128;
    let d = duration_ms as u128;
    ((p * 1000) / d).min(1000) as u32
}

/// Speed-adjusted remaining milliseconds.
pub fn remaining_at_speed(pos_ms: u64, duration_ms: u64, speed_centis: u32) -> u64 {
    let rem = duration_ms.saturating_sub(clamp_pos(pos_ms, duration_ms)) as u128;
    let spd = clamp_speed_centis(speed_centis) as u128;
    ((rem * 100) / spd) as u64
}

/// Maps a book-global position to the active chapter `(index, local_ms, duration_ms)`.
pub fn chapter_at_pos(chapters: &[Chapter], pos_ms: u64) -> ChapterPos {
    if chapters.is_empty() {
        return ChapterPos {
            index: 0,
            local_ms: 0,
            duration_ms: 0,
        };
    }
    for (idx, ch) in chapters.iter().enumerate() {
        let end = ch.start_ms.saturating_add(ch.duration_ms);
        if pos_ms < end {
            return ChapterPos {
                index: idx,
                local_ms: pos_ms.saturating_sub(ch.start_ms),
                duration_ms: ch.duration_ms,
            };
        }
    }
    let last_idx = chapters.len() - 1;
    let last = &chapters[last_idx];
    ChapterPos {
        index: last_idx,
        local_ms: last.duration_ms,
        duration_ms: last.duration_ms,
    }
}

/// Smart previous chapter: >3s into current chapter restarts it; otherwise jumps to previous.
pub fn prev_chapter_target(local_ms: u64, cur_start_ms: u64, prev_start_ms: u64) -> u64 {
    if local_ms > 3000 {
        cur_start_ms
    } else {
        prev_start_ms
    }
}

// ============================================================================
// 2. Sleep Timer & Bookmark Pin Lifting
// ============================================================================

pub fn sleep_tick_ms(remaining_ms: u64, dt_ms: u64) -> u64 {
    remaining_ms.saturating_sub(dt_ms)
}

/// Smooth fade-out gain multiplier in permille `[0, 1000]` during the final 30,000ms.
pub fn sleep_fade_gain_permille(remaining_ms: u64) -> u32 {
    if remaining_ms >= 30_000 {
        1000
    } else {
        ((remaining_ms / 30) as u32).min(1000)
    }
}

/// 2-row collision-free pin lifting for BookBar.
pub fn pin_lifts(sorted_xs: &[u32], pin_width_px: u32) -> Vec<u8> {
    let pin_w = pin_width_px.max(1);
    let mut r0 = 0u32;
    let mut r1 = 0u32;
    let mut rows = Vec::with_capacity(sorted_xs.len());
    for &x in sorted_xs {
        let fits0 = x >= r0;
        let fits1 = x >= r1;
        let use0 = fits0 || (!fits1 && r0 <= r1);
        let next_x = x.saturating_add(pin_w);
        if use0 {
            rows.push(0);
            r0 = next_x;
        } else {
            rows.push(1);
            r1 = next_x;
        }
    }
    rows
}

// ============================================================================
// 3. Native Rust Cover Dominant-Color Extraction & Material 3 Palettes
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RgbColor {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct M3Palette {
    pub surface: String,
    pub surface_container: String,
    pub surface_container_high: String,
    pub surface_container_highest: String,
    pub on_surface: String,
    pub on_surface_variant: String,
    pub primary: String,
    pub on_primary: String,
    pub primary_container: String,
    pub on_primary_container: String,
    pub secondary: String,
    pub secondary_container: String,
    pub on_secondary_container: String,
    pub tertiary: String,
    pub tertiary_container: String,
    pub on_tertiary_container: String,
    pub outline: String,
    pub outline_variant: String,
}

#[derive(Clone, Copy, Default)]
struct ColorAccum {
    sum_r: u64,
    sum_g: u64,
    sum_b: u64,
    total_w: u64,
    best_score: u32,
    best_r: u8,
    best_g: u8,
    best_b: u8,
}

impl ColorAccum {
    fn add_pixel(&mut self, r: u8, g: u8, b: u8) {
        let ru = r as u32;
        let gu = g as u32;
        let bu = b as u32;
        let hi = ru.max(gu).max(bu);
        let lo = ru.min(gu).min(bu);
        let chroma = hi - lo;
        let lum = (ru * 299 + gu * 587 + bu * 114) / 1000;
        let lum_dist = lum.abs_diff(128);
        let lum_bonus = if lum_dist < 110 { 110 - lum_dist } else { 4 };
        let sat_weight = (chroma * chroma) / 32;
        let w = if chroma > 28 {
            ((sat_weight * lum_bonus) / 100) + 1
        } else {
            1
        } as u64;
        let score = chroma * 4 + lum_bonus * 2;
        self.sum_r += ru as u64 * w;
        self.sum_g += gu as u64 * w;
        self.sum_b += bu as u64 * w;
        self.total_w += w;
        if score > self.best_score {
            self.best_score = score;
            self.best_r = r;
            self.best_g = g;
            self.best_b = b;
        }
    }

    fn merge(self, other: Self) -> Self {
        let (best_score, best_r, best_g, best_b) = if self.best_score >= other.best_score {
            (self.best_score, self.best_r, self.best_g, self.best_b)
        } else {
            (other.best_score, other.best_r, other.best_g, other.best_b)
        };
        Self {
            sum_r: self.sum_r + other.sum_r,
            sum_g: self.sum_g + other.sum_g,
            sum_b: self.sum_b + other.sum_b,
            total_w: self.total_w + other.total_w,
            best_score,
            best_r,
            best_g,
            best_b,
        }
    }

    fn finalize(self) -> RgbColor {
        if self.total_w == 0 {
            return RgbColor { r: 0, g: 59, b: 127 }; // Voice Blue fallback
        }
        let avg_r = (self.sum_r / self.total_w) as u32;
        let avg_g = (self.sum_g / self.total_w) as u32;
        let avg_b = (self.sum_b / self.total_w) as u32;
        let use_blend = self.best_score > 160;
        let fr = if use_blend {
            (avg_r * 65 + self.best_r as u32 * 35) / 100
        } else {
            avg_r
        };
        let fg = if use_blend {
            (avg_g * 65 + self.best_g as u32 * 35) / 100
        } else {
            avg_g
        };
        let fb = if use_blend {
            (avg_b * 65 + self.best_b as u32 * 35) / 100
        } else {
            avg_b
        };
        RgbColor {
            r: fr.min(255) as u8,
            g: fg.min(255) as u8,
            b: fb.min(255) as u8,
        }
    }
}

/// Extracts the vibrant dominant seed color from RGB pixels (parallel across chunks when large).
pub fn extract_cover_seed(pixels: &[RgbColor]) -> RgbColor {
    if pixels.is_empty() {
        return RgbColor { r: 0, g: 59, b: 127 };
    }
    if pixels.len() < 4096 {
        let mut acc = ColorAccum::default();
        for p in pixels {
            acc.add_pixel(p.r, p.g, p.b);
        }
        return acc.finalize();
    }
    let chunk_size = (pixels.len() / 4).max(1024);
    let combined = std::thread::scope(|s| {
        let handles: Vec<_> = pixels
            .chunks(chunk_size)
            .map(|chunk| {
                s.spawn(move || {
                    let mut acc = ColorAccum::default();
                    for p in chunk {
                        acc.add_pixel(p.r, p.g, p.b);
                    }
                    acc
                })
            })
            .collect();
        handles
            .into_iter()
            .filter_map(|h| h.join().ok())
            .fold(ColorAccum::default(), ColorAccum::merge)
    });
    combined.finalize()
}

/// Decodes a cover image file (JPEG/PNG/WebP) natively in Rust, downsamples to 32×32,
/// and computes its vibrant Material 3 seed color.
pub fn extract_cover_seed_from_file(path: &Path) -> Option<RgbColor> {
    let img = image::open(path).ok()?;
    let small = img.thumbnail_exact(32, 32).to_rgb8();
    let mut acc = ColorAccum::default();
    for px in small.pixels() {
        acc.add_pixel(px[0], px[1], px[2]);
    }
    Some(acc.finalize())
}

fn hue_to_rgb(p: f32, q: f32, t_in: f32) -> f32 {
    let mut t = t_in;
    if t < 0.0 {
        t += 1.0;
    }
    if t > 1.0 {
        t -= 1.0;
    }
    if t < 1.0 / 6.0 {
        p + (q - p) * 6.0 * t
    } else if t < 0.5 {
        q
    } else if t < 2.0 / 3.0 {
        p + (q - p) * (2.0 / 3.0 - t) * 6.0
    } else {
        p
    }
}

fn hsl_to_hex(h_deg: f32, s: f32, l: f32) -> String {
    let hw = ((h_deg % 360.0) + 360.0) % 360.0;
    let h = hw / 360.0;
    let sc = s.clamp(0.0, 1.0);
    let lc = l.clamp(0.0, 1.0);
    let q = if lc < 0.5 {
        lc * (1.0 + sc)
    } else {
        lc + sc - lc * sc
    };
    let p = 2.0 * lc - q;
    let r = (hue_to_rgb(p, q, h + 1.0 / 3.0) * 255.0).round().clamp(0.0, 255.0) as u8;
    let g = (hue_to_rgb(p, q, h) * 255.0).round().clamp(0.0, 255.0) as u8;
    let b = (hue_to_rgb(p, q, h - 1.0 / 3.0) * 255.0).round().clamp(0.0, 255.0) as u8;
    format!("#{:02x}{:02x}{:02x}", r, g, b)
}

fn rgb_to_hsl(rgb: RgbColor) -> (f32, f32, f32) {
    let rf = rgb.r as f32 / 255.0;
    let gf = rgb.g as f32 / 255.0;
    let bf = rgb.b as f32 / 255.0;
    let hi = rf.max(gf).max(bf);
    let lo = rf.min(gf).min(bf);
    let d = hi - lo;
    let l = (hi + lo) * 0.5;
    if d < 0.001 {
        return (212.0, 0.0, l);
    }
    let s_den = if l > 0.5 { 2.0 - hi - lo } else { hi + lo };
    let s = if s_den < 0.001 { 0.0 } else { d / s_den };
    let h_raw = if rf >= gf && rf >= bf {
        let mut hr = (gf - bf) / d;
        if gf < bf {
            hr += 6.0;
        }
        hr
    } else if gf >= rf && gf >= bf {
        (bf - rf) / d + 2.0
    } else {
        (rf - gf) / d + 4.0
    };
    (h_raw * 60.0, s, l)
}

pub fn scheme_seed(scheme: &str) -> RgbColor {
    match scheme {
        "Lagoon" => RgbColor { r: 0, g: 105, b: 110 },
        "Forest" => RgbColor { r: 59, g: 109, b: 42 },
        "Sunset" => RgbColor { r: 196, g: 80, b: 31 },
        "Berry" => RgbColor { r: 163, g: 48, b: 95 },
        "Lavender" => RgbColor { r: 107, g: 78, b: 184 },
        _ => RgbColor { r: 0, g: 59, b: 127 }, // VoiceBlue
    }
}

pub fn derive_palette(seed: RgbColor, dark: bool, pure_black: bool, vibrant: bool) -> M3Palette {
    let (h, s, _) = rgb_to_hsl(seed);
    let ns = (s * 0.45).clamp(0.10, 0.35);

    let (
        surface,
        surface_container,
        surface_container_high,
        surface_container_highest,
        on_surface,
        on_surface_variant,
        outline,
        outline_variant,
    ) = if !dark {
        (
            hsl_to_hex(h, ns * 0.25, 0.985),
            hsl_to_hex(h, ns * 0.35, 0.948),
            hsl_to_hex(h, ns * 0.40, 0.918),
            hsl_to_hex(h, ns * 0.45, 0.885),
            hsl_to_hex(h, ns * 0.35, 0.115),
            hsl_to_hex(h, ns * 0.28, 0.320),
            hsl_to_hex(h, ns * 0.22, 0.500),
            hsl_to_hex(h, ns * 0.25, 0.800),
        )
    } else {
        let bg_l = if pure_black { 0.0 } else { 0.085 };
        let bg_s = if pure_black { 0.0 } else { ns * 0.35 };
        (
            hsl_to_hex(h, bg_s, bg_l),
            hsl_to_hex(h, ns * 0.38, 0.125),
            hsl_to_hex(h, ns * 0.42, 0.165),
            hsl_to_hex(h, ns * 0.45, 0.215),
            hsl_to_hex(h, ns * 0.22, 0.925),
            hsl_to_hex(h, ns * 0.25, 0.750),
            hsl_to_hex(h, ns * 0.22, 0.550),
            hsl_to_hex(h, ns * 0.28, 0.280),
        )
    };

    let (
        primary,
        on_primary,
        primary_container,
        on_primary_container,
        secondary,
        secondary_container,
        on_secondary_container,
        tertiary,
        tertiary_container,
        on_tertiary_container,
    ) = if !dark {
        let ps = (if vibrant { s * 1.10 } else { s }).clamp(0.42, 0.88);
        let ss = (ps * 0.48).clamp(0.18, 0.44);
        let th = h + 48.0;
        let ts = (ps * 0.72).clamp(0.30, 0.72);
        let is_warm = (25.0..=72.0).contains(&h);
        let p_l = if is_warm { 0.32 } else { 0.33 };
        let pc_l = if is_warm { 0.80 } else { 0.84 };
        let pc_s = if vibrant {
            (ps * 1.05).clamp(0.55, 0.94)
        } else {
            (ps * 0.85).clamp(0.45, 0.85)
        };
        (
            hsl_to_hex(h, ps, p_l),
            "#ffffff".to_string(),
            hsl_to_hex(h, pc_s, pc_l),
            hsl_to_hex(h, ps, 0.13),
            hsl_to_hex(h + 12.0, ss, 0.38),
            hsl_to_hex(h + 12.0, (ss * 1.15).clamp(0.24, 0.55), 0.88),
            hsl_to_hex(h + 12.0, ss, 0.16),
            hsl_to_hex(th, ts, 0.38),
            hsl_to_hex(th, (ts * 1.05).clamp(0.38, 0.85), 0.86),
            hsl_to_hex(th, ts, 0.14),
        )
    } else {
        let ps = (if vibrant { s * 1.05 } else { s }).clamp(0.45, 0.90);
        let ss = (ps * 0.48).clamp(0.20, 0.45);
        let th = h + 48.0;
        let ts = (ps * 0.72).clamp(0.30, 0.72);
        (
            hsl_to_hex(h, (ps * 0.95).clamp(0.48, 0.92), 0.76),
            hsl_to_hex(h, ps, 0.13),
            hsl_to_hex(h, (ps * 0.82).clamp(0.36, 0.78), 0.26),
            hsl_to_hex(h, (ps * 0.90).clamp(0.42, 0.88), 0.90),
            hsl_to_hex(h + 12.0, ss, 0.74),
            hsl_to_hex(h + 12.0, ss, 0.25),
            hsl_to_hex(h + 12.0, ss, 0.90),
            hsl_to_hex(th, ts, 0.76),
            hsl_to_hex(th, (ts * 0.80).clamp(0.30, 0.68), 0.27),
            hsl_to_hex(th, ts, 0.90),
        )
    };

    M3Palette {
        surface,
        surface_container,
        surface_container_high,
        surface_container_highest,
        on_surface,
        on_surface_variant,
        primary,
        on_primary,
        primary_container,
        on_primary_container,
        secondary,
        secondary_container,
        on_secondary_container,
        tertiary,
        tertiary_container,
        on_tertiary_container,
        outline,
        outline_variant,
    }
}

// ============================================================================
// 4. Cross-Device Sync LWW Merge & Tombstone Conflict Resolution
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SyncPlace {
    pub file_idx: usize,
    pub pos_ms: u64,
    pub played_at: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncBookmarkDecision {
    KeepLocal,
    TakeRemote,
    Tombstoned,
}

pub fn clamp_sync_place(place: SyncPlace, duration_ms: u64) -> SyncPlace {
    SyncPlace {
        pos_ms: clamp_pos(place.pos_ms, duration_ms),
        ..place
    }
}

/// Strictly newer `played_at` wins; on ties local `a` is preserved (idempotent).
pub fn merge_sync_place(a: SyncPlace, b: SyncPlace) -> SyncPlace {
    if b.played_at > a.played_at {
        b
    } else {
        a
    }
}

pub fn merge_sync_places(places: &[SyncPlace]) -> Option<SyncPlace> {
    places.iter().copied().reduce(merge_sync_place)
}

/// Tombstone wins if `deleted_ts > 0 && deleted_ts >= max(local_ts, remote_ts)`.
pub fn resolve_bookmark_conflict(
    local_ts: u64,
    remote_ts: u64,
    deleted_ts: u64,
) -> SyncBookmarkDecision {
    let best_alive = local_ts.max(remote_ts);
    if deleted_ts > 0 && deleted_ts >= best_alive {
        SyncBookmarkDecision::Tombstoned
    } else if remote_ts > local_ts {
        SyncBookmarkDecision::TakeRemote
    } else {
        SyncBookmarkDecision::KeepLocal
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playback_bounds_and_invariants() {
        assert_eq!(clamp_pos(5000, 3000), 3000);
        assert_eq!(clamp_pos(1200, 3000), 1200);
        assert_eq!(clamp_pos(clamp_pos(9999, 3000), 3000), 3000);

        // Strict file-span clamping (prevents MP3 overshoot spillover)
        assert_eq!(clamp_in_span(1_710_106, 1_706_182), 1_706_181);
        assert_eq!(clamp_in_span(500_000, 1_706_182), 500_000);
        assert_eq!(clamp_in_span(100, 0), 0);

        assert_eq!(rewind(1000, 5000), 0);
        assert_eq!(rewind(5000, 0), 5000);
        assert_eq!(fast_forward(2800, 3000, 500), 3000);
        assert_eq!(auto_rewind(50_000, 30, 20, 5000), 45_000);
        assert_eq!(auto_rewind(50_000, 10, 20, 5000), 50_000);

        assert_eq!(clamp_speed_centis(10), 50);
        assert_eq!(clamp_speed_centis(500), 350);
        assert_eq!(clamp_skip_amount(1), 5);
        assert_eq!(clamp_skip_amount(999), 120);
        assert_eq!(clamp_gain_db(40), 18);

        assert_eq!(classify_category(0, 1000), BookCategory::NotStarted);
        assert_eq!(classify_category(500, 1000), BookCategory::Current);
        assert_eq!(classify_category(1000, 1000), BookCategory::Finished);
        assert_eq!(progress_permille(500, 1000), 500);
        assert_eq!(progress_permille(999_999, 1000), 1000);
        assert_eq!(remaining_at_speed(0, 10_000, 200), 5_000);
        assert_eq!(prev_chapter_target(4_500, 10_000, 0), 10_000);
        assert_eq!(prev_chapter_target(1_200, 10_000, 0), 0);
    }

    #[test]
    fn sleep_timer_and_pin_lifting() {
        assert_eq!(sleep_fade_gain_permille(60_000), 1000);
        assert_eq!(sleep_fade_gain_permille(15_000), 500);
        assert_eq!(sleep_fade_gain_permille(0), 0);
        assert_eq!(sleep_tick_ms(100, 500), 0);
        assert_eq!(pin_lifts(&[100, 110, 200], 46), vec![0, 1, 0]);
    }

    #[test]
    fn cover_seed_and_palettes() {
        let seed = extract_cover_seed(&[
            RgbColor { r: 230, g: 168, b: 48 },
            RgbColor { r: 210, g: 145, b: 40 },
        ]);
        assert!(seed.r > 180 && seed.g > 120);
        let pure_black = derive_palette(scheme_seed("VoiceBlue"), true, true, false);
        assert_eq!(pure_black.surface, "#000000");
    }

    #[test]
    fn sync_lww_and_tombstone_laws() {
        let a = SyncPlace { file_idx: 0, pos_ms: 12_000, played_at: 1000 };
        let b = SyncPlace { file_idx: 2, pos_ms: 45_000, played_at: 2500 };
        assert_eq!(merge_sync_place(a, a), a);
        assert_eq!(merge_sync_places(&[a, b]), Some(b));
        assert_eq!(clamp_sync_place(b, 30_000).pos_ms, 30_000);

        assert_eq!(resolve_bookmark_conflict(100, 200, 0), SyncBookmarkDecision::TakeRemote);
        assert_eq!(resolve_bookmark_conflict(300, 200, 0), SyncBookmarkDecision::KeepLocal);
        assert_eq!(resolve_bookmark_conflict(300, 200, 350), SyncBookmarkDecision::Tombstoned);
    }
}
