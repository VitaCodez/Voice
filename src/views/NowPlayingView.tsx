import React, { useState } from "react";
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  Gauge,
  ListMusic,
  Moon,
  MoonStar,
  MoreVertical,
  PanelRight,
  RotateCcw,
  RotateCw,
  Scissors,
  SkipBack,
  SkipForward,
  Volume2,
} from "lucide-react";
import { VoiceEngine, formatLeftLabel, formatTime } from "../core/engine";
import { AuroraBackground } from "../components/AuroraBackground";
import { BookBar } from "../components/BookBar";
import { PATH_SOFT_BURST, PlayButton } from "../components/ExpressiveShapes";
import { WavySeekBar } from "../components/WavySeekBar";
import type {
  Book,
  Bookmark as BookmarkType,
  JumpBackState,
  M3Palette,
  SleepTimerMode,
} from "../types";

interface NowPlayingViewProps {
  book: Book;
  bookmarks: BookmarkType[];
  playing: boolean;
  skippingSilenceNow: boolean;
  skipAmountSec: number;
  sleepTimer: SleepTimerMode;
  jumpBack: JumpBackState | null;
  palette: M3Palette;
  dark: boolean;
  pureBlack: boolean;
  onBackToLibrary: () => void;
  onTogglePlay: () => void;
  onRewind: () => void;
  onFastForward: () => void;
  onSeekChapterLocal: (localMs: number) => void;
  onSelectChapter: (idx: number) => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onJumpBack: () => void;
  onOpenSleepTimer: () => void;
  onOpenSpeed: () => void;
  onOpenBookmarks: () => void;
  onQuickSaveBookmark: () => void;
  onToggleSkipSilence: () => void;
  onOpenAudioOptions: () => void;
  onOpenChaptersDrawer: () => void;
  onOpenBookActions: () => void;
  onAuthorClick: (author: string) => void;
}

/**
 * Full-canvas Immersive Cover-Themed Aurora Player (Desktop side-by-side adaptation of
 * Screenshots 2 & 3 + BookPlayView.kt / BookPlayContent.kt).
 */
