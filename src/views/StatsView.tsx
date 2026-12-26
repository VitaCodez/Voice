import React, { useMemo } from "react";
import { BookCheck, BookOpen, Clock, Headphones } from "lucide-react";
import { VoiceEngine, formatTime } from "../bend/engine";
import { PATH_COOKIE_12, PATH_COOKIE_9, ShapedIcon } from "../components/ExpressiveShapes";
import type { Book } from "../types";

interface StatsViewProps {
  books: Book[];
  weeklyMinutes: number[];
  onOpenBook: (bookId: string) => void;
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const StatsView: React.FC<StatsViewProps> = ({
  books,
  weeklyMinutes,
  onOpenBook,
}) => {
  // Parallel Bend library aggregation!
  const summary = useMemo(() => VoiceEngine.summarizeLibraryParallel(books), [books]);
  const maxDay = Math.max(30, ...weeklyMinutes);
  const weekTotal = weeklyMinutes.reduce((a, b) => a + b, 0);

  const sortedByListened = useMemo(
    () =>
      VoiceEngine.sortByScoreDescParallel(
        books.filter((b) => !b.hidden),
        (b) => Math.floor(b.positionMs / 1000),
      ),
    [books],
  );

  return (
    <div className="stats-page">
      <header className="settings-header">
        <h1 className="book-serif settings-title">Listening</h1>
        <p className="settings-subtitle">
          Aggregated in parallel by Bend's balanced binary <code>BookStatTree</code>
        </p>
      </header>

      <div className="stats-kpi-grid">
        <div className="stat-kpi-card">
          <ShapedIcon
            shapePath={PATH_COOKIE_9}
            size={44}
            containerColor="var(--m3-primary-container)"
            contentColor="var(--m3-on-primary-container)"
          >
            <Headphones size={20} />
          </ShapedIcon>
          <div>
            <div className="stat-kpi-val tnum">
              {Math.floor(weekTotal / 60)}h {weekTotal % 60}m
            </div>
            <div className="stat-kpi-label">Listened this week</div>
          </div>
        </div>

        <div className="stat-kpi-card">
          <ShapedIcon
            shapePath={PATH_COOKIE_12}
            size={44}
            containerColor="var(--m3-secondary-container)"
            contentColor="var(--m3-on-secondary-container)"
          >
            <BookOpen size={20} />
          </ShapedIcon>
          <div>
            <div className="stat-kpi-val tnum">{summary.inProgress}</div>
            <div className="stat-kpi-label">Books in progress</div>
          </div>
        </div>

        <div className="stat-kpi-card">
          <ShapedIcon
            shapePath={PATH_COOKIE_9}
            size={44}
            containerColor="var(--m3-tertiary-container)"
            contentColor="var(--m3-on-tertiary-container)"
          >
            <BookCheck size={20} />
          </ShapedIcon>
          <div>
            <div className="stat-kpi-val tnum">{summary.finished}</div>
            <div className="stat-kpi-label">Completed</div>
          </div>
        </div>

        <div className="stat-kpi-card">
          <ShapedIcon
            shapePath={PATH_COOKIE_12}
            size={44}
            containerColor="var(--m3-primary)"
            contentColor="var(--m3-on-primary)"
          >
            <Clock size={20} />
          </ShapedIcon>
          <div>
            <div className="stat-kpi-val tnum">{formatTime(summary.totalDurationMs)}</div>
            <div className="stat-kpi-label">Total library audio</div>
          </div>
        </div>
      </div>

      {/* Weekly Activity Bar Chart */}
      <section className="settings-island">
        <h2 className="book-serif island-title">This week</h2>
        <div className="week-bars">
          {DAYS.map((day, idx) => {
            const mins = weeklyMinutes[idx] ?? 0;
            const hPct = Math.max(8, Math.round((mins / maxDay) * 100));
            return (
              <div key={day} className="week-bar-col">
                <span className="week-bar-val tnum">{mins}m</span>
                <div className="week-bar-track">
                  <div className="week-bar-fill" style={{ height: `${hPct}%` }} />
                </div>
                <span className="week-bar-day">{day}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Book Progress Breakdown */}
      <section className="settings-island">
        <h2 className="book-serif island-title">Progress across your library</h2>
        <div className="stats-book-list">
          {sortedByListened.map((b) => {
            const pct = Math.round(VoiceEngine.progressPermille(b.positionMs, b.durationMs) / 10);
            return (
              <button
                key={b.id}
                type="button"
                className="stats-book-row"
                onClick={() => onOpenBook(b.id)}
              >
                <div className="stats-book-thumb">
                  {b.coverUrl ? <img src={b.coverUrl} alt={b.title} /> : <BookOpen size={16} />}
                </div>
                <div className="stats-book-info">
                  <div className="book-serif stats-book-name">{b.title}</div>
                  <div className="m3-linear-track" style={{ marginTop: 6 }}>
                    <div className="m3-linear-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <span className="stats-book-pct tnum">{pct}%</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
