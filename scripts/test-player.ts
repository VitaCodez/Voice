import assert from "node:assert/strict";
import type { Book } from "../src/types";

// Minimal browser Audio + rAF test harness
class FakeAudio {
  src = "";
  currentTime = 0;
  duration = Number.NaN;
  playbackRate = 1;
  volume = 1;
  crossOrigin = "";
  preload = "";
  preservesPitch = true;
  listeners = new Map<string, Set<() => void>>();
  playCount = 0;
  pauseCount = 0;
  loadCount = 0;

  addEventListener(ev: string, fn: () => void) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev)!.add(fn);
  }
  removeEventListener(ev: string, fn: () => void) {
    this.listeners.get(ev)?.delete(fn);
  }
  emit(ev: string) {
    for (const fn of [...(this.listeners.get(ev) ?? [])]) fn();
  }
  load() {
    this.loadCount++;
  }
  async play() {
    this.playCount++;
    this.emit("play");
  }
  pause() {
    this.pauseCount++;
    this.emit("pause");
  }
}

const fakeAudio = new FakeAudio();
(globalThis as unknown as Record<string, unknown>).Audio = function FakeAudioCtor() {
  return fakeAudio;
};
(globalThis as unknown as Record<string, unknown>).window = {};

let rafCb: ((now: number) => void) | null = null;
(globalThis as unknown as Record<string, unknown>).requestAnimationFrame = (
  cb: (now: number) => void,
) => {
  rafCb = cb;
  return 1;
};
(globalThis as unknown as Record<string, unknown>).cancelAnimationFrame = () => {
  rafCb = null;
};

const { VoiceAudioEngine } = await import("../src/audio/player");

const eragon: Book = {
  id: "eragon",
  title: "Eragon",
  author: "Christopher Paolini",
  series: null,
  coverUrl: null,
  durationMs: 20336647,
  positionMs: 15850899,
  playbackSpeed: 1,
  skipSilence: false,
  gainDb: 0,
  source: "local",
  addedAt: 0,
  lastPlayedAt: 0,
  hidden: false,
  chapters: [
    {
      id: "c17",
      name: "Therinsford",
      startMs: 15850899,
      durationMs: 1706182,
      fileUrl: "http://voice-media.localhost/18Therinsford.mp3",
      fileOffsetMs: 0,
      fileIndex: 0,
    },
    {
      id: "c18",
      name: "Hromy a blesky",
      startMs: 17557081,
      durationMs: 811795,
      fileUrl: "http://voice-media.localhost/19Hromy.mp3",
      fileOffsetMs: 0,
      fileIndex: 1,
    },
    {
      id: "c19",
      name: "Objev v Yazuaku",
      startMs: 18368876,
      durationMs: 838300,
      fileUrl: "http://voice-media.localhost/20Objev.mp3",
      fileOffsetMs: 0,
      fileIndex: 2,
    },
    {
      id: "c20",
      name: "Pokarani",
      startMs: 19207176,
      durationMs: 1129471,
      fileUrl: "http://voice-media.localhost/21Pokarani.mp3",
      fileOffsetMs: 0,
      fileIndex: 3,
    },
  ],
};

let lastPos = 0;
let chapterEndedEvents: number[] = [];
let bookEnded = false;
let sleepAtEoc = false;

const engine = new VoiceAudioEngine({
  onPositionUpdate: (_id, pos) => {
    lastPos = pos;
  },
  onChapterEnded: (_id, idx) => {
    chapterEndedEvents.push(idx);
    if (sleepAtEoc) engine.pause();
  },
  onBookEnded: () => {
    bookEnded = true;
  },
  onAudioLevel: () => {},
  onPlayingChange: () => {},
});

// 1. Eragon Ch 17 (Therinsford): MP3 actual duration (1710.106s) > bitrate-estimated (1706.182s)
engine.loadBook(eragon, true);
assert.equal(fakeAudio.src, "http://voice-media.localhost/18Therinsford.mp3");
fakeAudio.duration = 1710.106;
fakeAudio.emit("loadedmetadata");
assert.equal(engine.getPlaying(), true);

