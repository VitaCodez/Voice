import React from "react";
import {
  Bookmark as BookmarkIcon,
  BookmarkPlus,
  History,
  ListMusic,
  X,
} from "lucide-react";
import { VoiceEngine, formatTime } from "../core/engine";
import {
  BookmarkBadge,
  NowPlayingBars,
  PATH_COOKIE_9,
  ShapedIcon,
} from "../components/ExpressiveShapes";
import type {
  Book,
  Bookmark,
  HistoryEvent,
  RightPanelTab,
} from "../types";

interface RightPanelProps {
  book: Book | null;
  bookmarks: Bookmark[];
  history: HistoryEvent[];
  playing: boolean;
  audioLevel: number;
  tab: RightPanelTab;
  onTabChange: (tab: RightPanelTab) => void;
  onSelectChapter: (idx: number) => void;
  onJumpToPosition: (posMs: number) => void;
  onOpenSaveBookmark: () => void;
  onClose: () => void;
}

/**
 * Spotify-Desktop-style collapsible Right Context Panel showing the active book's
 * Chapters (with Cookie9Sided NowPlayingBars), Bookmarks, and Listening History.
 */
export const RightPanel: React.FC<RightPanelProps> = ({
  book,
  bookmarks,
  history,
  playing,
  audioLevel,
  tab,
  onTabChange,
  onSelectChapter,
  onJumpToPosition,
  onOpenSaveBookmark,
  onClose,
}) => {
  if (!book) return null;

  const chPos = VoiceEngine.chapterAtPos(book.chapters, book.positionMs);
  const bookBookmarks = bookmarks
    .filter((b) => b.bookId === book.id)
    .sort((a, b) => a.positionMs - b.positionMs);
  const bookHistory = history
    .filter((h) => h.bookId === book.id)
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 30);

  return (
    <aside className="right-panel">
      <div className="rp-header">
        <div className="rp-tabs">
          <button
            type="button"
            className={`rp-tab ${tab === "chapters" ? "is-active" : ""}`}
            onClick={() => onTabChange("chapters")}
          >
            <ListMusic size={15} /> Chapters
          </button>
          <button
            type="button"
            className={`rp-tab ${tab === "bookmarks" ? "is-active" : ""}`}
            onClick={() => onTabChange("bookmarks")}
          >
            <BookmarkIcon size={15} /> Marks
          </button>
          <button
            type="button"
            className={`rp-tab ${tab === "history" ? "is-active" : ""}`}
            onClick={() => onTabChange("history")}
          >
            <History size={15} /> History
          </button>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close panel">
          <X size={16} />
        </button>
      </div>

      <div className="rp-book-banner">
        <div className="book-serif rp-book-title">{book.title}</div>
        <div className="rp-book-sub">
          {book.chapters.length} chapters · {formatTime(book.durationMs)}
        </div>
      </div>

      <div className="rp-scroll">
        {tab === "chapters" && (
          <div className="rp-chapter-list">
            {book.chapters.map((ch, idx) => {
              const isCurrent = idx === chPos.index;
              const isDone = idx < chPos.index;
              return (
                <button
                  key={ch.id}
                  type="button"
                  className={`rp-chapter-row ${isCurrent ? "is-current" : ""} ${isDone ? "is-done" : ""}`}
                  onClick={() => onSelectChapter(idx)}
                >
                  {isCurrent ? (
                    <ShapedIcon
                      shapePath={PATH_COOKIE_9}
                      size={32}
                      containerColor="var(--m3-primary)"
                      contentColor="var(--m3-on-primary)"
                    >
                      <NowPlayingBars playing={playing} level={audioLevel} />
                    </ShapedIcon>
                  ) : (
                    <span className="rp-ch-num tnum">{idx + 1}</span>
                  )}
                  <span className="book-serif rp-ch-name">{ch.name}</span>
                  <span className="rp-ch-dur tnum">{formatTime(ch.durationMs)}</span>
                </button>
              );
            })}
          </div>
        )}

        {tab === "bookmarks" && (
          <div className="rp-bm-list">
            <button
              type="button"
              className="primary-btn rp-add-bm"
              onClick={onOpenSaveBookmark}
            >
              <BookmarkPlus size={15} /> Save this moment
            </button>
            {bookBookmarks.length === 0 ? (
              <p className="rp-empty">No bookmarks in this book yet.</p>
            ) : (
              bookBookmarks.map((bm) => {
                const pos = VoiceEngine.chapterAtPos(book.chapters, bm.positionMs);
                return (
                  <button
                    key={bm.id}
                    type="button"
                    className="rp-bm-row"
                    onClick={() => onJumpToPosition(bm.positionMs)}
                  >
                    <BookmarkBadge kind={bm.kind} size={34} />
                    <div className="rp-bm-text">
                      <div className="book-serif rp-bm-title">{bm.title}</div>
                      <div className="rp-bm-sub tnum">
                        Ch. {pos.index + 1} · {formatTime(pos.localMs)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}

        {tab === "history" && (
          <div className="rp-hist-list">
            {bookHistory.length === 0 ? (
              <p className="rp-empty">No recent events for this book.</p>
            ) : (
              bookHistory.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  className="rp-hist-row"
                  onClick={() => onJumpToPosition(ev.positionMs)}
                >
                  <div className="rp-hist-label">{ev.label}</div>
                  <div className="rp-hist-meta tnum">
                    Ch. {ev.chapterIndex + 1} · {formatTime(ev.chapterLocalMs)}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
