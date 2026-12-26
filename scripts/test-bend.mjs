import assert from "node:assert/strict";
import Bend from "../src/generated/voice-bend.mjs";

// 1. Playback clamping & state machine laws
assert.equal(Bend.clamp_pos(5000, 3000), 3000);
assert.equal(Bend.clamp_pos(1200, 3000), 1200);
assert.equal(Bend.clamp_in_span(1710106, 1706182), 1706181);
assert.equal(Bend.clamp_in_span(500000, 1706182), 500000);
assert.equal(Bend.clamp_in_span(100, 0), 0);
// Eragon regression: MP3 bitrate-estimated overshoot stays strictly inside chapter 17
const eragonSpan = {
  $: "Con",
  head: { $: "ChapterSpan", index: 17, start_ms: 15850899, duration_ms: 1706182 },
  tail: {
    $: "Con",
    head: { $: "ChapterSpan", index: 18, start_ms: 17557081, duration_ms: 811795 },
    tail: { $: "Nil" },
  },
};
const safeOvershootGlobal = 15850899 + Bend.clamp_in_span(1710106, 1706182);
assert.equal(Bend.chapter_at_pos(eragonSpan, safeOvershootGlobal).index, 17);
assert.equal(Bend.rewind(1000, 5000), 0);
assert.equal(Bend.rewind(5000, 0), 5000);
assert.equal(Bend.fast_forward(2800, 3000, 500), 3000);
assert.equal(Bend.auto_rewind(50000, 30, 20, 5000), 45000);
assert.equal(Bend.auto_rewind(50000, 10, 20, 5000), 50000);
assert.equal(Bend.clamp_speed(10), 50);
assert.equal(Bend.clamp_speed(500), 350);
assert.equal(Bend.clamp_skip_amount(1), 5);
assert.equal(Bend.clamp_skip_amount(999), 120);
assert.equal(Bend.clamp_gain_db(40), 18);
assert.equal(Bend.classify_category(0, 1000).$, "NotStarted");
assert.equal(Bend.classify_category(500, 1000).$, "Current");
assert.equal(Bend.classify_category(1000, 1000).$, "Finished");
assert.equal(Bend.progress_permille(500, 1000), 500);
assert.equal(Bend.progress_permille(999999, 1000), 1000);

// 2. Sleep timer & fade curve
assert.equal(Bend.sleep_fade_gain_permille(60000), 1000);
assert.equal(Bend.sleep_fade_gain_permille(15000), 500);
assert.equal(Bend.sleep_fade_gain_permille(0), 0);
assert.equal(Bend.sleep_tick_ms(100, 500), 0);
assert.equal(Bend.sleep_tick_state({ $: "SleepTimed", remaining_ms: 200 }, 500).$, "SleepOff");

// 3. Pin lifting (2-row collision-free)
const xs = {
  $: "Con",
  head: 100,
  tail: { $: "Con", head: 110, tail: { $: "Con", head: 200, tail: { $: "Nil" } } },
};
const lifts = Bend.pin_lifts(xs, 46);
assert.equal(lifts.head, 0);
assert.equal(lifts.tail.head, 1);
assert.equal(lifts.tail.tail.head, 0);

// 4. Parallel cover color extraction & Material 3 Expressive palette derivation
const colorTree = {
  $: "CNode",
  left: { $: "CLeaf", color: { $: "Rgb", r: 230, g: 168, b: 48 } },
  right: { $: "CLeaf", color: { $: "Rgb", r: 210, g: 145, b: 40 } },
};
const seed = Bend.par_extract_cover_seed(colorTree);
assert.ok(seed.r > 180 && seed.g > 120);
const coverPal = Bend.derive_cover_palette(seed, false, false);
assert.ok(typeof coverPal.primary === "number" && typeof coverPal.surface === "number");
const pureBlackPal = Bend.derive_scheme_palette(0, true, true);
assert.equal(pureBlackPal.surface, 0);

// 5. Parallel energy & silence analysis
const energyTree = {
  $: "ENode",
  left: { $: "ELeaf", sample: { $: "EnergySample", amp: 5, is_silent: 1 } },
  right: { $: "ELeaf", sample: { $: "EnergySample", amp: 400, is_silent: 0 } },
};
const eStats = Bend.par_analyze_energy(energyTree);
assert.equal(eStats.peak, 400);
assert.equal(eStats.silent_count, 1);
assert.equal(eStats.total_count, 2);

// 6. Parallel merge sort
const sortTree = {
  $: "TNode",
  left: { $: "TLeaf", entry: { $: "SortEntry", id: 1, score: 10 } },
  right: { $: "TLeaf", entry: { $: "SortEntry", id: 2, score: 99 } },
};
const sorted = Bend.par_sort_books(sortTree);
assert.equal(sorted.head.id, 2);
assert.equal(sorted.tail.head.id, 1);

// 7. Parallel Aurora stars & Wavy seekbar samples
const stars = Bend.par_gen_stars(6);
assert.equal(stars.$, "Con");
const wave = Bend.par_gen_wave(6, 500, 3000, 44, 300);
assert.equal(wave.$, "Con");

// 8. Parallel tree sum
const natTree = {
  $: "NNode",
  left: { $: "NLeaf", val: 42 },
  right: { $: "NLeaf", val: 58 },
};
assert.equal(Bend.par_tree_sum(natTree), 100);

// 9. Cross-device LWW sync merge & bookmark tombstone resolution
const pOld = { $: "SyncPlace", file_idx: 0, pos_ms: 12000, played_at: 1000 };
const pNew = { $: "SyncPlace", file_idx: 2, pos_ms: 45000, played_at: 2500 };
const mergedPlace = Bend.par_sync_merge_places({
  $: "PNode",
  left: { $: "PLeaf", place: pOld },
  right: { $: "PLeaf", place: pNew },
});
assert.equal(mergedPlace.file_idx, 2);
assert.equal(mergedPlace.pos_ms, 45000);
assert.equal(mergedPlace.played_at, 2500);
assert.equal(Bend.sync_clamp_place(pNew, 30000).pos_ms, 30000);
assert.equal(Bend.sync_resolve_bookmark(100, 200, 0).$, "TakeRemote");
assert.equal(Bend.sync_resolve_bookmark(300, 200, 0).$, "KeepLocal");
assert.equal(Bend.sync_resolve_bookmark(300, 200, 350).$, "Tombstoned");

console.log(
  "ALL BEND 2 RUNTIME TESTS PASSED!",
  JSON.stringify({
    extractedSeed: seed,
    goldenPrimary: "#" + coverPal.primary.toString(16).padStart(6, "0"),
    pureBlackSurface: "#" + pureBlackPal.surface.toString(16).padStart(6, "0"),
  }),
);
