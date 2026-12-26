import Base
import ./types.bend as T
import ./playback.bend as Playback

# Voice Desktop — Formally Verified Cross-Device Sync Merge Engine
# Implements conflict-free Last-Write-Wins (LWW) merging compatible with
# Voice Android's `.voice/sync-<device>.json` protocol.

type SyncPlace is Data:
  SyncPlace{file_idx: Nat, pos_ms: Nat, played_at: Nat}

type SyncPlaceTree is Data:
  PLeaf{place: SyncPlace}
  PNode{left: SyncPlaceTree, right: SyncPlaceTree}

type SyncBookmarkDecision is Data:
  KeepLocal{}
  TakeRemote{}
  Tombstoned{}

# Extracts timestamp from SyncPlace
def place_time(p: SyncPlace) -> Nat:
  match p:
    case SyncPlace{_, _, ts}:
      ts

def place_pos(p: SyncPlace) -> Nat:
  match p:
    case SyncPlace{_, pos, _}:
      pos

# Clamps a SyncPlace's position to a chapter/book duration
def clamp_place(p: SyncPlace, +dur: Nat) -> SyncPlace:
  match p:
    case SyncPlace{f, pos, ts}:
      SyncPlace{f, Playback.clamp_pos(pos, dur), ts}

# LWW merge of two playback positions: strictly newer `played_at` wins;
# on ties, local `a` is preserved (so merging with self is idempotent).
def merge_place.pick(remote_newer: Bool, a: SyncPlace, b: SyncPlace) -> SyncPlace:
  match remote_newer:
    case True{}:
      b
    case False{}:
      a

def merge_place(+a: SyncPlace, +b: SyncPlace) -> SyncPlace:
  merge_place.pick(Nat.is_gt(place_time(b), place_time(a)), a, b)

# Parallel divide-and-conquer merge across N synced devices!
def par_merge_places(tree: SyncPlaceTree) -> SyncPlace:
  match tree:
    case PLeaf{p}:
      p
    case PNode{l, r}:
      a b = par_merge_places(l) par_merge_places(r)
      merge_place(a, b)

# Resolves bookmark vs tombstone (deletion) conflict by latest timestamp:
# - If deleted_at >= max(local_changed, remote_changed) and deleted_at > 0 -> Tombstoned
# - Else if remote_changed > local_changed -> TakeRemote
# - Else -> KeepLocal
def resolve_bookmark.alive(remote_newer: Bool) -> SyncBookmarkDecision:
  match remote_newer:
    case True{}:
      TakeRemote{}
    case False{}:
      KeepLocal{}

def resolve_bookmark.go(is_deleted: Bool, remote_newer: Bool) -> SyncBookmarkDecision:
  match is_deleted:
    case True{}:
      Tombstoned{}
    case False{}:
      resolve_bookmark.alive(remote_newer)

def resolve_bookmark(+local_ts: Nat, +remote_ts: Nat, +deleted_ts: Nat) -> SyncBookmarkDecision:
  +best_alive = Nat.max(local_ts, remote_ts)
  +is_del = Bool.and(Nat.is_gt(deleted_ts, 0n), Nat.is_ge(deleted_ts, best_alive))
  resolve_bookmark.go(is_del, Nat.is_gt(remote_ts, local_ts))
