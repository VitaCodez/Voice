import { VoiceEngine } from "../bend/engine";
import type { Book, Chapter } from "../types";

export interface PlaybackCallbacks {
  onPositionUpdate: (bookId: string, positionMs: number) => void;
  onChapterEnded: (bookId: string, chapterIndex: number) => void;
  onBookEnded: (bookId: string) => void;
  onAudioLevel: (level: number, skippingSilence: boolean) => void;
  onPlayingChange: (playing: boolean) => void;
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
      this.isPlaying = false;
      this.skippingNow = false;
      this.callbacks.onPlayingChange(false);
      this.callbacks.onAudioLevel(0, false);
      this.stopLoop();
    });
  }

  private ensureAudioGraph() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
    this.currentChapterIdx = chInfo.index;
    const ch = book.chapters[chInfo.index];

    if (ch) {
      const targetUrl = ch.fileUrl;
      const targetFileSec = Math.max(0, (ch.fileOffsetMs + chInfo.localMs) / 1000);
      const needsReload = prevBookId !== book.id || this.currentFileUrl !== targetUrl;

      if (needsReload) {
        this.currentFileUrl = targetUrl;
        this.audio.src = targetUrl;
        this.audio.playbackRate = this.baseSpeed;
        const seekOnceReady = () => {
          this.audio.removeEventListener("loadedmetadata", seekOnceReady);
          const maxSec = Number.isFinite(this.audio.duration) ? Math.max(0, this.audio.duration - 0.1) : targetFileSec;
          this.audio.currentTime = Math.min(targetFileSec, maxSec);
          if (autoPlay) {
            this.play();
          }
        };
        this.audio.addEventListener("loadedmetadata", seekOnceReady);
        this.audio.load();
      } else if (autoPlay) {
        this.play();
      }
    }
  }

  public seekBookPosition(book: Book, targetPosMs: number) {
    this.currentBook = book;
    const clamped = VoiceEngine.clampPos(targetPosMs, book.durationMs);
    const chInfo = VoiceEngine.chapterAtPos(book.chapters, clamped);
    const ch = book.chapters[chInfo.index];
    if (!ch) return;

    const wasPlaying = this.isPlaying;
    this.currentChapterIdx = chInfo.index;
    const fileSec = Math.max(0, (ch.fileOffsetMs + chInfo.localMs) / 1000);

    if (this.currentFileUrl !== ch.fileUrl) {
      this.currentFileUrl = ch.fileUrl;
      this.audio.src = ch.fileUrl;
      const onReady = () => {
        this.audio.removeEventListener("loadedmetadata", onReady);
        const maxSec = Number.isFinite(this.audio.duration) ? Math.max(0, this.audio.duration - 0.05) : fileSec;
        this.audio.currentTime = Math.min(fileSec, maxSec);
        this.audio.playbackRate = this.baseSpeed;
        if (wasPlaying) this.play();
      };
      this.audio.addEventListener("loadedmetadata", onReady);
      this.audio.load();
    } else if (Number.isFinite(this.audio.duration)) {
      this.audio.currentTime = Math.min(fileSec, Math.max(0, this.audio.duration - 0.05));
    }
    this.lastAudioPos = clamped;
    this.callbacks.onPositionUpdate(book.id, clamped);
  }

  public async play() {
    this.ensureAudioGraph();
    this.audio.playbackRate = this.baseSpeed;
    try {
      await this.audio.play();
    } catch {
      // Autoplay or missing audio source fallback
    }
  }

  public pause() {
    this.audio.pause();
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
    const book = this.currentBook;
    if (!book) return;
    const nextIdx = this.currentChapterIdx + 1;
    this.callbacks.onChapterEnded(book.id, this.currentChapterIdx);
    if (nextIdx < book.chapters.length) {
      const nextCh = book.chapters[nextIdx];
      this.seekBookPosition(book, nextCh.startMs);
      this.play();
    } else {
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
      if (this.analyser) {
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

      // Map current HTMLAudioElement time back into global book position
      const book = this.currentBook;
      if (book && now - this.lastUiEmit >= 120) {
        this.lastUiEmit = now;
        const ch: Chapter | undefined = book.chapters[this.currentChapterIdx];
        if (ch && Number.isFinite(this.audio.currentTime)) {
          const audioMs = Math.round(this.audio.currentTime * 1000);
          // For single-file chaptered audiobooks, check if playback crossed into next chapter
          const localInCh = Math.max(0, audioMs - ch.fileOffsetMs);
          const globalPos = VoiceEngine.clampPos(ch.startMs + localInCh, book.durationMs);
          const resolved = VoiceEngine.chapterAtPos(book.chapters, globalPos);
          if (resolved.index !== this.currentChapterIdx) {
            const oldIdx = this.currentChapterIdx;
            this.currentChapterIdx = resolved.index;
            this.callbacks.onChapterEnded(book.id, oldIdx);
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
    this.stopLoop();
    this.audio.pause();
    this.audio.src = "";
    this.ctx?.close().catch(() => {});
  }
}
