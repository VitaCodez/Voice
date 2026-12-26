import Base
import ./LAWS.bend as Laws
import ./bend/types.bend as T
import ./bend/playback.bend as Playback
import ./bend/sleeptimer.bend as Sleep
import ./bend/bookmarks.bend as Bookmarks
import ./bend/parallel.bend as Par
import ./bend/sync.bend as Sync

# ============================================================================
# Voice Desktop — Constructive Proofs of LAWS.bend (PROOF.bend)
# ============================================================================
# Run `bend PROOF.bend` to verify all 28 laws mathematically.

# --- Shared Arithmetic & Order Lemmas ---

def nat_le_refl(+a: Nat) -> {Nat.is_le(a, a) == True{} : Bool}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      nat_le_refl(p)

def bool_disc(b: Bool) -> Type:
  match b:
    case False{}:
      Unit
    case True{}:
      Empty

def absurd_empty(-A: Type, e: Empty) -> A:
  match e:

def false_to_empty(h: {False{} == True{} : Bool}) -> Empty:
  %h : bool_disc(_)
  Unit{}

def absurd_ft(-A: Type, h: {False{} == True{} : Bool}) -> A:
  absurd_empty(A, false_to_empty(h))

def nat_le_succ(+a: Nat, +b: Nat, h: {Nat.is_le(a, b) == True{} : Bool}) ->
  {Nat.is_le(a, 1n+b) == True{} : Bool}:
  match a b:
    case 0n _:
      {==}
    case 1n+ap 0n:
      absurd_ft({Nat.is_le(1n+ap, 1n) == True{} : Bool}, h)
    case 1n+ap 1n+bp:
      nat_le_succ(ap, bp, h)

def nat_min_le_r(+a: Nat, +b: Nat) -> {Nat.is_le(Nat.min(a, b), b) == True{} : Bool}:
  match a b:
    case 0n 0n:
      {==}
    case 0n 1n+bp:
      {==}
    case 1n+ap 0n:
      {==}
    case 1n+ap 1n+bp:
      nat_min_le_r(ap, bp)

def nat_min_idemp(+a: Nat, +b: Nat) -> {Nat.min(Nat.min(a, b), b) == Nat.min(a, b) : Nat}:
  match a b:
    case 0n 0n:
      {==}
    case 0n 1n+bp:
      {==}
    case 1n+ap 0n:
      {==}
    case 1n+ap 1n+bp:
      %nat_min_idemp(ap, bp) : {1n+Nat.min(Nat.min(ap, bp), bp) == 1n+_ : Nat}
      {==}

def nat_sub_le_l(+a: Nat, +b: Nat) -> {Nat.is_le(Nat.sub(a, b), a) == True{} : Bool}:
  match a b:
    case 0n _:
      {==}
    case 1n+ap 0n:
      nat_le_refl(ap)
    case 1n+ap 1n+bp:
      nat_le_succ(Nat.sub(ap, bp), ap, nat_sub_le_l(ap, bp))