let now = 1000;
for (let s = 1706.2; s <= 1710.1; s += 0.13) {
  fakeAudio.currentTime = s;
  now += 130;
  rafCb?.(now);
  assert.ok(
    lastPos < 17557081,
    `Position ${lastPos} must stay strictly inside Therinsford (< 17557081)`,
  );
}
assert.deepEqual(chapterEndedEvents, [], "No premature chapter-ended events during MP3 overshoot");

fakeAudio.emit("pause");
fakeAudio.emit("ended");
assert.deepEqual(chapterEndedEvents, [0]);
assert.equal(
  fakeAudio.src,
  "http://voice-media.localhost/19Hromy.mp3",
  "Must advance to EXACT next chapter 19Hromy!",
);
assert.equal(lastPos, 17557081);

// Metadata arrives for 19Hromy -> auto-plays cleanly at 0s
fakeAudio.duration = 813.669;
fakeAudio.emit("loadedmetadata");
assert.equal(fakeAudio.currentTime, 0);
assert.equal(engine.getPlaying(), true);

// Overshoot 19Hromy from 811.8s to 813.6s -> must advance to 20Objev (NEVER 21Pokarani!)
for (let s = 811.8; s <= 813.6; s += 0.15) {
  fakeAudio.currentTime = s;
  now += 150;
  rafCb?.(now);
  assert.ok(lastPos < 18368876, `Position ${lastPos} must stay inside Hromy (< 18368876)`);
}
fakeAudio.emit("pause");
fakeAudio.emit("ended");
assert.equal(
  fakeAudio.src,
  "http://voice-media.localhost/20Objev.mp3",
  "Must advance to 20Objev, NEVER skip to 21Pokarani!",
);

// 2. End-of-Chapter Sleep Timer: pause when 20Objev finishes without auto-playing 21Pokarani
fakeAudio.duration = 838.3;
fakeAudio.emit("loadedmetadata");
assert.equal(engine.getPlaying(), true);
const playsBefore = fakeAudio.playCount;
sleepAtEoc = true;
fakeAudio.emit("pause");
fakeAudio.emit("ended");
assert.equal(fakeAudio.src, "http://voice-media.localhost/21Pokarani.mp3");
fakeAudio.duration = 1129.4;
fakeAudio.emit("loadedmetadata");
assert.equal(fakeAudio.playCount, playsBefore, "Sleep timer EoC must NOT auto-play next chapter!");
assert.equal(engine.getPlaying(), false);

// 3. Single-file chaptered M4B: crosses chapters inside same file & ends cleanly without looping
sleepAtEoc = false;
chapterEndedEvents = [];
const m4b: Book = {
  ...eragon,
  id: "m4b-book",
  durationMs: 30000,
  positionMs: 0,
  chapters: [
    {
      id: "m0",
      name: "Ch 1",
      startMs: 0,
      durationMs: 10000,
      fileUrl: "http://voice-media.localhost/book.m4b",
      fileOffsetMs: 0,
      fileIndex: 0,
    },
    {
      id: "m1",
      name: "Ch 2",
      startMs: 10000,
      durationMs: 10000,
      fileUrl: "http://voice-media.localhost/book.m4b",
      fileOffsetMs: 10000,
      fileIndex: 0,
    },
    {
      id: "m2",
      name: "Ch 3",
      startMs: 20000,
      durationMs: 10000,
      fileUrl: "http://voice-media.localhost/book.m4b",
      fileOffsetMs: 20000,
      fileIndex: 0,
    },
  ],
};
engine.loadBook(m4b, true);
fakeAudio.duration = 30;
fakeAudio.emit("loadedmetadata");
fakeAudio.currentTime = 12;
now += 200;
rafCb?.(now);
assert.deepEqual(chapterEndedEvents, [0], "Single-file M4B must advance from Ch 1 to Ch 2");
fakeAudio.emit("pause");
fakeAudio.emit("ended");
assert.equal(bookEnded, true, "Single-file M4B ending must finish book without looping");

console.log("ALL VOICE AUDIO ENGINE REGRESSION TESTS PASSED!");
