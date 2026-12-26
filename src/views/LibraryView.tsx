import React, { useMemo } from "react";
import {
  BookOpen,
  ChevronRight,
  Cloud,
  CloudCheck,
  EyeOff,
  FolderPlus,
  Layers,
  MoreHorizontal,
  Upload,
  User,
} from "lucide-react";
import { VoiceEngine, formatLeftLabel, formatTime } from "../bend/engine";
import {
  NowPlayingBars,
  PATH_COOKIE_9,
  PlayButton,
  ShapedIcon,
} from "../components/ExpressiveShapes";
import type {
  Book,
  BookCategory,
  GroupMode,
  LayoutMode,
  M3Palette,
} from "../types";

interface LibraryViewProps {
  books: Book[];
  activeBookId: string | null;
  playing: boolean;
  audioLevel: number;
  searchQuery: string;
  layoutMode: LayoutMode;
  groupMode: GroupMode;
  showHidden: boolean;
  weeklyMinutes: number[];
  heroPalette: M3Palette;
  dark: boolean;
  onOpenBook: (bookId: string) => void;
  onPlayBook: (bookId: string) => void;
  onEditBook: (book: Book) => void;
  onAddFolder: () => void;
  onImportFiles: () => void;
  onOpenStats: () => void;
  onToggleShowHidden: () => void;
  onAuthorFilter: (author: string) => void;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h <= 11) return "Good morning";
  if (h >= 12 && h <= 16) return "Good afternoon";
  if (h >= 17 && h <= 21) return "Good evening";
  return "Good night";
}

function categoryLabel(cat: BookCategory): string {
  if (cat === "Current") return "Current";
  if (cat === "NotStarted") return "Not started";
  return "Completed";
}