def nat_sub_zero(+a: Nat) -> {Nat.sub(a, 0n) == a : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      {==}

def nat_max_le_bound(+a: Nat, +b: Nat, +m: Nat,
  ha: {Nat.is_le(a, m) == True{} : Bool},
  hb: {Nat.is_le(b, m) == True{} : Bool}) ->
  {Nat.is_le(Nat.max(a, b), m) == True{} : Bool}:
  match a b m:
    case 0n _ _:
      hb
    case 1n+ap 0n _:
      ha
    case 1n+ap 1n+bp 0n:
      ha
    case 1n+ap 1n+bp 1n+mp:
      nat_max_le_bound(ap, bp, mp, ha, hb)

def nat_add_zero(+a: Nat) -> {Nat.add(a, 0n) == a : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      %nat_add_zero(p) : {1n+Nat.add(p, 0n) == 1n+_ : Nat}
      {==}

def nat_add_assoc(a: Nat, b: Nat, c: Nat) ->
  {Nat.add(Nat.add(a, b), c) == Nat.add(a, Nat.add(b, c)) : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+ap:
      %nat_add_assoc(ap, b, c) : {1n+Nat.add(Nat.add(ap, b), c) == 1n+_ : Nat}
      {==}

def list_sum_append(+xs: List<&2, Nat>, +ys: List<&2, Nat>) ->
  {Par.list_sum(List.append(&2, Nat, xs, ys)) == Nat.add(Par.list_sum(xs), Par.list_sum(ys)) : Nat}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      %Equal.sym(Nat,
        Par.list_sum(List.append(&2, Nat, t, ys)),
        Nat.add(Par.list_sum(t), Par.list_sum(ys)),
        list_sum_append(t, ys)) : {Nat.add(h, _) == Nat.add(Nat.add(h, Par.list_sum(t)), Par.list_sum(ys)) : Nat}
      Equal.sym(Nat,
        Nat.add(Nat.add(h, Par.list_sum(t)), Par.list_sum(ys)),
        Nat.add(h, Nat.add(Par.list_sum(t), Par.list_sum(ys))),
        nat_add_assoc(h, Par.list_sum(t), Par.list_sum(ys)))

# --- 1. Playback Position & Seeking Proofs ---

def Laws.clamp_pos_le_duration(pos, dur):
  nat_min_le_r(pos, dur)

def nat_le_imp_lt_succ(+a: Nat, +b: Nat, h: {Nat.is_le(a, b) == True{} : Bool}) ->
  {Nat.is_lt(a, 1n+b) == True{} : Bool}:
  match a b:
    case 0n _:
      {==}
    case 1n+ap 0n:
      absurd_ft({Nat.is_lt(1n+ap, 1n) == True{} : Bool}, h)
    case 1n+ap 1n+bp:
      nat_le_imp_lt_succ(ap, bp, h)

def nat_lt_zero_false(+x: Nat, h: {Nat.is_lt(x, 0n) == True{} : Bool}) -> Empty:
  match x:
    case 0n:
      false_to_empty(h)
    case 1n+xp:
      false_to_empty(h)

def nat_min_l_of_lt_succ(+a: Nat, +b: Nat, h: {Nat.is_lt(a, 1n+b) == True{} : Bool}) ->
  {Nat.min(a, b) == a : Nat}:
  match a b:
    case 0n 0n:
      {==}
    case 0n 1n+bp:
      {==}
    case 1n+ap 0n:
      absurd_empty({Nat.min(1n+ap, 0n) == 1n+ap : Nat}, nat_lt_zero_false(ap, h))
    case 1n+ap 1n+bp:
      %nat_min_l_of_lt_succ(ap, bp, h) : {1n+Nat.min(ap, bp) == 1n+_ : Nat}
      {==}

def Laws.clamp_in_span_strict_lt(local, d):
  nat_le_imp_lt_succ(Nat.min(local, d), d, nat_min_le_r(local, d))

def Laws.clamp_in_span_preserves_in_range(local, d, h):
  nat_min_l_of_lt_succ(local, d, h)

def Laws.clamp_pos_idempotent(pos, dur):
  nat_min_idemp(pos, dur)

def Laws.rewind_le_pos(pos, skip):
  nat_sub_le_l(pos, skip)

def Laws.rewind_zero_identity(pos):
  nat_sub_zero(pos)

def Laws.forward_le_duration(pos, dur, skip):
  nat_min_le_r(Nat.add(pos, skip), dur)

def auto_rewind_le_pos.go(should: Bool, +pos: Nat, +rewind_ms: Nat) ->
  {Nat.is_le(Playback.auto_rewind.go(should, pos, rewind_ms), pos) == True{} : Bool}:
  match should:
    case False{}:
      nat_le_refl(pos)
    case True{}:
      nat_sub_le_l(pos, rewind_ms)

def Laws.auto_rewind_le_pos(pos, pause_secs, thresh_secs, rewind_ms):
  auto_rewind_le_pos.go(Nat.is_ge(pause_secs, thresh_secs), pos, rewind_ms)

# --- 2. Playback Controls Bounds Proofs ---

def Laws.speed_ge_min(s):
  Nat.max_ge_l(50n, Nat.min(s, 350n))

def Laws.speed_le_max(s):
  nat_max_le_bound(50n, Nat.min(s, 350n), 350n, {==}, nat_min_le_r(s, 350n))

def Laws.skip_amount_ge_min(s):
  Nat.max_ge_l(5n, Nat.min(s, 120n))

def Laws.skip_amount_le_max(s):
  nat_max_le_bound(5n, Nat.min(s, 120n), 120n, {==}, nat_min_le_r(s, 120n))

def Laws.gain_db_le_max(g):
  nat_min_le_r(g, 18n)

# --- 3. Book Progress & Category Classification Proofs ---

def Laws.progress_le_1000(pos, dur):
  match dur:
    case 0n:
      {==}
    case 1n+dp:
      nat_min_le_r(Pair.fst(Nat, Nat, Nat.divmod(Nat.mul(Playback.clamp_pos(pos, 1n+dp), 1000n), 1n+dp)), 1000n)

def Laws.zero_pos_not_started(d):
  {==}

def classify_done(+pos: Nat, +dur: Nat, h: {Nat.is_ge(pos, dur) == True{} : Bool}) ->
  {Playback.classify_category.nz(Nat.is_ge(pos, dur), pos) == T.Finished{} : T.BookCategory}:
  %Equal.sym(Bool, Nat.is_ge(pos, dur), True{}, h) : {Playback.classify_category.nz(_, pos) == T.Finished{} : T.BookCategory}
  {==}

def Laws.end_pos_finished(d):
  classify_done(1n+d, 1n+d, Nat.ge_refl(1n+d))

# --- 4. Sleep Timer & Fade-Out Safety Proofs ---

def Laws.sleep_tick_monotone(rem, dt):
  nat_sub_le_l(rem, dt)

def Laws.sleep_zero_stays_zero(dt):
  {==}

def Laws.sleep_off_stays_off(dt):
  {==}

def sleep_fade_le_1000.go(in_fade: Bool, +rem: Nat) ->
  {Nat.is_le(Sleep.fade_gain_permille.go(in_fade, rem), 1000n) == True{} : Bool}:
  match in_fade:
    case False{}:
      {==}
    case True{}:
      nat_min_le_r(Pair.fst(Nat, Nat, Nat.divmod(rem, 30n)), 1000n)

def Laws.sleep_fade_le_1000(rem):
  sleep_fade_le_1000.go(Nat.is_lt(rem, 30000n), rem)

# --- 5. Bookmark Safety Proofs ---

def Laws.bookmark_pos_le_duration(id, pos, dur, kind):
  nat_min_le_r(pos, dur)

def Laws.bookmark_add_increments_len(bm, xs):
  {==}

# --- 6. Parallel Equivalence Proof ---

def Laws.par_tree_sum_eq_seq(t):
  match t:
    case T.NLeaf{+v}:
      Equal.sym(Nat, Nat.add(v, 0n), v, nat_add_zero(v))
    case T.NNode{+l, +r}:
      %Equal.sym(Nat, Par.tree_sum(l), Par.list_sum(Par.tree_to_list(l)), Laws.par_tree_sum_eq_seq(l)) : {Nat.add(_, Par.tree_sum(r)) == Par.list_sum(List.append(&2, Nat, Par.tree_to_list(l), Par.tree_to_list(r))) : Nat}
      %Equal.sym(Nat, Par.tree_sum(r), Par.list_sum(Par.tree_to_list(r)), Laws.par_tree_sum_eq_seq(r)) : {Nat.add(Par.list_sum(Par.tree_to_list(l)), _) == Par.list_sum(List.append(&2, Nat, Par.tree_to_list(l), Par.tree_to_list(r))) : Nat}
      Equal.sym(Nat,
        Par.list_sum(List.append(&2, Nat, Par.tree_to_list(l), Par.tree_to_list(r))),
        Nat.add(Par.list_sum(Par.tree_to_list(l)), Par.list_sum(Par.tree_to_list(r))),
        list_sum_append(Par.tree_to_list(l), Par.tree_to_list(r)))

# --- 7. Cross-Device Sync Safety & Monotonicity Proofs ---

def nat_gt_irrefl(+a: Nat) -> {Nat.is_gt(a, a) == False{} : Bool}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      nat_gt_irrefl(p)

def nat_gt_imp_ge(+a: Nat, +b: Nat, h: {Nat.is_gt(a, b) == True{} : Bool}) ->
  {Nat.is_ge(a, b) == True{} : Bool}:
  match a b:
    case 0n 0n:
      {==}
    case 0n 1n+bp:
      h
    case 1n+ap 0n:
      {==}
    case 1n+ap 1n+bp:
      nat_gt_imp_ge(ap, bp, h)

def nat_not_gt_imp_ge_flip(+a: Nat, +b: Nat, h: {Nat.is_gt(b, a) == False{} : Bool}) ->
  {Nat.is_ge(a, b) == True{} : Bool}:
  match a b:
    case 0n 0n:
      {==}
    case 0n 1n+bp:
      absurd_ft({Nat.is_ge(0n, 1n+bp) == True{} : Bool}, Equal.sym(Bool, True{}, False{}, h))
    case 1n+ap 0n:
      {==}
    case 1n+ap 1n+bp:
      nat_not_gt_imp_ge_flip(ap, bp, h)

def nat_ge_succ_self(+a: Nat) -> {Nat.is_ge(1n+a, a) == True{} : Bool}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      nat_ge_succ_self(p)

def merge_idem_go(+a: Sync.SyncPlace, h: {Nat.is_gt(Sync.place_time(a), Sync.place_time(a)) == False{} : Bool}) ->
  {Sync.merge_place.pick(Nat.is_gt(Sync.place_time(a), Sync.place_time(a)), a, a) == a : Sync.SyncPlace}:
  %Equal.sym(Bool, Nat.is_gt(Sync.place_time(a), Sync.place_time(a)), False{}, h) : {Sync.merge_place.pick(_, a, a) == a : Sync.SyncPlace}
  {==}

def Laws.sync_merge_idempotent(a):
  merge_idem_go(a, nat_gt_irrefl(Sync.place_time(a)))

def merge_ge_l.go(c: Bool, +a: Sync.SyncPlace, +b: Sync.SyncPlace,
  eq: {Nat.is_gt(Sync.place_time(b), Sync.place_time(a)) == c : Bool}) ->
  {Nat.is_ge(Sync.place_time(Sync.merge_place.pick(c, a, b)), Sync.place_time(a)) == True{} : Bool}:
  match c:
    case True{}:
      nat_gt_imp_ge(Sync.place_time(b), Sync.place_time(a), eq)
    case False{}:
      Nat.ge_refl(Sync.place_time(a))

def Laws.sync_merge_ge_left_time(a, b):
  merge_ge_l.go(Nat.is_gt(Sync.place_time(b), Sync.place_time(a)), a, b, {==})

def merge_ge_r.go(c: Bool, +a: Sync.SyncPlace, +b: Sync.SyncPlace,
  eq: {Nat.is_gt(Sync.place_time(b), Sync.place_time(a)) == c : Bool}) ->
  {Nat.is_ge(Sync.place_time(Sync.merge_place.pick(c, a, b)), Sync.place_time(b)) == True{} : Bool}:
  match c:
    case True{}:
      Nat.ge_refl(Sync.place_time(b))
    case False{}:
      nat_not_gt_imp_ge_flip(Sync.place_time(a), Sync.place_time(b), eq)

def Laws.sync_merge_ge_right_time(a, b):
  merge_ge_r.go(Nat.is_gt(Sync.place_time(b), Sync.place_time(a)), a, b, {==})

def Laws.sync_clamp_place_bounded(p, dur):
  match p:
    case Sync.SyncPlace{_, +pos, _}:
      nat_min_le_r(pos, dur)

def tombstone_wins.go(+m: Nat, rn: Bool, h: {Nat.is_ge(1n+m, m) == True{} : Bool}) ->
  {Sync.resolve_bookmark.go(Bool.and(True{}, Nat.is_ge(1n+m, m)), rn) == Sync.Tombstoned{} : Sync.SyncBookmarkDecision}:
  %Equal.sym(Bool, Nat.is_ge(1n+m, m), True{}, h) : {Sync.resolve_bookmark.go(Bool.and(True{}, _), rn) == Sync.Tombstoned{} : Sync.SyncBookmarkDecision}
  {==}

def Laws.sync_tombstone_wins_when_newer(lt, rt):
  tombstone_wins.go(Nat.max(lt, rt), Nat.is_gt(rt, lt), nat_ge_succ_self(Nat.max(lt, rt)))
