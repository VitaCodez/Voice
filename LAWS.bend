import Base
import ./bend/types.bend as T
import ./bend/playback.bend as Playback
import ./bend/sleeptimer.bend as Sleep
import ./bend/bookmarks.bend as Bookmarks
import ./bend/parallel.bend as Par
import ./bend/sync.bend as Sync

# ============================================================================
# Voice Desktop — Formal Laws (LAWS.bend)
# ============================================================================
# Every law below is mechanically proven in PROOF.bend and checked by running:
#   bend PROOF.bend
# No commit is valid unless all 28 laws check with ALL PROOFS CHECK.

# --- 1. Playback Position & Seeking Safety Laws ---

law clamp_pos_le_duration:
  for +pos: Nat
  for +dur: Nat
  {Nat.is_le(Playback.clamp_pos(pos, dur), dur) == True{} : Bool}

law clamp_in_span_strict_lt:
  for +local: Nat
  for +d: Nat
  {Nat.is_lt(Playback.clamp_in_span(local, 1n+d), 1n+d) == True{} : Bool}

law clamp_in_span_preserves_in_range:
  for +local: Nat
  for +d: Nat
  for h: {Nat.is_lt(local, 1n+d) == True{} : Bool}
  {Playback.clamp_in_span(local, 1n+d) == local : Nat}

law clamp_pos_idempotent:
  for +pos: Nat
  for +dur: Nat
  {Playback.clamp_pos(Playback.clamp_pos(pos, dur), dur) == Playback.clamp_pos(pos, dur) : Nat}

law rewind_le_pos:
  for +pos: Nat
  for +skip: Nat
  {Nat.is_le(Playback.rewind(pos, skip), pos) == True{} : Bool}

law rewind_zero_identity:
  for +pos: Nat
  {Playback.rewind(pos, 0n) == pos : Nat}

law forward_le_duration:
  for +pos: Nat
  for +dur: Nat
  for +skip: Nat
  {Nat.is_le(Playback.fast_forward(pos, dur, skip), dur) == True{} : Bool}

law auto_rewind_le_pos:
  for +pos: Nat
  for +pause_secs: Nat
  for +thresh_secs: Nat
  for +rewind_ms: Nat
  {Nat.is_le(Playback.auto_rewind(pos, pause_secs, thresh_secs, rewind_ms), pos) == True{} : Bool}

# --- 2. Playback Controls Bounds Laws ---

law speed_ge_min:
  for +s: Nat
  {Nat.is_ge(Playback.clamp_speed(s), 50n) == True{} : Bool}

law speed_le_max:
  for +s: Nat
  {Nat.is_le(Playback.clamp_speed(s), 350n) == True{} : Bool}

law skip_amount_ge_min:
  for +s: Nat
  {Nat.is_ge(Playback.clamp_skip_amount(s), 5n) == True{} : Bool}

law skip_amount_le_max:
  for +s: Nat
  {Nat.is_le(Playback.clamp_skip_amount(s), 120n) == True{} : Bool}

law gain_db_le_max:
  for +g: Nat
  {Nat.is_le(Playback.clamp_gain_db(g), 18n) == True{} : Bool}

# --- 3. Book Progress & Category Classification Laws ---

law progress_le_1000:
  for +pos: Nat
  for +dur: Nat
  {Nat.is_le(Playback.progress_permille(pos, dur), 1000n) == True{} : Bool}

law zero_pos_not_started:
  for +d: Nat
  {Playback.classify_category(0n, 1n+d) == T.NotStarted{} : T.BookCategory}

law end_pos_finished:
  for +d: Nat
  {Playback.classify_category(1n+d, 1n+d) == T.Finished{} : T.BookCategory}

# --- 4. Sleep Timer & Fade-Out Safety Laws ---

law sleep_tick_monotone:
  for +rem: Nat
  for +dt: Nat
  {Nat.is_le(Sleep.tick_ms(rem, dt), rem) == True{} : Bool}

law sleep_zero_stays_zero:
  for +dt: Nat
  {Sleep.tick_ms(0n, dt) == 0n : Nat}

law sleep_off_stays_off:
  for +dt: Nat
  {Sleep.tick_state(T.SleepOff{}, dt) == T.SleepOff{} : T.SleepTimerState}

law sleep_fade_le_1000:
  for +rem: Nat
  {Nat.is_le(Sleep.fade_gain_permille(rem), 1000n) == True{} : Bool}

# --- 5. Bookmark Safety Laws ---

def bookmark_pos(bm: T.BookmarkRec) -> Nat:
  match bm:
    case T.BookmarkRec{_, p, _}:
      p

law bookmark_pos_le_duration:
  for id: Nat
  for +pos: Nat
  for +dur: Nat
  for kind: T.BookmarkKind
  {Nat.is_le(bookmark_pos(Bookmarks.make_clamped(id, pos, dur, kind)), dur) == True{} : Bool}

law bookmark_add_increments_len:
  for bm: T.BookmarkRec
  for xs: List<&2, T.BookmarkRec>
  {List.length(&2, T.BookmarkRec, Bookmarks.add_bookmark(bm, xs)) == 1n+List.length(&2, T.BookmarkRec, xs) : Nat}

# --- 6. Parallel Correctness Law ---

law par_tree_sum_eq_seq:
  for +t: T.NatTree
  {Par.tree_sum(t) == Par.list_sum(Par.tree_to_list(t)) : Nat}

# --- 7. Cross-Device Sync Safety & Monotonicity Laws ---

law sync_merge_idempotent:
  for +a: Sync.SyncPlace
  {Sync.merge_place(a, a) == a : Sync.SyncPlace}

law sync_merge_ge_left_time:
  for +a: Sync.SyncPlace
  for +b: Sync.SyncPlace
  {Nat.is_ge(Sync.place_time(Sync.merge_place(a, b)), Sync.place_time(a)) == True{} : Bool}

law sync_merge_ge_right_time:
  for +a: Sync.SyncPlace
  for +b: Sync.SyncPlace
  {Nat.is_ge(Sync.place_time(Sync.merge_place(a, b)), Sync.place_time(b)) == True{} : Bool}

law sync_clamp_place_bounded:
  for p: Sync.SyncPlace
  for +dur: Nat
  {Nat.is_le(Sync.place_pos(Sync.clamp_place(p, dur)), dur) == True{} : Bool}

law sync_tombstone_wins_when_newer:
  for +lt: Nat
  for +rt: Nat
  {Sync.resolve_bookmark(lt, rt, 1n+Nat.max(lt, rt)) == Sync.Tombstoned{} : Sync.SyncBookmarkDecision}
