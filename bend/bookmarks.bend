import Base
import ./types.bend as T
import ./playback.bend as P

# Voice Desktop — Formally Verified Bookmarks, Pin Layout & History Engine

def kind_eq(a: T.BookmarkKind, b: T.BookmarkKind) -> Bool:
  match a b:
    case T.Note{} T.Note{}:
      True{}
    case T.Favorite{} T.Favorite{}:
      True{}
    case T.Quote{} T.Quote{}:
      True{}
    case T.Revisit{} T.Revisit{}:
      True{}
    case _ _:
      False{}

# Creates a bookmark with its position guaranteed <= duration.
def make_clamped(id: Nat, +pos_ms: Nat, +duration_ms: Nat, kind: T.BookmarkKind) -> T.BookmarkRec:
  T.BookmarkRec{id, P.clamp_pos(pos_ms, duration_ms), kind}

# Prepends a bookmark to the list.
def add_bookmark(bm: T.BookmarkRec, list: List<&2, T.BookmarkRec>) -> List<&2, T.BookmarkRec>:
  Con{bm, list}

# Counts bookmarks matching a filter.
def matches_filter(f: T.BookmarkFilter, k: T.BookmarkKind) -> Bool:
  match f:
    case T.FilterAll{}:
      True{}
    case T.FilterKind{want}:
      kind_eq(want, k)

def count_matching.step(ok: Bool, rest: Nat) -> Nat:
  match ok:
    case True{}:
      1n+rest
    case False{}:
      rest

def count_matching(+f: T.BookmarkFilter, xs: List<&2, T.BookmarkRec>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case Con{h, t}:
      T.BookmarkRec{_, _, k} = h
      count_matching.step(matches_filter(f, k), count_matching(f, t))

# Filters a bookmark list by category.
def filter_by.step(ok: Bool, h: T.BookmarkRec, rest: List<&2, T.BookmarkRec>) -> List<&2, T.BookmarkRec>:
  match ok:
    case True{}:
      Con{h, rest}
    case False{}:
      rest

def filter_by(+f: T.BookmarkFilter, xs: List<&2, T.BookmarkRec>) -> List<&2, T.BookmarkRec>:
  match xs:
    case Nil{}:
      Nil{}
    case Con{h, t}:
      T.BookmarkRec{+id, +pos, +k} = h
      filter_by.step(matches_filter(f, k), T.BookmarkRec{id, pos, k}, filter_by(f, t))

# 2-row collision-free pin lifting for BookBar (mirrors Voice's BookBar.kt pinLifts).
# Input: sorted x positions (in pixels/units) and minimum spacing `pin_w`.
# Output: row index (0 or 1) for each pin so neighboring pins never collide.
def pin_lifts.go(xs: List<&2, Nat>, +r0: Nat, +r1: Nat, +pin_w: Nat) -> List<&2, Nat>:
  match xs:
    case Nil{}:
      Nil{}
    case Con{+x, t}:
      +fits0 = Nat.is_ge(x, r0)
      +fits1 = Nat.is_ge(x, r1)
      +prefer0 = Nat.is_le(r0, r1)
      +use0 = Bool.or(fits0, Bool.and(Bool.not(fits1), prefer0))
      +next_x = Nat.add(x, pin_w)
      row = Bool.pick(Nat, use0, 0n, 1n)
      nr0 = Bool.pick(Nat, use0, next_x, r0)
      nr1 = Bool.pick(Nat, use0, r1, next_x)
      Con{row, pin_lifts.go(t, nr0, nr1, pin_w)}

def pin_lifts(xs: List<&2, Nat>, +pin_w: Nat) -> List<&2, Nat>:
  pin_lifts.go(xs, 0n, 0n, pin_w)

# Groups a history entry by days ago (0 = Today, 1 = Yesterday, 2+ = Earlier).
def day_bucket(days_ago: Nat) -> T.DayBucket:
  match days_ago:
    case 0n:
      T.DayToday{}
    case 1n:
      T.DayYesterday{}
    case 2n+_:
      T.DayEarlier{}
