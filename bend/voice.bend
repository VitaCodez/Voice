import Base
import ./types.bend as T
import ./playback.bend as Playback
import ./sleeptimer.bend as Sleep
import ./bookmarks.bend as Bookmarks
import ./parallel.bend as Par
import ./sync.bend as Sync

# Voice Desktop — Unified Bend 2 Engine API
# Compiled via:
#   bend bend/voice.bend -o src/generated/voice-bend.mjs  (for Electron Desktop UI)
#   bend bend/voice.bend -o build/voice-engine.c          (parallel multi-core/GPU C)

# --- Playback & Chapter State Machine ---

def clamp_pos(pos: Nat, duration: Nat) -> Nat:
  Playback.clamp_pos(pos, duration)

def clamp_in_span(local_ms: Nat, span_dur: Nat) -> Nat:
  Playback.clamp_in_span(local_ms, span_dur)

def rewind(pos: Nat, skip_ms: Nat) -> Nat:
  Playback.rewind(pos, skip_ms)

def fast_forward(pos: Nat, duration: Nat, skip_ms: Nat) -> Nat:
  Playback.fast_forward(pos, duration, skip_ms)

def auto_rewind(pos: Nat, pause_secs: Nat, threshold_secs: Nat, rewind_ms: Nat) -> Nat:
  Playback.auto_rewind(pos, pause_secs, threshold_secs, rewind_ms)

def clamp_speed(speed_centis: Nat) -> Nat:
  Playback.clamp_speed(speed_centis)

def clamp_skip_amount(secs: Nat) -> Nat:
  Playback.clamp_skip_amount(secs)

def clamp_gain_db(gain_db: Nat) -> Nat:
  Playback.clamp_gain_db(gain_db)

def classify_category(pos: Nat, duration: Nat) -> T.BookCategory:
  Playback.classify_category(pos, duration)

def progress_permille(pos: Nat, duration: Nat) -> Nat:
  Playback.progress_permille(pos, duration)

def remaining_at_speed(pos: Nat, duration: Nat, speed_centis: Nat) -> Nat:
  Playback.remaining_at_speed(pos, duration, speed_centis)

def chapter_at_pos(chapters: List<&2, T.ChapterSpan>, pos: Nat) -> T.ChapterPos:
  Playback.chapter_at_pos(chapters, pos)

def prev_chapter_target(local_ms: Nat, cur_start: Nat, prev_start: Nat) -> Nat:
  Playback.prev_chapter_target(local_ms, cur_start, prev_start)

# --- Sleep Timer & Fade-Out Engine ---

def sleep_tick_ms(remaining_ms: Nat, dt_ms: Nat) -> Nat:
  Sleep.tick_ms(remaining_ms, dt_ms)

def sleep_tick_state(state: T.SleepTimerState, dt_ms: Nat) -> T.SleepTimerState:
  Sleep.tick_state(state, dt_ms)

def sleep_extend(state: T.SleepTimerState, extra_ms: Nat) -> T.SleepTimerState:
  Sleep.extend_timer(state, extra_ms)

def sleep_is_active(state: T.SleepTimerState) -> Bool:
  Sleep.is_active(state)

def sleep_fade_gain_permille(remaining_ms: Nat) -> Nat:
  Sleep.fade_gain_permille(remaining_ms)

# --- Bookmarks, Pin Layout & History Engine ---

def bookmark_make_clamped(id: Nat, pos_ms: Nat, duration_ms: Nat, kind: T.BookmarkKind) -> T.BookmarkRec:
  Bookmarks.make_clamped(id, pos_ms, duration_ms, kind)

def bookmark_count_matching(f: T.BookmarkFilter, xs: List<&2, T.BookmarkRec>) -> Nat:
  Bookmarks.count_matching(f, xs)

def bookmark_filter_by(f: T.BookmarkFilter, xs: List<&2, T.BookmarkRec>) -> List<&2, T.BookmarkRec>:
  Bookmarks.filter_by(f, xs)

def pin_lifts(xs: List<&2, Nat>, pin_w: Nat) -> List<&2, Nat>:
  Bookmarks.pin_lifts(xs, pin_w)

def day_bucket(days_ago: Nat) -> T.DayBucket:
  Bookmarks.day_bucket(days_ago)

# --- Massively Parallel Algorithms ---

def par_tree_sum(tree: T.NatTree) -> Nat:
  Par.tree_sum(tree)

def par_extract_cover_seed(tree: T.ColorTree) -> T.Rgb:
  Par.extract_cover_seed_par(tree)

def derive_cover_palette(seed: T.Rgb, dark: Bool, pure_black: Bool) -> T.Palette:
  Par.derive_palette(seed, dark, pure_black, True{})

def derive_scheme_palette(scheme_id: Nat, dark: Bool, pure_black: Bool) -> T.Palette:
  Par.derive_palette(Par.scheme_seed(scheme_id), dark, pure_black, False{})

def par_analyze_energy(tree: T.EnergyTree) -> T.EnergyStats:
  Par.analyze_energy_tree_par(tree)

def par_summarize_library(tree: T.BookStatTree) -> T.LibraryStats:
  Par.summarize_library_par(tree)

def par_sort_books(tree: T.SortTree) -> List<&2, T.SortEntry>:
  Par.par_sort_books(tree)

def par_gen_stars(depth: Nat) -> List<&2, T.Star>:
  Par.gen_stars_par(depth, 0)

def par_gen_wave(+depth: Nat, phase_pm: U32, amp_pm: U32, wavelength_px: U32, width_px: U32) -> List<&2, T.WaveSample>:
  Par.gen_wave_par(depth, 0, U32.shln(1, depth), phase_pm, amp_pm, wavelength_px, width_px)

# --- Cross-Device Sync Engine ---

def sync_clamp_place(p: Sync.SyncPlace, dur: Nat) -> Sync.SyncPlace:
  Sync.clamp_place(p, dur)

def sync_merge_place(a: Sync.SyncPlace, b: Sync.SyncPlace) -> Sync.SyncPlace:
  Sync.merge_place(a, b)

def par_sync_merge_places(tree: Sync.SyncPlaceTree) -> Sync.SyncPlace:
  Sync.par_merge_places(tree)

def sync_resolve_bookmark(local_ts: Nat, remote_ts: Nat, deleted_ts: Nat) -> Sync.SyncBookmarkDecision:
  Sync.resolve_bookmark(local_ts, remote_ts, deleted_ts)
