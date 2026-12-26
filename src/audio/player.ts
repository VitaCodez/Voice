import { VoiceEngine } from "../bend/engine";
import type { Book, Chapter } from "../types";

export interface PlaybackCallbacks {
  onPositionUpdate: (bookId: string, positionMs: number) => void;
  onChapterEnded: (bookId: string, chapterIndex: number) => void;
  onBookEnded: (bookId: string) => void;
  onAudioLevel: (level: number, skippingSilence: boolean) => void;
  onPlayingChange: (playing: boolean) => void;
}

interface FileChapterSpan {
  firstIdx: number;
  lastIdx: number;
  fileBaseOffsetMs: number;
  spanStartMs: number;
  spanDurationMs: number;
}

export class VoiceAudioEngine {
  private audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));

  private currentBook: Book | null = null;
  private currentChapterIdx = 0;
  private currentFileUrl = "";
  private isPlaying = false;
  private isLoadingSource = false;
  private pendingAutoPlay = false;
  private pendingTargetSec = 0;
  private pendingMetadataHandler: (() => void) | null = null;
  private pendingErrorHandler: (() => void) | null = null;
  private pausedByCallback = false;

  private masterVolume = 1.0;
  private gainDb = 0;
  private sleepFade = 1.0;
  private baseSpeed = 1.0;
  private skipSilence = false;
  private skippingNow = false;
  private callbacks: PlaybackCallbacks;
  private rafId: number | null = null;
  private lastUiEmit = 0;
  private lastAudioPos = 0;

  constructor(callbacks: PlaybackCallbacks) {
    this.callbacks = callbacks;
    this.audio = new Audio();
    this.audio.crossOrigin = "anonymous";
    this.audio.preload = "auto";
    this.audio.preservesPitch = true;

    this.audio.addEventListener("ended", () => this.handleTrackEnded());
    this.audio.addEventListener("play", () => {
      this.isPlaying = true;
      this.callbacks.onPlayingChange(true);
      this.startLoop();
    });
    this.audio.addEventListener("pause", () => {
      // Ignore transient pause events emitted while swapping audio.src across chapters
      if (this.isLoadingSource && this.pendingAutoPlay) {
        return;
      }
      this.isPlaying = false;
      this.skippingNow = false;
      this.callbacks.onPlayingChange(false);
      this.callbacks.onAudioLevel(0, false);
      this.stopLoop();
    });
  }

  private getFileSpan(book: Book, chapterIdx: number): FileChapterSpan | null {
    if (book.chapters.length === 0) return null;
    const idx = Math.max(0, Math.min(chapterIdx, book.chapters.length - 1));
    const targetUrl = book.chapters[idx].fileUrl;

    let firstIdx = idx;
    while (firstIdx > 0 && book.chapters[firstIdx - 1].fileUrl === targetUrl) {
      firstIdx--;
    }
    let lastIdx = idx;
    while (
      lastIdx + 1 < book.chapters.length &&
      book.chapters[lastIdx + 1].fileUrl === targetUrl
    ) {
      lastIdx++;
    }

    const first = book.chapters[firstIdx];
    const last = book.chapters[lastIdx];
    const spanStartMs = first.startMs;
    const spanEndMs = Math.max(spanStartMs, last.startMs + last.durationMs);
    return {
      firstIdx,
      lastIdx,
      fileBaseOffsetMs: first.fileOffsetMs,
      spanStartMs,
      spanDurationMs: spanEndMs - spanStartMs,
    };
  }

  private clearPendingLoad() {
    if (this.pendingMetadataHandler) {
      this.audio.removeEventListener("loadedmetadata", this.pendingMetadataHandler);
      this.pendingMetadataHandler = null;
    }
    if (this.pendingErrorHandler) {
      this.audio.removeEventListener("error", this.pendingErrorHandler);
      this.pendingErrorHandler = null;
    }
  }

  private loadSourceAndSeek(targetUrl: string, targetFileSec: number, autoPlay: boolean) {
    const safeTargetSec = Math.max(0, targetFileSec);
    this.pendingAutoPlay = autoPlay;
    this.pendingTargetSec = safeTargetSec;

    if (this.currentFileUrl !== targetUrl) {
      this.clearPendingLoad();
      this.isLoadingSource = true;
      this.stopLoop();
      this.currentFileUrl = targetUrl;
      this.audio.src = targetUrl;
      this.audio.playbackRate = this.baseSpeed;

      this.pendingMetadataHandler = () => {
        this.clearPendingLoad();
        const maxSec = Number.isFinite(this.audio.duration)
          ? Math.max(0, this.audio.duration - 0.05)
          : this.pendingTargetSec;
        this.audio.currentTime = Math.min(this.pendingTargetSec, maxSec);
        this.audio.playbackRate = this.baseSpeed;
        this.isLoadingSource = false;
        if (this.pendingAutoPlay) {
          this.play();
        } else {
          this.isPlaying = false;
          this.callbacks.onPlayingChange(false);
        }
      };

      this.pendingErrorHandler = () => {
        this.clearPendingLoad();
        this.isLoadingSource = false;
        this.pendingAutoPlay = false;
        this.isPlaying = false;
        this.callbacks.onPlayingChange(false);
      };

      this.audio.addEventListener("loadedmetadata", this.pendingMetadataHandler);
      this.audio.addEventListener("error", this.pendingErrorHandler);
      this.audio.load();
      return;
    }

    if (this.isLoadingSource) {
      // Metadata listener is already attached and will pick up the updated pendingTargetSec / pendingAutoPlay
      return;
    }

    if (Number.isFinite(this.audio.duration)) {
      const maxSec = Math.max(0, this.audio.duration - 0.05);
      const clampedSec = Math.min(safeTargetSec, maxSec);
      if (Math.abs(this.audio.currentTime - clampedSec) > 0.25) {
        this.audio.currentTime = clampedSec;
      }
    }
    this.audio.playbackRate = this.baseSpeed;
    if (autoPlay && !this.isPlaying) {
      this.play();
    }
  }

  private ensureAudioGraph() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.sourceNode = this.ctx.createMediaElementSource(this.audio);
      this.gainNode = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.sampleBuf = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.sourceNode.connect(this.gainNode);
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.applyGain();
    } catch {
      // Fallback gracefully to direct HTMLAudioElement volume if AudioContext is unavailable
    }
  }

  private applyGain() {
    const boostLinear = Math.pow(10, VoiceEngine.clampGainDb(this.gainDb) / 20);
    const total = Math.max(0, this.masterVolume * boostLinear * this.sleepFade);
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(total, this.ctx.currentTime, 0.04);
      this.audio.volume = 1.0;
    } else {
      this.audio.volume = Math.min(1, total);
    }
  }

  public setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    this.applyGain();
  }

  public setGainDb(db: number) {
    this.gainDb = VoiceEngine.clampGainDb(db);
    this.applyGain();
  }

  public setSleepFade(fadeMultiplier: number) {
    this.sleepFade = Math.max(0, Math.min(1, fadeMultiplier));
    this.applyGain();
  }

  public setSpeed(speed: number) {
    this.baseSpeed = VoiceEngine.clampSpeed(speed);
    if (!this.skippingNow) {
      this.audio.playbackRate = this.baseSpeed;
    }
  }

  public setSkipSilence(enabled: boolean) {
    this.skipSilence = enabled;
    if (!enabled) {
      this.skippingNow = false;
      this.audio.playbackRate = this.baseSpeed;
    }
  }

  public loadBook(book: Book, autoPlay = false) {
    const prevBookId = this.currentBook?.id;
    this.currentBook = book;
    this.baseSpeed = VoiceEngine.clampSpeed(book.playbackSpeed);
    this.skipSilence = book.skipSilence;
    this.gainDb = VoiceEngine.clampGainDb(book.gainDb);
    this.applyGain();
    this.updateMediaSession(book);

    const pos = VoiceEngine.clampPos(book.positionMs, book.durationMs);
    const chInfo = VoiceEngine.chapterAtPos(book.chapters, pos);
    const ch = book.chapters[chInfo.index];
    if (!ch) return;

    // Don't interrupt active playback if caller simply re-selected the same playing book
    if (prevBookId === book.id && this.currentFileUrl === ch.fileUrl && !autoPlay && this.isPlaying) {
      return;
    }

    this.currentChapterIdx = chInfo.index;
    this.lastAudioPos = pos;
    const targetFileSec = Math.max(0, (ch.fileOffsetMs + chInfo.localMs) / 1000);
    this.loadSourceAndSeek(ch.fileUrl, targetFileSec, autoPlay);
  }

  public seekBookPosition(book: Book, targetPosMs: number) {
    this.currentBook = book;
    const clamped = VoiceEngine.clampPos(targetPosMs, book.durationMs);
    const chInfo = VoiceEngine.chapterAtPos(book.chapters, clamped);
    const ch = book.chapters[chInfo.index];
    if (!ch) return;

    const shouldStayPlaying = this.isPlaying || (this.isLoadingSource && this.pendingAutoPlay);
    this.currentChapterIdx = chInfo.index;
    this.lastAudioPos = clamped;
    this.callbacks.onPositionUpdate(book.id, clamped);

    const fileSec = Math.max(0, (ch.fileOffsetMs + chInfo.localMs) / 1000);
    this.loadSourceAndSeek(ch.fileUrl, fileSec, shouldStayPlaying);
  }

  public async play() {
    this.ensureAudioGraph();
    this.audio.playbackRate = this.baseSpeed;
    if (this.isLoadingSource) {
      this.pendingAutoPlay = true;
      return;
    }
    try {
      await this.audio.play();
    } catch {
      // Autoplay or missing audio source fallback
    }
  }

  public pause() {
    this.pendingAutoPlay = false;
    this.pausedByCallback = true;
    this.audio.pause();
    if (this.isLoadingSource) {
      this.isPlaying = false;
      this.skippingNow = false;
      this.callbacks.onPlayingChange(false);
      this.callbacks.onAudioLevel(0, false);
      this.stopLoop();
    }
  }

  public togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  public getPlaying(): boolean {
    return this.isPlaying;
  }

  private handleTrackEnded() {
    if (this.isLoadingSource) return;
    const book = this.currentBook;
    if (!book || book.chapters.length === 0) return;

    const span = this.getFileSpan(book, this.currentChapterIdx);
    const finishedIdx = span ? span.lastIdx : this.currentChapterIdx;

    this.pausedByCallback = false;
    this.callbacks.onChapterEnded(book.id, finishedIdx);

    const nextIdx = finishedIdx + 1;
    if (nextIdx < book.chapters.length) {
      const nextCh = book.chapters[nextIdx];
      this.currentChapterIdx = nextIdx;
      this.lastAudioPos = nextCh.startMs;
      this.callbacks.onPositionUpdate(book.id, nextCh.startMs);

      const shouldContinue = !this.pausedByCallback;
      this.loadSourceAndSeek(nextCh.fileUrl, nextCh.fileOffsetMs / 1000, shouldContinue);
    } else {
      this.pendingAutoPlay = false;
      this.isPlaying = false;
      this.stopLoop();
      this.lastAudioPos = book.durationMs;
      this.callbacks.onPositionUpdate(book.id, book.durationMs);
      this.callbacks.onBookEnded(book.id);
    }
  }

  private startLoop() {
    if (this.rafId !== null) return;
    const tick = (now: number) => {
      if (!this.isPlaying) {
        this.rafId = null;
        return;
      }

      // Real-time parallel Bend audio energy & Trim Silence analysis
      if (this.analyser && !this.isLoadingSource) {
        this.analyser.getByteTimeDomainData(this.sampleBuf);
        const analysis = VoiceEngine.analyzeAudioEnergyParallel(this.sampleBuf, 14);
        const normLevel = Math.min(1, analysis.peak / 420);
        if (this.skipSilence) {
          if (analysis.isSilent && !this.skippingNow) {
            this.skippingNow = true;
            this.audio.playbackRate = Math.min(3.5, this.baseSpeed * 2.35);
          } else if (!analysis.isSilent && this.skippingNow) {
            this.skippingNow = false;
            this.audio.playbackRate = this.baseSpeed;
          }
        } else if (this.skippingNow) {
          this.skippingNow = false;
          this.audio.playbackRate = this.baseSpeed;
        }
        this.callbacks.onAudioLevel(normLevel, this.skippingNow);
      }

      // Map current HTMLAudioElement time back into global book position,
      // strictly bounded inside the currently loaded audio file's chapter span.
      const book = this.currentBook;
      if (book && !this.isLoadingSource && now - this.lastUiEmit >= 120) {
        this.lastUiEmit = now;
        const ch: Chapter | undefined = book.chapters[this.currentChapterIdx];
        const span = this.getFileSpan(book, this.currentChapterIdx);
        if (
          ch &&
          span &&
          ch.fileUrl === this.currentFileUrl &&
          Number.isFinite(this.audio.currentTime)
        ) {
          const audioMs = Math.round(this.audio.currentTime * 1000);
          const rawSpanMs = Math.max(0, audioMs - span.fileBaseOffsetMs);
          // Proven strict clamp: never allows bitrate-estimated MP3 overshoot to spill into another file's chapters
          const clampedSpanMs = VoiceEngine.clampInSpan(rawSpanMs, span.spanDurationMs);
          const globalPos = VoiceEngine.clampPos(span.spanStartMs + clampedSpanMs, book.durationMs);

          // Only advance currentChapterIdx during playback when multiple chapters live inside the SAME loaded file (e.g. M4B)
          if (span.firstIdx < span.lastIdx) {
            const resolved = VoiceEngine.chapterAtPos(book.chapters, globalPos);
            if (
              resolved.index >= span.firstIdx &&
              resolved.index <= span.lastIdx &&
              resolved.index !== this.currentChapterIdx
            ) {
              const oldIdx = this.currentChapterIdx;
              this.currentChapterIdx = resolved.index;
              this.callbacks.onChapterEnded(book.id, oldIdx);
            }
          }

          if (Math.abs(globalPos - this.lastAudioPos) >= 100) {
            this.lastAudioPos = globalPos;
            this.callbacks.onPositionUpdate(book.id, globalPos);
          }
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateMediaSession(book: Book) {
    if (!("mediaSession" in navigator)) return;
    try {
      const validArtwork =
        book.coverUrl && /^(https?:|data:|blob:)/i.test(book.coverUrl)
          ? [{ src: book.coverUrl, sizes: "512x512", type: "image/webp" }]
          : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: book.title,
        artist: book.author || "Voice",
        album: book.series || book.title,
        artwork: validArtwork,
      });
    } catch {}
  }

  public dispose() {
    this.clearPendingLoad();
    this.stopLoop();
    this.audio.pause();
    this.audio.src = "";
    this.ctx?.close().catch(() => {});
  }
}