export const NowPlayingView: React.FC<NowPlayingViewProps> = ({
  book,
  bookmarks,
  playing,
  skippingSilenceNow,
  skipAmountSec,
  sleepTimer,
  jumpBack,
  palette,
  dark,
  pureBlack,
  onBackToLibrary,
  onTogglePlay,
  onRewind,
  onFastForward,
  onSeekChapterLocal,
  onSelectChapter,
  onPrevChapter,
  onNextChapter,
  onJumpBack,
  onOpenSleepTimer,
  onOpenSpeed,
  onOpenBookmarks,
  onQuickSaveBookmark,
  onToggleSkipSilence,
  onOpenAudioOptions,
  onOpenChaptersDrawer,
  onOpenBookActions,
  onAuthorClick,
}) => {
  const [bursting, setBursting] = useState(false);

  const sleepActive = VoiceEngine.isSleepActive(sleepTimer);
  const chPos = VoiceEngine.chapterAtPos(book.chapters, book.positionMs);
  const currentCh = book.chapters[chPos.index] ?? book.chapters[0];
  const bookProgress = VoiceEngine.progressPermille(book.positionMs, book.durationMs) / 1000;
  const bookLeftMs = VoiceEngine.remainingAtSpeed(
    book.positionMs,
    book.durationMs,
    book.playbackSpeed,
  );
  const speedChanged = Math.abs(book.playbackSpeed - 1) > 0.01;
  const volumeBoostActive = book.gainDb > 0;

  const pins = bookmarks
    .filter((b) => b.bookId === book.id)
    .map((b) => ({
      id: b.id,
      positionFraction: book.durationMs > 0 ? b.positionMs / book.durationMs : 0,
      kind: b.kind,
      title: b.title,
    }));

  const triggerBookmarkBurst = () => {
    setBursting(true);
    onQuickSaveBookmark();
    setTimeout(() => setBursting(false), 680);
  };

  return (
    <div className={`player-stage ${sleepActive ? "is-sleep-night" : ""}`}>
      <AuroraBackground
        palette={palette}
        dark={dark || sleepActive}
        pureBlack={pureBlack}
        running={playing}
        showStars={sleepActive}
      />

      <div className="player-chrome">
        {/* Top bar */}
        <div className="player-topbar" data-tauri-drag-region>
          <button
            type="button"
            className="player-circle-btn"
            onClick={onBackToLibrary}
            title="Back to Library (Esc)"
          >
            <ChevronDown size={20} />
          </button>

          <div className="player-topbar-center">
            {sleepActive && (
              <span className="sleep-night-pill">
                <MoonStar size={14} />
                <span>
                  {sleepTimer.type === "timed"
                    ? `Sleep timer · ${formatTime(sleepTimer.remainingMs)}`
                    : "Stops at end of chapter"}
                </span>
              </span>
            )}
            {skippingSilenceNow && (
              <span className="silence-pill">
                <Scissors size={13} /> Trimming silence
              </span>
            )}
          </div>

          <div className="player-topbar-right">
            <button
              type="button"
              className="player-circle-btn"
              onClick={onOpenChaptersDrawer}
              title="Chapters & Queue drawer"
            >
              <ListMusic size={19} />
            </button>
            <button
              type="button"
              className="player-circle-btn"
              onClick={onOpenBookActions}
              title="Book options"
            >
              <MoreVertical size={19} />
            </button>
          </div>
        </div>

        {/* Desktop Side-by-Side Stage (matches Voice BookPlayContent sideBySide + Spotify Desktop polish) */}
        <div className="player-grid">
          {/* Left Column: Cover Art + Title + Book-wide Chapter Bar */}
          <div className="player-left-col">
            <div
              className={`player-cover-frame ${playing ? "is-playing" : ""}`}
              onClick={onTogglePlay}
              title="Click cover to Play / Pause"
            >
              {book.coverUrl ? (
                <img src={book.coverUrl} alt={book.title} />
              ) : (
                <div className="player-cover-fallback">
                  <BookOpen size={64} />
                </div>
              )}
            </div>

            <div className="player-title-block">
              <h1 className="book-serif player-book-title">{book.title}</h1>
              {book.author && (
                <button
                  type="button"
                  className="book-serif player-book-author"
                  onClick={() => onAuthorClick(book.author!)}
                >
                  {book.author}
                  {book.series ? ` · ${book.series}` : ""}
                </button>
              )}
            </div>

            {book.chapters.length > 1 && (
              <div className="player-book-progress">
                <BookBar
                  chapters={book.chapters}
                  currentChapterIndex={chPos.index}
                  progress={bookProgress}
                  pins={pins}
                  onSegmentClick={onSelectChapter}
                  onPinClick={onOpenBookmarks}
                />
                <div className="player-book-progress-labels">
                  <span className="tnum">{Math.round(bookProgress * 100)}% of book</span>
                  <span className="tnum">{formatLeftLabel(bookLeftMs)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Chapter Switcher + Wavy Seekbar + Transport + Floating Action Toolbar */}
          <div className="player-right-col">
            {/* Chapter Switcher Pill (matches Screenshot 2 & 3!) */}
            {book.chapters.length > 1 && (
              <div className="chapter-switcher">
                <button
                  type="button"
                  className="chapter-nav-btn"
                  onClick={onPrevChapter}
                  title="Previous chapter (Shift+←)"
                >
                  <SkipBack size={20} fill="currentColor" />
                </button>

                <button
                  type="button"
                  className="chapter-pill-btn"
                  onClick={onOpenChaptersDrawer}
                  title="Open chapter list"
                >
                  <div className="chapter-pill-text">
                    <span className="chapter-counter">
                      Chapter {chPos.index + 1} of {book.chapters.length}
                    </span>
                    <span className="book-serif chapter-name">
                      {currentCh?.name ?? `Chapter ${chPos.index + 1}`}
                    </span>
                  </div>
                  <ChevronDown size={18} className="chapter-pill-chevron" />
                </button>

                <button
                  type="button"
                  className="chapter-nav-btn"
                  onClick={onNextChapter}
                  title="Next chapter (Shift+→)"
                >
                  <SkipForward size={20} fill="currentColor" />
                </button>
              </div>
            )}

            {/* Signature Wavy Seek Bar + Jump-Back Pill */}
            <div className="player-seek-block">
              <WavySeekBar
                playedMs={chPos.localMs}
                durationMs={chPos.durationMs || book.durationMs}
                playing={playing}
                speed={book.playbackSpeed}
                palette={palette}
                onSeek={onSeekChapterLocal}
                jumpBack={jumpBack}
                onJumpBack={onJumpBack}
              />
            </div>

            {/* Expressive Transport Controls (Rewind / Cookie9Sided↔Squircle PlayButton / Forward) */}
            <div className="player-transport">
              <button
                type="button"
                className="skip-circle-btn"
                onClick={onRewind}
                title={`Rewind ${skipAmountSec}s (←)`}
              >
                <RotateCcw size={32} strokeWidth={1.75} />
                <span className="skip-badge tnum">{skipAmountSec}</span>
              </button>

              <PlayButton playing={playing} onClick={onTogglePlay} size={108} />

              <button
                type="button"
                className="skip-circle-btn"
                onClick={onFastForward}
                title={`Fast-forward ${skipAmountSec}s (→)`}
              >
                <RotateCw size={32} strokeWidth={1.75} />
                <span className="skip-badge tnum">{skipAmountSec}</span>
              </button>
            </div>

            {/* Vibrant Floating Action Toolbar (matches Screenshot 2 & 3!) */}
            <div className="floating-action-toolbar">
              <button
                type="button"
                className={`toolbar-pill-btn ${sleepActive ? "is-active" : ""}`}
                onClick={onOpenSleepTimer}
                title="Sleep timer (S)"
              >
                {sleepActive ? <MoonStar size={20} /> : <Moon size={20} />}
                {sleepTimer.type === "timed" && (
                  <span className="tnum">{formatTime(sleepTimer.remainingMs)}</span>
                )}
                {sleepTimer.type === "end_of_chapter" && <span>End ch.</span>}
              </button>

              <button
                type="button"
                className={`toolbar-pill-btn ${speedChanged ? "is-active" : ""}`}
                onClick={onOpenSpeed}
                title="Playback speed ([ / ])"
              >
                <Gauge size={20} />
                {speedChanged && (
                  <span className="tnum">
                    {book.playbackSpeed.toFixed(2).replace(/0$/, "")}×
                  </span>
                )}
              </button>

              <div className="bookmark-burst-wrap">
                {bursting && (
                  <svg viewBox="0 0 100 100" className="bookmark-burst-fx">
                    <path d={PATH_SOFT_BURST} fill="var(--m3-tertiary)" />
                  </svg>
                )}
                <button
                  type="button"
                  className="toolbar-pill-btn"
                  onClick={onOpenBookmarks}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    triggerBookmarkBurst();
                  }}
                  title="Bookmarks & History (Right-click or press B to quick-save)"
                >
                  <Bookmark size={20} />
                </button>
              </div>

              <button
                type="button"
                className={`toolbar-pill-btn ${book.skipSilence ? "is-active" : ""}`}
                onClick={onToggleSkipSilence}
                title="Skip silence"
              >
                <Scissors size={20} />
              </button>

              <button
                type="button"
                className={`toolbar-pill-btn ${volumeBoostActive ? "is-active" : ""}`}
                onClick={onOpenAudioOptions}
                title="Volume boost & audio"
              >
                <Volume2 size={20} />
                {volumeBoostActive && <span className="tnum">+{book.gainDb}dB</span>}
              </button>

              <button
                type="button"
                className="toolbar-pill-btn"
                onClick={onOpenChaptersDrawer}
                title="Toggle side drawer"
              >
                <PanelRight size={19} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
