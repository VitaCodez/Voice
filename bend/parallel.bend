import Base
import ./types.bend as T

# Voice Desktop — Massively Parallel Divide-and-Conquer Engine
# Uses Bend's balanced binary fork-join parallel calls (`a b = f(l) g(r)`)
# for cover color extraction, Material 3 palette derivation, audio energy &
# silence analysis, library aggregation, merge-sort, star fields, and waves.

# ============================================================================
# 1. Parallel Tree Reduction (Proven Equal to Sequential Fold in PROOF.bend)
# ============================================================================

def tree_sum(t: T.NatTree) -> Nat:
  match t:
    case T.NLeaf{v}:
      v
    case T.NNode{l, r}:
      a b = tree_sum(l) tree_sum(r)
      Nat.add(a, b)

def tree_to_list(t: T.NatTree) -> List<&2, Nat>:
  match t:
    case T.NLeaf{v}:
      Con{v, Nil{}}
    case T.NNode{l, r}:
      a b = tree_to_list(l) tree_to_list(r)
      List.append(&2, Nat, a, b)

def list_sum(xs: List<&2, Nat>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case Con{h, t}:
      Nat.add(h, list_sum(t))

# ============================================================================
# 2. Parallel Cover Color Extraction (Vibrant Seed Scorer)
# ============================================================================

def u32_pick(c: Bool, a: U32, b: U32) -> U32:
  match c:
    case True{}:
      a
    case False{}:
      b

def score_pixel.calc(+r: U32, +g: U32, +b: U32, +hi: U32, +lo: U32) -> T.ColorAccum:
  +chroma = (hi - lo : U32)
  +lum = ((r * 299 + g * 587 + b * 114) / 1000 : U32)
  # Prefer rich saturation and mid-luminance (avoid washed-out whites & muddy blacks)
  +lum_dist = u32_pick((lum > 128 : U32), (lum - 128 : U32), (128 - lum : U32))
  +lum_bonus = u32_pick((lum_dist < 110 : U32), (110 - lum_dist : U32), 4)
  +sat_weight = ((chroma * chroma) / 32 : U32)
  +w = u32_pick((chroma > 28 : U32), (((sat_weight * lum_bonus) / 100) + 1 : U32), 1)
  +score = ((chroma * 4 + lum_bonus * 2) : U32)
  T.ColorAccum{
    (r * w : U32),
    (g * w : U32),
    (b * w : U32),
    w,
    score,
    r,
    g,
    b
  }

def score_pixel(c: T.Rgb) -> T.ColorAccum:
  T.Rgb{+r, +g, +b} = c
  +hi = U32.max(r, U32.max(g, b))
  +lo = U32.min(r, U32.min(g, b))
  score_pixel.calc(r, g, b, hi, lo)

def merge_color_accum.pick(left_wins: Bool, +sr: U32, +sg: U32, +sb: U32, +tw: U32,
  +as_: U32, +ar: U32, +ag: U32, +ab: U32,
  +bs: U32, +br: U32, +bg: U32, +bb: U32) -> T.ColorAccum:
  match left_wins:
    case True{}:
      T.ColorAccum{sr, sg, sb, tw, as_, ar, ag, ab}
    case False{}:
      T.ColorAccum{sr, sg, sb, tw, bs, br, bg, bb}

def merge_color_accum(a: T.ColorAccum, b: T.ColorAccum) -> T.ColorAccum:
  T.ColorAccum{ar1, ag1, ab1, aw, +as_, +abr, +abg, +abb} = a
  T.ColorAccum{br1, bg1, bb1, bw, +bs, +bbr, +bbg, +bbb} = b
  merge_color_accum.pick(
    (as_ >= bs : U32),
    (ar1 + br1 : U32),
    (ag1 + bg1 : U32),
    (ab1 + bb1 : U32),
    (aw + bw : U32),
    as_, abr, abg, abb,
    bs, bbr, bbg, bbb
  )

def reduce_cover_tree(tree: T.ColorTree) -> T.ColorAccum:
  match tree:
    case T.CLeaf{rgb}:
      score_pixel(rgb)
    case T.CNode{l, r}:
      a b = reduce_cover_tree(l) reduce_cover_tree(r)
      merge_color_accum(a, b)

def finalize_seed.go(has_weight: Bool, +sr: U32, +sg: U32, +sb: U32, +tw: U32,
  +best_score: U32, +br: U32, +bg: U32, +bb: U32) -> T.Rgb:
  match has_weight:
    case False{}:
      # Fallback to signature Voice Blue (#003B7F)
      T.Rgb{0, 59, 127}
    case True{}:
      +avg_r = (sr / tw : U32)
      +avg_g = (sg / tw : U32)
      +avg_b = (sb / tw : U32)
      # Blend 65% vibrant weighted average with 35% peak vibrant color for MaterialKolor punch
      +use_blend = (best_score > 160 : U32)
      +fr = u32_pick(use_blend, ((avg_r * 65 + br * 35) / 100 : U32), avg_r)
      +fg = u32_pick(use_blend, ((avg_g * 65 + bg * 35) / 100 : U32), avg_g)
      +fb = u32_pick(use_blend, ((avg_b * 65 + bb * 35) / 100 : U32), avg_b)
      T.Rgb{U32.clamp(fr, 0, 255), U32.clamp(fg, 0, 255), U32.clamp(fb, 0, 255)}

def finalize_seed(acc: T.ColorAccum) -> T.Rgb:
  match acc:
    case T.ColorAccum{+sr, +sg, +sb, +tw, +bs, +br, +bg, +bb}:
      finalize_seed.go((tw > 0 : U32), sr, sg, sb, tw, bs, br, bg, bb)

def extract_cover_seed_par(tree: T.ColorTree) -> T.Rgb:
  finalize_seed(reduce_cover_tree(tree))

# ============================================================================
# 3. Material 3 Expressive Dynamic Palette Generator (RGB <-> HSL Tonal Spots)
# ============================================================================

def pack_rgb(+r: U32, +g: U32, +b: U32) -> U32:
  +rc = U32.clamp(r, 0, 255)
  +gc = U32.clamp(g, 0, 255)
  +bc = U32.clamp(b, 0, 255)
  (((rc * 65536 : U32) + (gc * 256 : U32) : U32) + bc : U32)

def f32_pick(c: Bool, a: F32, b: F32) -> F32:
  match c:
    case True{}:
      a
    case False{}:
      b

def hue_to_rgb(+p: F32, +q: F32, +t_in: F32) -> F32:
  +t1 = f32_pick((t_in < 0.0 : F32), (t_in + 1.0 : F32), t_in)
  +t = f32_pick((t1 > 1.0 : F32), (t1 - 1.0 : F32), t1)
  +c1 = (t < 0.1666667 : F32)
  +c2 = (t < 0.5 : F32)
  +c3 = (t < 0.6666667 : F32)
  +v1 = (p + (q - p) * 6.0 * t : F32)
  +v3 = (p + (q - p) * (0.6666667 - t) * 6.0 : F32)
  f32_pick(c1, v1, f32_pick(c2, q, f32_pick(c3, v3, p)))

# Converts HSL (h in 0..360, s in 0..1, l in 0..1) to packed 0xRRGGBB U32.
def hsl_to_hex(+h_deg: F32, +s: F32, +l: F32) -> U32:
  +hw = F32.mod((F32.mod(h_deg, 360.0) + 360.0 : F32), 360.0)
  +h = (hw / 360.0 : F32)
  +sc = F32.clamp(s, 0.0, 1.0)
  +lc = F32.clamp(l, 0.0, 1.0)
  +q = f32_pick((lc < 0.5 : F32), (lc * (1.0 + sc) : F32), ((lc + sc) - (lc * sc) : F32))
  +p = (2.0 * lc - q : F32)
  +rf = hue_to_rgb(p, q, (h + 0.3333333 : F32))
  +gf = hue_to_rgb(p, q, h)
  +bf = hue_to_rgb(p, q, (h - 0.3333333 : F32))
  +r = F32.to_u32(F32.round((rf * 255.0 : F32)))
  +g = F32.to_u32(F32.round((gf * 255.0 : F32)))
  +b = F32.to_u32(F32.round((bf * 255.0 : F32)))
  pack_rgb(r, g, b)

type Hsl is Data:
  Hsl{h: F32, s: F32, l: F32}

def rgb_to_hsl.go(+rf: F32, +gf: F32, +bf: F32, +hi: F32, +lo: F32) -> Hsl:
  +d = (hi - lo : F32)
  +l = ((hi + lo) * 0.5 : F32)
  +is_gray = (d < 0.001 : F32)
  +s_den = f32_pick((l > 0.5 : F32), (2.0 - hi - lo : F32), (hi + lo : F32))
  +s_safe = f32_pick((s_den < 0.001 : F32), 1.0, s_den)
  +s = f32_pick(is_gray, 0.0, (d / s_safe : F32))
  +d_safe = f32_pick(is_gray, 1.0, d)
  +r_max = (rf >= gf : F32) && (rf >= bf : F32)
  +g_max = (gf >= rf : F32) && (gf >= bf : F32)
  +hr_raw = ((gf - bf) / d_safe : F32)
  +hr = f32_pick((gf < bf : F32), (hr_raw + 6.0 : F32), hr_raw)
  +hg = (((bf - rf) / d_safe) + 2.0 : F32)
  +hb = (((rf - gf) / d_safe) + 4.0 : F32)
  +h_norm = f32_pick(is_gray, 212.0, (f32_pick(r_max, hr, f32_pick(g_max, hg, hb)) * 60.0 : F32))
  Hsl{h_norm, s, l}

def rgb_to_hsl(rgb: T.Rgb) -> Hsl:
  T.Rgb{r, g, b} = rgb
  +rf = (U32.to_f32(r) / 255.0 : F32)
  +gf = (U32.to_f32(g) / 255.0 : F32)
  +bf = (U32.to_f32(b) / 255.0 : F32)
  +hi = F32.max(rf, F32.max(gf, bf))
  +lo = F32.min(rf, F32.min(gf, bf))
  rgb_to_hsl.go(rf, gf, bf, hi, lo)

# Helper sub-palettes computed in parallel branches!
type SurfaceRoles is Data:
  SurfaceRoles{s: U32, sc: U32, sch: U32, schh: U32, on_s: U32, on_sv: U32, out: U32, out_v: U32}

type AccentRoles is Data:
  AccentRoles{p: U32, on_p: U32, pc: U32, on_pc: U32, sec: U32, sc: U32, on_sc: U32, ter: U32, tc: U32, on_tc: U32}

def make_surfaces_light(+h: F32, +ns: F32) -> SurfaceRoles:
  SurfaceRoles{
    hsl_to_hex(h, (ns * 0.25 : F32), 0.985),
    hsl_to_hex(h, (ns * 0.35 : F32), 0.948),
    hsl_to_hex(h, (ns * 0.40 : F32), 0.918),
    hsl_to_hex(h, (ns * 0.45 : F32), 0.885),
    hsl_to_hex(h, (ns * 0.35 : F32), 0.115),
    hsl_to_hex(h, (ns * 0.28 : F32), 0.320),
    hsl_to_hex(h, (ns * 0.22 : F32), 0.500),
    hsl_to_hex(h, (ns * 0.25 : F32), 0.800)
  }

def make_surfaces_dark(+h: F32, +ns: F32, +pure_black: Bool) -> SurfaceRoles:
  +bg_l = f32_pick(pure_black, 0.0, 0.085)
  +bg_s = f32_pick(pure_black, 0.0, (ns * 0.35 : F32))
  SurfaceRoles{
    hsl_to_hex(h, bg_s, bg_l),
    hsl_to_hex(h, (ns * 0.38 : F32), 0.125),
    hsl_to_hex(h, (ns * 0.42 : F32), 0.165),
    hsl_to_hex(h, (ns * 0.45 : F32), 0.215),
    hsl_to_hex(h, (ns * 0.22 : F32), 0.925),
    hsl_to_hex(h, (ns * 0.25 : F32), 0.750),
    hsl_to_hex(h, (ns * 0.22 : F32), 0.550),
    hsl_to_hex(h, (ns * 0.28 : F32), 0.280)
  }

def make_surfaces(dark: Bool, pure_black: Bool, +h: F32, +ns: F32) -> SurfaceRoles:
  match dark:
    case False{}:
      make_surfaces_light(h, ns)
    case True{}:
      make_surfaces_dark(h, ns, pure_black)

def make_accents_light(+h: F32, +s: F32, +vibrant: Bool) -> AccentRoles:
  +ps = F32.clamp(f32_pick(vibrant, (s * 1.10 : F32), s), 0.42, 0.88)
  +ss = F32.clamp((ps * 0.48 : F32), 0.18, 0.44)
  +th = (h + 48.0 : F32)
  +ts = F32.clamp((ps * 0.72 : F32), 0.30, 0.72)
  # Warm amber/gold hues (25..72 deg) look richest when primary is deep rich tone
  +is_warm = (h >= 25.0 : F32) && (h <= 72.0 : F32)
  +p_l = f32_pick(is_warm, 0.32, 0.33)
  +pc_l = f32_pick(is_warm, 0.80, 0.84)
  +pc_s = f32_pick(vibrant, F32.clamp((ps * 1.05 : F32), 0.55, 0.94), F32.clamp((ps * 0.85 : F32), 0.45, 0.85))
  AccentRoles{
    hsl_to_hex(h, ps, p_l),
    16777215,
    hsl_to_hex(h, pc_s, pc_l),
    hsl_to_hex(h, ps, 0.13),
    hsl_to_hex((h + 12.0 : F32), ss, 0.38),
    hsl_to_hex((h + 12.0 : F32), F32.clamp((ss * 1.15 : F32), 0.24, 0.55), 0.88),
    hsl_to_hex((h + 12.0 : F32), ss, 0.16),
    hsl_to_hex(th, ts, 0.38),
    hsl_to_hex(th, F32.clamp((ts * 1.05 : F32), 0.38, 0.85), 0.86),
    hsl_to_hex(th, ts, 0.14)
  }

def make_accents_dark(+h: F32, +s: F32, +vibrant: Bool) -> AccentRoles:
  +ps = F32.clamp(f32_pick(vibrant, (s * 1.05 : F32), s), 0.45, 0.90)
  +ss = F32.clamp((ps * 0.48 : F32), 0.20, 0.45)
  +th = (h + 48.0 : F32)
  +ts = F32.clamp((ps * 0.72 : F32), 0.30, 0.72)
  AccentRoles{
    hsl_to_hex(h, F32.clamp((ps * 0.95 : F32), 0.48, 0.92), 0.76),
    hsl_to_hex(h, ps, 0.13),
    hsl_to_hex(h, F32.clamp((ps * 0.82 : F32), 0.36, 0.78), 0.26),
    hsl_to_hex(h, F32.clamp((ps * 0.90 : F32), 0.42, 0.88), 0.90),
    hsl_to_hex((h + 12.0 : F32), ss, 0.74),
    hsl_to_hex((h + 12.0 : F32), ss, 0.25),
    hsl_to_hex((h + 12.0 : F32), ss, 0.90),
    hsl_to_hex(th, ts, 0.76),
    hsl_to_hex(th, F32.clamp((ts * 0.80 : F32), 0.30, 0.68), 0.27),
    hsl_to_hex(th, ts, 0.90)
  }

def make_accents(dark: Bool, +h: F32, +s: F32, vibrant: Bool) -> AccentRoles:
  match dark:
    case False{}:
      make_accents_light(h, s, vibrant)
    case True{}:
      make_accents_dark(h, s, vibrant)

def pack_palette(surfs: SurfaceRoles, accs: AccentRoles) -> T.Palette:
  match surfs accs:
    case SurfaceRoles{s0, sc, sch, schh, on_s, on_sv, out, out_v} AccentRoles{p, on_p, pc, on_pc, sec, sec_c, on_sec_c, ter, ter_c, on_ter_c}:
      T.Palette{
        s0, sc, sch, schh, on_s, on_sv,
        p, on_p, pc, on_pc,
        sec, sec_c, on_sec_c,
        ter, ter_c, on_ter_c,
        out, out_v
      }

def derive_palette.hsl(hsl: Hsl, +dark: Bool, +pure_black: Bool, +vibrant: Bool) -> T.Palette:
  match hsl:
    case Hsl{+h, +s, _}:
      +ns = F32.clamp((s * 0.45 : F32), 0.10, 0.35)
      # Parallel fork: derive surface tonal roles and accent tonal roles simultaneously!
      surfs accs = make_surfaces(dark, pure_black, h, ns) make_accents(dark, h, s, vibrant)
      pack_palette(surfs, accs)

def derive_palette(seed: T.Rgb, +dark: Bool, +pure_black: Bool, +vibrant: Bool) -> T.Palette:
  derive_palette.hsl(rgb_to_hsl(seed), dark, pure_black, vibrant)

# Built-in Voice Theme Seed Colors (exact hex values from VoiceTheme.kt!)
# 0 = VoiceBlue (#003B7F), 1 = Lagoon (#00696E), 2 = Forest (#3B6D2A),
# 3 = Sunset (#C4501F), 4 = Berry (#A3305F), 5 = Lavender (#6B4EB8)
def scheme_seed(id: Nat) -> T.Rgb:
  match id:
    case 0n:
      T.Rgb{0, 59, 127}
    case 1n:
      T.Rgb{0, 105, 110}
    case 2n:
      T.Rgb{59, 109, 42}
    case 3n:
      T.Rgb{196, 80, 31}
    case 4n:
      T.Rgb{163, 48, 95}
    case 5n+_:
      T.Rgb{107, 78, 184}

# ============================================================================
# 4. Parallel Audio Energy & Silence Analysis (Trim Silence / Waveform)
# ============================================================================

def merge_energy(a: T.EnergyStats, b: T.EnergyStats) -> T.EnergyStats:
  T.EnergyStats{pa, sa, ca, ta} = a
  T.EnergyStats{pb, sb, cb, tb} = b
  T.EnergyStats{
    U32.max(pa, pb),
    (sa + sb : U32),
    (ca + cb : U32),
    (ta + tb : U32)
  }

def analyze_energy_tree_par(tree: T.EnergyTree) -> T.EnergyStats:
  match tree:
    case T.ELeaf{s}:
      T.EnergySample{+amp, +sil} = s
      T.EnergyStats{amp, amp, sil, 1}
    case T.ENode{l, r}:
      a b = analyze_energy_tree_par(l) analyze_energy_tree_par(r)
      merge_energy(a, b)

# ============================================================================
# 5. Parallel Library Statistics Aggregation
# ============================================================================

def merge_lib_stats(a: T.LibraryStats, b: T.LibraryStats) -> T.LibraryStats:
  T.LibraryStats{ta, pa, fa, da, la} = a
  T.LibraryStats{tb, pb, fb, db, lb} = b
  T.LibraryStats{
    Nat.add(ta, tb),
    Nat.add(pa, pb),
    Nat.add(fa, fb),
    Nat.add(da, db),
    Nat.add(la, lb)
  }

def summarize_library_par(tree: T.BookStatTree) -> T.LibraryStats:
  match tree:
    case T.SLeaf{leaf}:
      T.BookStatLeaf{dur, lis, inp, fin} = leaf
      T.LibraryStats{1n, inp, fin, dur, lis}
    case T.SNode{l, r}:
      a b = summarize_library_par(l) summarize_library_par(r)
      merge_lib_stats(a, b)

# ============================================================================
# 6. Parallel Divide-and-Conquer Merge Sort (Descending by Score)
# ============================================================================

def merge_sorted.go(fuel: Nat, xs: List<&2, T.SortEntry>, ys: List<&2, T.SortEntry>) -> List<&2, T.SortEntry>:
  match fuel:
    case 0n:
      List.append(&2, T.SortEntry, xs, ys)
    case 1n+fp:
      match xs ys:
        case Nil{} _:
          ys
        case Con{a, at} Nil{}:
          Con{a, at}
        case Con{T.SortEntry{+aid, +asc}, +at} Con{T.SortEntry{+bid, +bsc}, +bt}:
          +take_a = Nat.is_ge(asc, bsc)
          head = Bool.pick(T.SortEntry, take_a, T.SortEntry{aid, asc}, T.SortEntry{bid, bsc})
          nxs = Bool.pick(List<&2, T.SortEntry>, take_a, at, Con{T.SortEntry{aid, asc}, at})
          nys = Bool.pick(List<&2, T.SortEntry>, take_a, Con{T.SortEntry{bid, bsc}, bt}, bt)
          Con{head, merge_sorted.go(fp, nxs, nys)}

def merge_sorted(+xs: List<&2, T.SortEntry>, +ys: List<&2, T.SortEntry>) -> List<&2, T.SortEntry>:
  fuel = Nat.add(List.length(&2, T.SortEntry, xs), List.length(&2, T.SortEntry, ys))
  merge_sorted.go(fuel, xs, ys)

def par_sort_books(tree: T.SortTree) -> List<&2, T.SortEntry>:
  match tree:
    case T.TLeaf{e}:
      Con{e, Nil{}}
    case T.TNode{l, r}:
      a b = par_sort_books(l) par_sort_books(r)
      merge_sorted(a, b)

# ============================================================================
# 7. Parallel Aurora Star Field & Wavy Seekbar Geometry Generators
# ============================================================================

# Deterministic integer hash (splitmix-style) for reproducible twinkling stars
def hash_u32(+x: U32) -> U32:
  +h1 = (((x .^. (x >> 16n) : U32) * 73244475 : U32) : U32)
  +h2 = (((h1 .^. (h1 >> 16n) : U32) * 73244475 : U32) : U32)
  (h2 .^. (h2 >> 16n) : U32)

def make_star(+idx: U32) -> T.Star:
  +s1 = hash_u32(((idx * 73 + 42) : U32))
  +s2 = hash_u32(((idx * 137 + 101) : U32))
  +s3 = hash_u32(((idx * 251 + 7) : U32))
  +s4 = hash_u32(((idx * 389 + 19) : U32))
  +s5 = hash_u32(((idx * 509 + 61) : U32))
  +x_pm = (s1 % 1000 : U32)
  +y_pm = (s2 % 600 : U32)
  +size_x10 = (20 + (s3 % 40) : U32)
  +phase_pm = (s4 % 6283 : U32)
  +speed_pm = (1200 + (s5 % 2400) : U32)
  T.Star{x_pm, y_pm, size_x10, phase_pm, speed_pm}

# Generates 2^depth Aurora stars in parallel across balanced binary branches!
def gen_stars_par(+depth: Nat, +offset: U32) -> List<&2, T.Star>:
  match depth:
    case 0n:
      Con{make_star(offset), Nil{}}
    case 1n+p:
      +half = U32.shln(1, p)
      +roff = (offset + half : U32)
      a b = gen_stars_par(p, offset) gen_stars_par(p, roff)
      List.append(&2, T.Star, a, b)

# Generates 2^depth WavySeekBar polyline samples in parallel!
def make_wave_sample(+idx: U32, +total: U32, +phase_pm: U32, +amp_pm: U32,
  +wavelength_px: U32, +width_px: U32) -> T.WaveSample:
  +tot_safe = u32_pick((total > 1 : U32), (total - 1 : U32), 1)
  +t = (U32.to_f32(idx) / U32.to_f32(tot_safe) : F32)
  +x = (t * U32.to_f32(width_px) : F32)
  +wl = f32_pick((wavelength_px > 0 : U32), U32.to_f32(wavelength_px), 44.0)
  +phase = (U32.to_f32(phase_pm) / 1000.0 : F32)
  +amp = (U32.to_f32(amp_pm) / 1000.0 : F32)
  +angle = ((x / wl) * 6.2831853 + phase : F32)
  # Center y at 5000 (represents 0.0 offset, scaled x100)
  +y_off = (F32.sin(angle) * amp * 100.0 : F32)
  +y_val = F32.clamp((5000.0 + y_off : F32), 0.0, 10000.0)
  T.WaveSample{
    F32.to_u32(F32.round((x * 10.0 : F32))),
    F32.to_u32(F32.round(y_val))
  }

def gen_wave_par(+depth: Nat, +offset: U32, +total: U32, +phase_pm: U32,
  +amp_pm: U32, +wavelength_px: U32, +width_px: U32) -> List<&2, T.WaveSample>:
  match depth:
    case 0n:
      Con{make_wave_sample(offset, total, phase_pm, amp_pm, wavelength_px, width_px), Nil{}}
    case 1n+p:
      +half = U32.shln(1, p)
      +roff = (offset + half : U32)
      a b = gen_wave_par(p, offset, total, phase_pm, amp_pm, wavelength_px, width_px) gen_wave_par(p, roff, total, phase_pm, amp_pm, wavelength_px, width_px)
      List.append(&2, T.WaveSample, a, b)