function paletteVars(p: M3Palette): React.CSSProperties {
  return {
    ["--m3-surface" as string]: p.surface,
    ["--m3-surface-container" as string]: p.surfaceContainer,
    ["--m3-surface-container-high" as string]: p.surfaceContainerHigh,
    ["--m3-surface-container-highest" as string]: p.surfaceContainerHighest,
    ["--m3-on-surface" as string]: p.onSurface,
    ["--m3-on-surface-variant" as string]: p.onSurfaceVariant,
    ["--m3-primary" as string]: p.primary,
    ["--m3-on-primary" as string]: p.onPrimary,
    ["--m3-primary-container" as string]: p.primaryContainer,
    ["--m3-on-primary-container" as string]: p.onPrimaryContainer,
    ["--m3-secondary" as string]: p.secondary,
    ["--m3-secondary-container" as string]: p.secondaryContainer,
    ["--m3-on-secondary-container" as string]: p.onSecondaryContainer,
    ["--m3-tertiary" as string]: p.tertiary,
    ["--m3-tertiary-container" as string]: p.tertiaryContainer,
    ["--m3-on-tertiary-container" as string]: p.onTertiaryContainer,
    ["--m3-outline" as string]: p.outline,
    ["--m3-outline-variant" as string]: p.outlineVariant,
  };
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  books,
  activeBookId,
  playing,
  audioLevel,
  searchQuery,
  layoutMode,
  groupMode,
  showHidden,
  weeklyMinutes,
  heroPalette,
  dark,
  onOpenBook,
  onPlayBook,
  onEditBook,
  onAddFolder,
  onImportFiles,
  onOpenStats,
  onToggleShowHidden,
  onAuthorFilter,
}) => {
  const q = searchQuery.trim().toLowerCase();
  const hiddenCount = useMemo(() => books.filter((b) => b.hidden).length, [books]);

  const visibleBooks = useMemo(() => {
    const base = books.filter((b) => showHidden || !b.hidden);
    if (!q) return base;
    return base.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        (b.author && b.author.toLowerCase().includes(q)) ||
        (b.series && b.series.toLowerCase().includes(q)) ||
        b.chapters.some((c) => c.name.toLowerCase().includes(q)),
    );
  }, [books, showHidden, q]);

  // Parallel Bend library summary
  const summary = useMemo(() => VoiceEngine.summarizeLibraryParallel(books), [books]);

  // Hero "Continue listening" book: active book if visible, otherwise most recently played Current book
  const heroBook = useMemo(() => {
    if (q) return null;
    const candidates = visibleBooks.filter(
      (b) => VoiceEngine.classifyCategory(b.positionMs, b.durationMs) === "Current",
    );
    const active = candidates.find((b) => b.id === activeBookId);
    if (active) return active;
    if (candidates.length === 0) return null;
    // Sort by lastPlayedAt descending using Bend's parallel divide-and-conquer merge sort!
    const sorted = VoiceEngine.sortByScoreDescParallel(candidates, (b) =>
      Math.floor(b.lastPlayedAt / 1000),
    );
    return sorted[0] ?? null;
  }, [visibleBooks, activeBookId, q]);

  // Group into Voice's 3 categories (Current, NotStarted, Finished)
  const sections = useMemo(() => {
    const map: Record<BookCategory, Book[]> = {
      Current: [],
      NotStarted: [],
      Finished: [],
    };
    for (const b of visibleBooks) {
      if (heroBook && b.id === heroBook.id) continue;
      const cat = VoiceEngine.classifyCategory(b.positionMs, b.durationMs);
      map[cat].push(b);
    }
    // Sort each category by recency via Bend's parallel merge sort
    map.Current = VoiceEngine.sortByScoreDescParallel(map.Current, (b) =>
      Math.floor(b.lastPlayedAt / 1000),
    );
    map.NotStarted = VoiceEngine.sortByScoreDescParallel(map.NotStarted, (b) =>
      Math.floor(b.addedAt / 1000),
    );
    map.Finished = VoiceEngine.sortByScoreDescParallel(map.Finished, (b) =>
      Math.floor(b.lastPlayedAt / 1000),
    );
    return map;
  }, [visibleBooks, heroBook]);

  // Series / Authors grouped views
  const seriesGroups = useMemo(() => {
    const bySeries = new Map<string, Book[]>();
    for (const b of visibleBooks) {
      const key = b.series ? b.series.replace(/\s+\d+$/, "").trim() : "Standalone";
      const arr = bySeries.get(key) ?? [];
      arr.push(b);
      bySeries.set(key, arr);
    }
    return [...bySeries.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [visibleBooks]);

  const authorGroups = useMemo(() => {
    const byAuthor = new Map<string, Book[]>();
    for (const b of visibleBooks) {
      const key = b.author || "Unknown author";
      const arr = byAuthor.get(key) ?? [];
      arr.push(b);
      byAuthor.set(key, arr);
    }
    return [...byAuthor.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [visibleBooks]);

  const weekTotalMin = weeklyMinutes.reduce((a, b) => a + b, 0);
  const weekLabel =
    weekTotalMin >= 60
      ? `${Math.floor(weekTotalMin / 60)}h ${weekTotalMin % 60}m this week`
      : `${weekTotalMin}m this week`;

  const renderBookCover = (book: Book, sizeClass = "cover-md", finished = false) => (
    <div className={`book-cover ${sizeClass} ${finished ? "is-finished" : ""}`}>
      {book.coverUrl ? (
        <img src={book.coverUrl} alt={book.title} loading="lazy" />
      ) : (
        <div className="book-cover-fallback">
          <BookOpen size={24} />
        </div>
      )}
    </div>
  );

  const renderListSection = (cat: BookCategory, items: Book[]) => {
    const finished = cat === "Finished";
    return (
      <div className="segmented-list">
        {items.map((book, idx) => {
          const isCurrentBook = book.id === activeBookId;
          const pct = VoiceEngine.progressPermille(book.positionMs, book.durationMs) / 10;
          const remMs = VoiceEngine.remainingAtSpeed(
            book.positionMs,
            book.durationMs,
            book.playbackSpeed,
          );
          const posClass =
            items.length === 1
              ? "seg-single"
              : idx === 0
                ? "seg-first"
                : idx === items.length - 1
                  ? "seg-last"
                  : "seg-mid";

          return (
            <div
              key={book.id}
              className={`list-book-row ${posClass} ${isCurrentBook ? "is-active" : ""}`}
              onClick={() => onOpenBook(book.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                onEditBook(book);
              }}
            >
              {isCurrentBook && (
                <div className="list-book-playing-badge">
                  <ShapedIcon
                    shapePath={PATH_COOKIE_9}
                    size={38}
                    containerColor="var(--m3-primary)"
                    contentColor="var(--m3-on-primary)"
                  >
                    <NowPlayingBars playing={playing} level={audioLevel} />
                  </ShapedIcon>
                </div>
              )}
              {renderBookCover(book, "cover-sm", finished)}
              <div className="list-book-meta">
                <div className="list-book-title book-serif">{book.title}</div>
                {book.author && (
                  <div className="list-book-author book-serif">
                    {book.author}
                    {book.series ? ` · ${book.series}` : ""}
                  </div>
                )}
                {!finished && (
                  <div className="list-book-progress-row">
                    {pct > 0 && (
                      <div className="m3-linear-track">
                        <div className="m3-linear-fill" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                    <span className="list-book-time tnum">
                      {pct > 0 ? formatLeftLabel(remMs) : formatTime(book.durationMs)}
                    </span>
                  </div>
                )}
              </div>
              {book.source === "gdrive" && (
                <span
                  className="cloud-pill"
                  title={book.downloaded ? "Synced with Google Drive (offline ready)" : "Streaming from Google Drive"}
                >
                  {book.downloaded ? <CloudCheck size={13} /> : <Cloud size={13} />}
                  <span>{book.downloaded ? "Offline" : "Drive"}</span>
                </span>
              )}
              {book.hidden && (
                <span className="hidden-pill">
                  <EyeOff size={12} /> Hidden
                </span>
              )}
              <button
                type="button"
                className="icon-btn row-more-btn"
                aria-label="Book actions"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditBook(book);
                }}
              >
                <MoreHorizontal size={18} />
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  const renderGridSection = (cat: BookCategory, items: Book[]) => {
    const finished = cat === "Finished";
    return (
      <div className="book-grid">
        {items.map((book) => {
          const isCurrentBook = book.id === activeBookId;
          const pct = VoiceEngine.progressPermille(book.positionMs, book.durationMs) / 10;
          const remMs = VoiceEngine.remainingAtSpeed(
            book.positionMs,
            book.durationMs,
            book.playbackSpeed,
          );
          return (
            <div
              key={book.id}
              className={`grid-book-card ${isCurrentBook ? "is-active" : ""}`}
              onClick={() => onOpenBook(book.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                onEditBook(book);
              }}
            >
              <div className="grid-cover-wrap">
                {renderBookCover(book, "cover-grid", finished)}
                <button
                  type="button"
                  className="grid-more-btn"
                  aria-label="Book actions"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditBook(book);
                  }}
                >
                  <MoreHorizontal size={16} />
                </button>
                <div
                  className="grid-hover-play"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayBook(book.id);
                  }}
                >
                  <PlayButton
                    playing={isCurrentBook && playing}
                    size={46}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayBook(book.id);
                    }}
                  />
                </div>
              </div>
              {!finished && pct > 0 && (
                <div className="m3-linear-track grid-track">
                  <div className="m3-linear-fill" style={{ width: `${pct}%` }} />
                </div>
              )}
              <div className="grid-book-title book-serif">{book.title}</div>
              {book.author && <div className="grid-book-author book-serif">{book.author}</div>}
              <div className="grid-book-sub tnum">
                {finished ? "Completed" : pct > 0 ? `${Math.round(pct)}% · ${formatLeftLabel(remMs)}` : formatTime(book.durationMs)}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="library-view">
      {/* Greeting Header */}
      <header className="library-greeting">
        <div>
          <h1 className="book-serif greeting-title">
            {q ? `Results for “${searchQuery}”` : getGreeting()}
          </h1>
          <button type="button" className="greeting-subtitle-btn" onClick={onOpenStats}>
            <span>
              {summary.inProgress} {summary.inProgress === 1 ? "book" : "books"} in progress
            </span>
            <span className="dot-sep">·</span>
            <strong>{weekLabel}</strong>
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="greeting-actions">
          <button type="button" className="tonal-btn" onClick={onImportFiles}>
            <Upload size={16} /> Import files
          </button>
          <button type="button" className="primary-btn" onClick={onAddFolder}>
            <FolderPlus size={16} /> Add folder
          </button>
        </div>
      </header>

      {/* Cover-Themed Hero "Continue Listening" Card (matches Screenshot 1!) */}
      {heroBook && groupMode === "Books" && (
        <section
          className={`continue-card ${dark ? "is-dark" : ""}`}
          style={paletteVars(heroPalette)}
          onClick={() => onOpenBook(heroBook.id)}
        >
          <div className="continue-card-bg" />
          <div className="continue-card-inner">
            <div className="continue-top-row">
              {renderBookCover(heroBook, "cover-hero")}
              <div className="continue-meta">
                <div className="continue-kicker">Continue listening</div>
                <h2 className="book-serif continue-title">{heroBook.title}</h2>
                {heroBook.author && (
                  <button
                    type="button"
                    className="book-serif continue-author"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAuthorFilter(heroBook.author!);
                    }}
                  >
                    {heroBook.author}
                  </button>
                )}
                {heroBook.series && <div className="continue-series">{heroBook.series}</div>}
              </div>
              <button
                type="button"
                className="icon-btn continue-more"
                aria-label="Book actions"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditBook(heroBook);
                }}
              >
                <MoreHorizontal size={18} />
              </button>
            </div>

            <div className="continue-bottom-row">
              <div className="continue-progress-col">
                <div className="continue-wave-track">
                  <div
                    className={`continue-wave-fill ${activeBookId === heroBook.id && playing ? "is-waving" : ""}`}
                    style={{
                      width: `${VoiceEngine.progressPermille(heroBook.positionMs, heroBook.durationMs) / 10}%`,
                    }}
                  />
                  <span className="continue-track-dot" />
                </div>
                <div className="continue-stats-row">
                  <span className="continue-pct">
                    {Math.round(VoiceEngine.progressPermille(heroBook.positionMs, heroBook.durationMs) / 10)}% of book
                  </span>
                  <span className="continue-left tnum">
                    {formatLeftLabel(
                      VoiceEngine.remainingAtSpeed(
                        heroBook.positionMs,
                        heroBook.durationMs,
                        heroBook.playbackSpeed,
                      ),
                    )}
                  </span>
                </div>
              </div>

              <div
                className="continue-play-wrap"
                onClick={(e) => e.stopPropagation()}
              >
                <PlayButton
                  playing={activeBookId === heroBook.id && playing}
                  size={74}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayBook(heroBook.id);
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Empty search / empty library state */}
      {visibleBooks.length === 0 && (
        <div className="empty-library-card">
          <ShapedIcon
            shapePath={PATH_COOKIE_9}
            size={64}
            containerColor="var(--m3-primary-container)"
            contentColor="var(--m3-on-primary-container)"
          >
            <BookOpen size={28} />
          </ShapedIcon>
          <h3 className="book-serif">
            {q ? "No matching audiobooks" : "Your library is ready"}
          </h3>
          <p>
            {q
              ? "Try another title, author, series, or chapter name."
              : "Pick an audiobook folder on your PC or drag and drop M4B, MP3, FLAC, or OGG files anywhere into Voice."}
          </p>
          {!q && (
            <button type="button" className="primary-btn" onClick={onAddFolder}>
              <FolderPlus size={16} /> Choose audiobook folder
            </button>
          )}
        </div>
      )}

      {/* GroupMode: Books (Current / Not Started / Completed) */}
      {groupMode === "Books" &&
        (["Current", "NotStarted", "Finished"] as BookCategory[]).map((cat) => {
          const items = sections[cat];
          if (items.length === 0) return null;
          return (
            <section key={cat} className="library-section">
              <div className="section-header">
                <h2 className="book-serif section-title">{categoryLabel(cat)}</h2>
                <span className="section-count-pill tnum">{items.length}</span>
              </div>
              {layoutMode === "Grid" ? renderGridSection(cat, items) : renderListSection(cat, items)}
            </section>
          );
        })}

      {/* GroupMode: Series */}
      {groupMode === "Series" &&
        seriesGroups.map(([seriesName, items]) => (
          <section key={seriesName} className="library-section">
            <div className="section-header">
              <Layers size={18} style={{ color: "var(--m3-primary)" }} />
              <h2 className="book-serif section-title">{seriesName}</h2>
              <span className="section-count-pill tnum">{items.length}</span>
            </div>
            {layoutMode === "Grid"
              ? renderGridSection("Current", items)
              : renderListSection("Current", items)}
          </section>
        ))}

      {/* GroupMode: Authors */}
      {groupMode === "Authors" &&
        authorGroups.map(([authorName, items]) => (
          <section key={authorName} className="library-section">
            <div className="section-header">
              <User size={18} style={{ color: "var(--m3-primary)" }} />
              <h2 className="book-serif section-title">{authorName}</h2>
              <span className="section-count-pill tnum">{items.length}</span>
            </div>
            {layoutMode === "Grid"
              ? renderGridSection("Current", items)
              : renderListSection("Current", items)}
          </section>
        ))}

      {hiddenCount > 0 && (
        <div className="hidden-books-footer">
          <button type="button" className="text-btn" onClick={onToggleShowHidden}>
            <EyeOff size={15} />
            <span>
              {showHidden
                ? "Hide hidden books"
                : `Show ${hiddenCount} hidden ${hiddenCount === 1 ? "book" : "books"}`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
