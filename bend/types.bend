import Base

# Voice Desktop — Core Domain Types
# All domain structures are Data-kinded so they can be shared, proven in
# LAWS.bend / PROOF.bend, and processed in parallel fork-join trees.

type BookCategory is Data:
  NotStarted{}
  Current{}
  Finished{}

type BookmarkKind is Data:
  Note{}
  Favorite{}
  Quote{}
  Revisit{}

type BookmarkFilter is Data:
  FilterAll{}
  FilterKind{kind: BookmarkKind}

type SleepTimerState is Data:
  SleepOff{}
  SleepTimed{remaining_ms: Nat}
  SleepEndOfChapter{}

type ChapterSpan is Data:
  ChapterSpan{index: Nat, start_ms: Nat, duration_ms: Nat}

type ChapterPos is Data:
  ChapterPos{index: Nat, local_ms: Nat, duration_ms: Nat}

type BookmarkRec is Data:
  BookmarkRec{id: Nat, pos_ms: Nat, kind: BookmarkKind}

type DayBucket is Data:
  DayToday{}
  DayYesterday{}
  DayEarlier{}

# Balanced binary tree of Nats for parallel divide-and-conquer reductions.
type NatTree is Data:
  NLeaf{val: Nat}
  NNode{left: NatTree, right: NatTree}

# RGB pixel (each channel 0..255 stored in U32)
type Rgb is Data:
  Rgb{r: U32, g: U32, b: U32}

# Balanced binary tree of cover pixels for parallel dominant-color extraction.
type ColorTree is Data:
  CLeaf{color: Rgb}
  CNode{left: ColorTree, right: ColorTree}

# Accumulator for parallel cover color scoring (sum of weighted RGB + weight + best vibrant pixel).
type ColorAccum is Data:
  ColorAccum{
    sum_r: U32,
    sum_g: U32,
    sum_b: U32,
    total_w: U32,
    best_score: U32,
    best_r: U32,
    best_g: U32,
    best_b: U32
  }

# Material 3 Expressive Color Palette (packed 0xRRGGBB U32s)
type Palette is Data:
  Palette{
    surface: U32,
    surface_container: U32,
    surface_container_high: U32,
    surface_container_highest: U32,
    on_surface: U32,
    on_surface_variant: U32,
    primary: U32,
    on_primary: U32,
    primary_container: U32,
    on_primary_container: U32,
    secondary: U32,
    secondary_container: U32,
    on_secondary_container: U32,
    tertiary: U32,
    tertiary_container: U32,
    on_tertiary_container: U32,
    outline: U32,
    outline_variant: U32
  }

# Audio frame energy sample (amplitude 0..1000, silent flag)
type EnergySample is Data:
  EnergySample{amp: U32, is_silent: U32}

type EnergyTree is Data:
  ELeaf{sample: EnergySample}
  ENode{left: EnergyTree, right: EnergyTree}

type EnergyStats is Data:
  EnergyStats{peak: U32, sum_amp: U32, silent_count: U32, total_count: U32}

# Parallel library statistics summary
type BookStatLeaf is Data:
  BookStatLeaf{duration_ms: Nat, listened_ms: Nat, in_progress: Nat, finished: Nat}

type BookStatTree is Data:
  SLeaf{stat: BookStatLeaf}
  SNode{left: BookStatTree, right: BookStatTree}

type LibraryStats is Data:
  LibraryStats{
    total_books: Nat,
    in_progress: Nat,
    finished: Nat,
    total_duration_ms: Nat,
    total_listened_ms: Nat
  }

# Sortable book entry for parallel divide-and-conquer merge sort
type SortEntry is Data:
  SortEntry{id: Nat, score: Nat}

type SortTree is Data:
  TLeaf{entry: SortEntry}
  TNode{left: SortTree, right: SortTree}

# Aurora sparkle star parameters (scaled U32: x/y in 0..1000, size in 20..60, phase/speed scaled 1000)
type Star is Data:
  Star{x_pm: U32, y_pm: U32, size_x10: U32, phase_pm: U32, speed_pm: U32}

# Wavy seekbar sample point (x and y in 0..10000 scaled coordinates)
type WaveSample is Data:
  WaveSample{x_scaled: U32, y_scaled: U32}
