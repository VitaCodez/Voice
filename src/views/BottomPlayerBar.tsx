import React from "react";
import {
  BookmarkPlus,
  BookOpen,
  Gauge,
  Maximize2,
  Moon,
  MoonStar,
  PanelRight,
  RotateCcw,
  RotateCw,
  Scissors,
  Volume2,
  VolumeX,
} from "lucide-react";
import { VoiceEngine, formatTime } from "../core/engine";
import { PlayButton } from "../components/ExpressiveShapes";
import { WavySeekBar } from "../components/WavySeekBar";
import type { Book, M3Palette, SleepTimerMode } from "../types";

interface BottomPlayerBarProps {
  book: Book;
  playing: boolean;
  skipAmountSec: number;
  sleepTimer: SleepTimerMode;
  masterVolume: number;
  rightPanelOpen: boolean;
  palette: M3Palette;
  onExpandPlayer: () => void;
  onTogglePlay: () => void;
  onRewind: () => void;
  onFastForward: () => void;
  onSeekChapterLocal: (localMs: number) => void;
  onOpenSleepTimer: () => void;
  onOpenSpeed: () => void;
  onQuickSaveBookmark: () => void;
  onToggleSkipSilence: () => void;
  onVolumeChange: (v: number) => void;
  onOpenAudioOptions: () => void;
  onToggleRightPanel: () => void;
}

/**
 * Spotify-Desktop-inspired persistent bottom Now-Playing bar, styled with Voice's
 * Material 3 Expressive aesthetic (Cookie↔Squircle PlayButton, live WavySeekBar,
 * Literata serif title, and quick access to Sleep Timer, Speed, Skip Silence & Volume).
 */
export const BottomPlayerBar: React.FC<BottomPlayerBarProps> = ({
  book,
  playing,
  skipAmountSec,
  sleepTimer,
  masterVolume,
  rightPanelOpen,
  palette,
  onExpandPlayer,
  onTogglePlay,
  onRewind,
  onFastForward,
  onSeekChapterLocal,
  onOpenSleepTimer,
  onOpenSpeed,
  onQuickSaveBookmark,
  onToggleSkipSilence,
  onVolumeChange,
  onOpenAudioOptions,
  onToggleRightPanel,
}) => {
  const chPos = VoiceEngine.chapterAtPos(book.chapters, book.positionMs);
  const currentCh = book.chapters[chPos.index] ?? book.chapters[0];
  const sleepActive = VoiceEngine.isSleepActive(sleepTimer);
  const speedChanged = Math.abs(book.playbackSpeed - 1) > 0.01;

  return (
    <footer className="bottom-player-bar">
      {/* Left: Cover + Book/Chapter Info */}
      <div className="bp-left">
        <button
          type="button"
          className="bp-book-btn"
          onClick={onExpandPlayer}
          title="Open immersive Aurora player (F)"
        >
          <div className="bp-cover">
            {book.coverUrl ? (
              <img src={book.coverUrl} alt={book.title} />
            ) : (
              <BookOpen size={20} />
            )}
          </div>
          <div className="bp-meta">
            <div className="book-serif bp-title">{book.title}</div>
            <div className="bp-sub">
              <span>{book.author || "Voice"}</span>
              {currentCh && (
                <>
                  <span className="dot-sep">·</span>
                  <span>{currentCh.name}</span>
                </>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onQuickSaveBookmark}
          title="Save bookmark at current moment (B)"
        >
          <BookmarkPlus size={17} />
        </button>
      </div>

      {/* Center: Transport + Wavy Seekbar */}
      <div className="bp-center">
        <div className="bp-controls">
          <button
            type="button"
            className="bp-skip-btn"
            onClick={onRewind}
            title={`Rewind ${skipAmountSec}s`}
          >
            <RotateCcw size={17} />
            <span className="tnum">{skipAmountSec}</span>
          </button>

          <PlayButton playing={playing} onClick={onTogglePlay} size={46} />

          <button
            type="button"
            className="bp-skip-btn"
            onClick={onFastForward}
            title={`Fast-forward ${skipAmountSec}s`}
          >
            <RotateCw size={17} />
            <span className="tnum">{skipAmountSec}</span>
          </button>
        </div>

        <div className="bp-seek">
          <span className="bp-time tnum">{formatTime(chPos.localMs, chPos.durationMs)}</span>
          <div style={{ flex: 1 }}>
            <WavySeekBar
              playedMs={chPos.localMs}
              durationMs={chPos.durationMs || book.durationMs}
              playing={playing}
              speed={book.playbackSpeed}
              palette={palette}
              onSeek={onSeekChapterLocal}
              compact
              showTimeRow={false}
            />
          </div>
          <span className="bp-time tnum">
            −{formatTime(
              VoiceEngine.remainingAtSpeed(chPos.localMs, chPos.durationMs || book.durationMs, book.playbackSpeed),
              chPos.durationMs,
            )}
          </span>
        </div>
      </div>

      {/* Right: Sleep Timer, Speed, Trim Silence, Volume, Right Drawer & Expand */}
      <div className="bp-right">
        <button
          type="button"
          className={`bp-pill ${sleepActive ? "is-active" : ""}`}
          onClick={onOpenSleepTimer}
          title="Sleep timer (S)"
        >
          {sleepActive ? <MoonStar size={15} /> : <Moon size={15} />}
          {sleepTimer.type === "timed" && (
            <span className="tnum">{formatTime(sleepTimer.remainingMs)}</span>
          )}
        </button>

        <button
          type="button"
          className={`bp-pill ${speedChanged ? "is-active" : ""}`}
          onClick={onOpenSpeed}
          title="Playback speed"
        >
          <Gauge size={15} />
          <span className="tnum">{book.playbackSpeed.toFixed(2).replace(/0$/, "")}×</span>
        </button>

        <button
          type="button"
          className={`icon-btn ${book.skipSilence ? "is-tinted" : ""}`}
          onClick={onToggleSkipSilence}
          title="Toggle skip silence"
        >
          <Scissors size={16} />
        </button>

        <div className="bp-volume">
          <button
            type="button"
            className={`icon-btn ${book.gainDb > 0 ? "is-tinted" : ""}`}
            onClick={onOpenAudioOptions}
            title={book.gainDb > 0 ? `Volume boost +${book.gainDb} dB` : "Audio & Volume boost"}
          >
            {masterVolume <= 0.01 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={masterVolume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="m3-slider bp-vol-slider"
            aria-label="Master volume"
          />
        </div>

        <button
          type="button"
          className={`icon-btn ${rightPanelOpen ? "is-tinted" : ""}`}
          onClick={onToggleRightPanel}
          title="Toggle Chapters / Bookmarks panel"
        >
          <PanelRight size={17} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onExpandPlayer}
          title="Expand immersive Aurora player (F)"
        >
          <Maximize2 size={16} />
        </button>
      </div>
    </footer>
  );
};
