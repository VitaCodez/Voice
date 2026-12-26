import React, { useMemo, useState } from "react";
import {
  Bookmark as BookmarkIcon,
  BookmarkPlus,
  History,
  Moon,
  Pause,
  Play,
  Trash2,
} from "lucide-react";
import { VoiceEngine, formatLeftLabel, formatTime } from "../bend/engine";
import { BookBar } from "../components/BookBar";
import {
  BookmarkBadge,
  NowPlayingBars,
  PATH_COOKIE_9,
  ShapedIcon,
  bookmarkShapeInfo,
} from "../components/ExpressiveShapes";
import type {
  Book,
  Bookmark,
  BookmarkKind,
  HistoryEvent,
} from "../types";

interface BookmarksHistoryViewProps {
  book: Book | null;
  bookmarks: Bookmark[];
  history: HistoryEvent[];
  playing: boolean;
  onJumpToPosition: (positionMs: number) => void;
  onOpenSaveBookmark: () => void;
  onDeleteBookmark: (id: string) => void;
}

function formatRelativeDate(ts: number): string {
  const diffDays = Math.floor((Date.now() - ts) / 86400000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * Faithful desktop recreation of Voice Screenshots 4 & 5:
 * - Segmented pill switcher: Bookmarks (count) | History
 * - Interactive BookBar with 2-row Bend-lifted category pins & live position marker
 * - Category filter chips (All, Notes, Favorites, Quotes, Revisit)
 * - Chapter-grouped bookmark cards + highlighted "You are here" live marker + "Save this moment" button
 * - Vertical Listening History timeline grouped by Today / Yesterday / Earlier with clickable Ch. X · MM:SS pills
 */
export const BookmarksHistoryView: React.FC<BookmarksHistoryViewProps> = ({
  book,
  bookmarks,
  history,
  playing,
  onJumpToPosition,
  onOpenSaveBookmark,
  onDeleteBookmark,
}) => {
  const [tab, setTab] = useState<"bookmarks" | "history">("bookmarks");
  const [filter, setFilter] = useState<"All" | BookmarkKind>("All");

  const bookBookmarks = useMemo(
    () =>
      book
        ? bookmarks
            .filter((b) => b.bookId === book.id)
            .sort((a, b) => a.positionMs - b.positionMs)
        : [],
    [book, bookmarks],
  );

  const filteredBookmarks = useMemo(
    () =>
      filter === "All"
        ? bookBookmarks
        : bookBookmarks.filter((b) => b.kind === filter),
    [bookBookmarks, filter],
  );

  const counts = useMemo(() => {
    const map: Record<"All" | BookmarkKind, number> = {
      All: bookBookmarks.length,
      Note: 0,
      Favorite: 0,
      Quote: 0,
      Revisit: 0,
    };
    for (const b of bookBookmarks) map[b.kind]++;
    return map;
  }, [bookBookmarks]);

  const bookHistory = useMemo(
    () =>
      book
        ? history
            .filter((h) => h.bookId === book.id)
            .sort((a, b) => b.timestamp - a.timestamp)
        : [],
    [book, history],
  );

  const historyGroups = useMemo(() => {
    const groups: Record<"Today" | "Yesterday" | "Earlier", HistoryEvent[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const ev of bookHistory) {
      const bucket = VoiceEngine.dayBucket(ev.timestamp);
      groups[bucket].push(ev);
    }
    return (["Today", "Yesterday", "Earlier"] as const)
      .map((label) => ({ label, events: groups[label] }))
      .filter((g) => g.events.length > 0);
  }, [bookHistory]);

  if (!book) {
    return (
      <div className="empty-library-card">
        <h3 className="book-serif">Select a book first</h3>
        <p>Open any audiobook from your library to view its bookmarks and listening history.</p>
      </div>
    );
  }

  const chPos = VoiceEngine.chapterAtPos(book.chapters, book.positionMs);
  const progress = VoiceEngine.progressPermille(book.positionMs, book.durationMs) / 1000;
  const remMs = VoiceEngine.remainingAtSpeed(book.positionMs, book.durationMs, book.playbackSpeed);

  const pins = filteredBookmarks.map((b) => ({
    id: b.id,
    positionFraction: book.durationMs > 0 ? b.positionMs / book.durationMs : 0,
    kind: b.kind,
    title: b.title,
  }));

  // Interleave "You are here" card at the user's current playback position!
  type TimelineItem =
    | { type: "bookmark"; bm: Bookmark; chapterIdx: number; chapterName: string; localMs: number }
    | { type: "here"; chapterIdx: number; chapterName: string; localMs: number; positionMs: number };

  const interleavedItems: TimelineItem[] = [];
  let insertedHere = false;
  for (const bm of filteredBookmarks) {
    if (!insertedHere && bm.positionMs > book.positionMs) {
      interleavedItems.push({
        type: "here",
        chapterIdx: chPos.index,
        chapterName: book.chapters[chPos.index]?.name ?? `Chapter ${chPos.index + 1}`,
        localMs: chPos.localMs,
        positionMs: book.positionMs,
      });
      insertedHere = true;
    }
    const info = VoiceEngine.chapterAtPos(book.chapters, bm.positionMs);
    interleavedItems.push({
      type: "bookmark",
      bm,
      chapterIdx: info.index,
      chapterName: book.chapters[info.index]?.name ?? `Chapter ${info.index + 1}`,
      localMs: info.localMs,
    });
  }
  if (!insertedHere) {
    interleavedItems.push({
      type: "here",
      chapterIdx: chPos.index,
      chapterName: book.chapters[chPos.index]?.name ?? `Chapter ${chPos.index + 1}`,
      localMs: chPos.localMs,
      positionMs: book.positionMs,
    });
  }

  return (
    <div className="bm-page">
      <header className="bm-header">
        <div>
          <h1 className="book-serif bm-title">{book.title}</h1>
          {book.author && <p className="book-serif bm-author">{book.author}</p>}
        </div>
        <button type="button" className="primary-btn save-moment-btn" onClick={onOpenSaveBookmark}>
          <BookmarkPlus size={18} />
          <span>Save this moment</span>
        </button>
      </header>

      {/* Segmented Switcher: Bookmarks (N) | History */}
      <div className="segmented-tabs">
        <button
          type="button"
          className={`seg-tab ${tab === "bookmarks" ? "is-active" : ""}`}
          onClick={() => setTab("bookmarks")}
        >
          <BookmarkIcon size={17} />
          <span>Bookmarks</span>
          <span className="seg-tab-count tnum">{bookBookmarks.length}</span>
        </button>
        <button
          type="button"
          className={`seg-tab ${tab === "history" ? "is-active" : ""}`}
          onClick={() => setTab("history")}
        >
          <History size={17} />
          <span>History</span>
          <span className="seg-tab-count tnum">{bookHistory.length}</span>
        </button>
      </div>

      {tab === "bookmarks" ? (
        <div className="bm-content">
          {/* Interactive BookBar with floating category pins + live position marker */}
          <div className="bm-bookbar-card">
            <BookBar
              chapters={book.chapters}
              currentChapterIndex={chPos.index}
              progress={progress}
              pins={pins}
              showPositionMarker
              onSegmentClick={(idx) => {
                const ch = book.chapters[idx];
                if (ch) onJumpToPosition(ch.startMs);
              }}
              onPinClick={(id) => {
                const bm = bookBookmarks.find((b) => b.id === id);
                if (bm) onJumpToPosition(bm.positionMs);
              }}
            />
            <div className="player-book-progress-labels">
              <span className="tnum">{Math.round(progress * 100)}% of book</span>
              <span className="tnum">{formatLeftLabel(remMs)}</span>
            </div>
          </div>

          {/* Filter Chips */}
          <div className="filter-chip-row">
            {(["All", "Note", "Favorite", "Quote", "Revisit"] as const).map((k) => {
              const info = k === "All" ? null : bookmarkShapeInfo(k);
              return (
                <button
                  key={k}
                  type="button"
                  className={`m3-filter-chip ${filter === k ? "is-active" : ""}`}
                  onClick={() => setFilter(k)}
                >
                  {info && (
                    <svg viewBox="0 0 100 100" width={15} height={15}>
                      <path d={info.path} fill={info.pinColor} />
                    </svg>
                  )}
                  <span>{info ? info.label : "All"}</span>
                  <span className="chip-count tnum">{counts[k]}</span>
                </button>
              );
            })}
          </div>

          {/* Chapter-grouped Bookmarks + "You are here" card */}
          <div className="bm-list">
            {interleavedItems.map((item) => {
              if (item.type === "here") {
                const pct = Math.round(
                  VoiceEngine.progressPermille(item.positionMs, book.durationMs) / 10,
                );
                return (
                  <div key="you-are-here" className="bm-group">
                    <div className="bm-chapter-kicker">
                      Chapter {item.chapterIdx + 1} · {item.chapterName}
                    </div>
                    <div
                      className="bm-card is-here"
                      onClick={() => onJumpToPosition(item.positionMs)}
                    >
                      <ShapedIcon
                        shapePath={PATH_COOKIE_9}
                        size={42}
                        containerColor="var(--m3-primary)"
                        contentColor="var(--m3-on-primary)"
                      >
                        <NowPlayingBars playing={playing} />
                      </ShapedIcon>
                      <div className="bm-card-meta">
                        <div className="bm-card-title">You are here</div>
                        <div className="bm-card-sub tnum">
                          {formatTime(item.localMs)} · {pct}%
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              const { bm } = item;
              const pct = Math.round(
                VoiceEngine.progressPermille(bm.positionMs, book.durationMs) / 10,
              );
              return (
                <div key={bm.id} className="bm-group">
                  <div className="bm-chapter-kicker">
                    Chapter {item.chapterIdx + 1} · {item.chapterName}
                  </div>
                  <div
                    className="bm-card"
                    onClick={() => onJumpToPosition(bm.positionMs)}
                  >
                    <BookmarkBadge kind={bm.kind} size={42} />
                    <div className="bm-card-meta">
                      <div className="book-serif bm-card-title">{bm.title}</div>
                      <div className="bm-card-sub tnum">
                        {formatTime(item.localMs)} · {pct}%
                      </div>
                    </div>
                    <span className="bm-card-date">{formatRelativeDate(bm.createdAt)}</span>
                    <button
                      type="button"
                      className="icon-btn bm-del-btn"
                      aria-label="Delete bookmark"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteBookmark(bm.id);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Listening History Timeline (matches Screenshot 5!) */
        <div className="history-content">
          {historyGroups.length === 0 ? (
            <div className="empty-library-card">
              <h3 className="book-serif">No listening history yet</h3>
              <p>Play, pause, seek, or use the sleep timer and Voice will remember every spot so you can always jump back.</p>
            </div>
          ) : (
            historyGroups.map((group) => (
              <section key={group.label} className="history-day-section">
                <h3 className="history-day-title">{group.label}</h3>
                <div className="history-card">
                  {group.events.map((ev, idx) => {
                    const isLast = idx === group.events.length - 1;
                    const isSleep = ev.kind === "sleep_on" || ev.kind === "sleep_ended";
                    return (
                      <div key={ev.id} className="history-row">
                        <span className="history-time tnum">{formatClock(ev.timestamp)}</span>
                        <div className="history-rail">
                          <span className={`history-node kind-${ev.kind}`}>
                            {ev.kind === "played" && <Play size={11} fill="currentColor" />}
                            {ev.kind === "paused" && <Pause size={11} fill="currentColor" />}
                            {isSleep && <Moon size={11} />}
                            {ev.kind === "bookmark" && <BookmarkIcon size={11} />}
                            {ev.kind === "seeked" && <History size={11} />}
                          </span>
                          {!isLast && <span className="history-line" />}
                        </div>
                        <div className="history-body">
                          <div className="history-label">{ev.label}</div>
                          <button
                            type="button"
                            className="history-jump-pill tnum"
                            onClick={() => onJumpToPosition(ev.positionMs)}
                          >
                            Ch. {ev.chapterIndex + 1} · {formatTime(ev.chapterLocalMs)}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
};
