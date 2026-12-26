import Base
import ./types.bend as T

# Voice Desktop — Formally Verified Playback & Chapter Engine
# All bounds and invariants here are proven in LAWS.bend / PROOF.bend.

# Clamps a playback position to [0, duration].
def clamp_pos(+pos: Nat, +duration: Nat) -> Nat:
  Nat.min(pos, duration)

# Clamps a raw local audio timestamp strictly inside a file span [0, span_dur),
# preventing bitrate-estimated MP3 overshoots from spilling into a different chapter file.
def clamp_in_span(+local_ms: Nat, +span_dur: Nat) -> Nat:
  match span_dur:
    case 0n:
      0n
    case 1n+d:
      Nat.min(local_ms, d)

# Rewinds by `skip_ms`, saturating cleanly at 0.
def rewind(+pos: Nat, +skip_ms: Nat) -> Nat:
  Nat.sub(pos, skip_ms)

# Fast-forwards by `skip_ms`, clamping cleanly to `duration`.
def fast_forward(+pos: Nat, +duration: Nat, +skip_ms: Nat) -> Nat:
  clamp_pos(Nat.add(pos, skip_ms), duration)

# Voice's smart auto-rewind on resume:
# If paused for at least `threshold_secs`, rewinds by `rewind_ms`; otherwise keeps `pos`.
def auto_rewind.go(should: Bool, pos: Nat, rewind_ms: Nat) -> Nat:
  match should:
    case False{}:
      pos
    case True{}:
      Nat.sub(pos, rewind_ms)

def auto_rewind(+pos: Nat, +pause_secs: Nat, +threshold_secs: Nat, +rewind_ms: Nat) -> Nat:
  auto_rewind.go(Nat.is_ge(pause_secs, threshold_secs), pos, rewind_ms)

# Clamps playback speed (in hundredths, e.g. 100 = 1.00x) to [50, 350] (0.50x..3.50x).
def clamp_speed(+speed_centis: Nat) -> Nat:
  Nat.max(50n, Nat.min(speed_centis, 350n))

# Clamps skip amount (in seconds) to [5, 120].
def clamp_skip_amount(+secs: Nat) -> Nat:
  Nat.max(5n, Nat.min(secs, 120n))

# Clamps volume boost gain (in dB) to [0, 18].
def clamp_gain_db(+gain_db: Nat) -> Nat:
  Nat.min(gain_db, 18n)

# Classifies a book into NotStarted, Current, or Finished based on position and duration.
def classify_category.nz(done: Bool, pos: Nat) -> T.BookCategory:
  match done:
    case True{}:
      T.Finished{}
    case False{}:
      match pos:
        case 0n:
          T.NotStarted{}
        case 1n+_:
          T.Current{}

def classify_category(+pos: Nat, +duration: Nat) -> T.BookCategory:
  match duration:
    case 0n:
      T.NotStarted{}
    case 1n+dp:
      classify_category.nz(Nat.is_ge(pos, 1n+dp), pos)

# Computes book progress in permille [0, 1000] safely without ever exceeding 1000.
def progress_permille.go(pos: Nat, dur: Nat) -> Nat:
  Nat.min(Pair.fst(Nat, Nat, Nat.divmod(Nat.mul(pos, 1000n), dur)), 1000n)

def progress_permille(+pos: Nat, +duration: Nat) -> Nat:
  match duration:
    case 0n:
      0n
    case 1n+dp:
      progress_permille.go(clamp_pos(pos, 1n+dp), 1n+dp)

# Computes speed-adjusted remaining milliseconds: ceil-safe integer division by speed_centis.
def remaining_at_speed(+pos: Nat, +duration: Nat, +speed_centis: Nat) -> Nat:
  rem = Nat.sub(duration, clamp_pos(pos, duration))
  spd = clamp_speed(speed_centis)
  Pair.fst(Nat, Nat, Nat.divmod(Nat.mul(rem, 100n), spd))

# Maps a book-global position to the active chapter (index, local offset, chapter duration).
def chapter_at_pos.pick(rest: List<&2, T.ChapterSpan>, in_chap: Bool, +idx: Nat, +start: Nat,
  +dur: Nat, +pos: Nat) -> T.ChapterPos:
  match rest in_chap:
    case _ True{}:
      T.ChapterPos{idx, Nat.sub(pos, start), dur}
    case Nil{} False{}:
      T.ChapterPos{idx, dur, dur}
    case Con{T.ChapterSpan{+nidx, +nstart, +ndur}, t} False{}:
      chapter_at_pos.pick(t, Nat.is_lt(pos, Nat.add(nstart, ndur)), nidx, nstart, ndur, pos)

def chapter_at_pos(chapters: List<&2, T.ChapterSpan>, +pos: Nat) -> T.ChapterPos:
  match chapters:
    case Nil{}:
      T.ChapterPos{0n, 0n, 0n}
    case Con{T.ChapterSpan{+idx, +start, +dur}, t}:
      chapter_at_pos.pick(t, Nat.is_lt(pos, Nat.add(start, dur)), idx, start, dur, pos)

# Smart previous chapter:
# If > 3000ms into the current chapter, jump to start of current chapter;
# otherwise jump to start of previous chapter (or 0 if already in chapter 0).
def prev_chapter_target.go(past_threshold: Bool, cur_start: Nat, prev_start: Nat) -> Nat:
  match past_threshold:
    case True{}:
      cur_start
    case False{}:
      prev_start

def prev_chapter_target(+local_ms: Nat, +cur_start: Nat, +prev_start: Nat) -> Nat:
  prev_chapter_target.go(Nat.is_gt(local_ms, 3000n), cur_start, prev_start)
