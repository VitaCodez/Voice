import React, { useMemo } from "react";
import { VoiceEngine } from "../bend/engine";
import { bookmarkShapeInfo } from "./ExpressiveShapes";
import type { BookmarkKind, Chapter } from "../types";

export interface BookBarPinItem {
  id: string;
  positionFraction: number;
  kind: BookmarkKind;
  title?: string;
}

interface BookBarProps {
  chapters: Chapter[];
  currentChapterIndex: number;
  progress: number; // 0..1
  pins?: BookBarPinItem[];
  showPositionMarker?: boolean;
  onSegmentClick?: (chapterIndex: number) => void;
  onPinClick?: (pinId: string) => void;
  height?: number;
}

/**
 * Faithful port of Voice's BookBar.kt:
 * - Renders chapter-proportional segments across the book (up to 120 segments)
 * - Active chapter segment is 2x taller than other segments
 * - Optional current position dot with surface halo
 * - Floating expressive bookmark pins laid out in 2 collision-free rows via Bend's `VoiceEngine.pinLifts`!
 */
export const BookBar: React.FC<BookBarProps> = ({
  chapters,
  currentChapterIndex,
  progress,
  pins = [],
  showPositionMarker = false,
  onSegmentClick,
  onPinClick,
  height = 12,
}) => {
  const safeProgress = Math.max(0, Math.min(1, progress));
  const totalDur = useMemo(
    () => Math.max(1, chapters.reduce((acc, c) => acc + Math.max(1, c.durationMs), 0)),
    [chapters],
  );

  const segments = useMemo(() => {
    if (chapters.length <= 1 || chapters.length > 60) {
      return [{ index: 0, weight: 1, start: 0 }];
    }
    let acc = 0;
    return chapters.map((ch, index) => {
      const weight = Math.max(1, ch.durationMs) / totalDur;
      const seg = { index, weight, start: acc };
      acc += weight;
      return seg;
    });
  }, [chapters, totalDur]);

  // Compute 2-row lifted pin positions using Bend's formally typed pin_lifts algorithm!
  const laidOutPins = useMemo(() => {
    if (pins.length === 0) return [];
    const sorted = [...pins].sort((a, b) => a.positionFraction - b.positionFraction);
    // Map normalized 0..1 fraction onto a 1000-unit virtual track, pin spacing = 46 units
    const xs = sorted.map((p) => Math.round(Math.max(0.02, Math.min(0.98, p.positionFraction)) * 1000));
    const rows = VoiceEngine.pinLifts(xs, 46);
    return sorted.map((pin, idx) => ({
      ...pin,
      leftPct: Math.max(2, Math.min(98, pin.positionFraction * 100)),
      row: rows[idx] ?? 0,
    }));
  }, [pins]);

  const maxRow = laidOutPins.reduce((m, p) => Math.max(m, p.row), -1);
  const pinAreaHeight = maxRow >= 0 ? 18 + maxRow * 18 : 0;

  return (
    <div className="book-bar-root">
      {pinAreaHeight > 0 && (
        <div className="book-bar-pins" style={{ height: pinAreaHeight }}>
          {laidOutPins.map((pin) => {
            const info = bookmarkShapeInfo(pin.kind);
            return (
              <button
                key={pin.id}
                type="button"
                className="book-bar-pin"
                title={pin.title || info.label}
                style={{
                  left: `${pin.leftPct}%`,
                  bottom: pin.row * 17 + 2,
                }}
                onClick={() => onPinClick?.(pin.id)}
              >
                <svg viewBox="0 0 100 100" width={15} height={15}>
                  <path
                    d={info.path}
                    fill={info.pinColor}
                    stroke="var(--m3-surface)"
                    strokeWidth={8}
                    paintOrder="stroke"
                  />
                </svg>
              </button>
            );
          })}
        </div>
      )}

      <div className="book-bar-track" style={{ height }}>
        {segments.map((seg) => {
          const isCurrent = segments.length > 1 && seg.index === currentChapterIndex;
          const fill = seg.weight > 0
            ? Math.max(0, Math.min(1, (safeProgress - seg.start) / seg.weight))
            : 0;
          const segH = isCurrent ? height : Math.max(5, Math.round(height / 2));
          return (
            <button
              key={seg.index}
              type="button"
              className={`book-bar-seg ${isCurrent ? "is-current" : ""}`}
              style={{
                flexGrow: seg.weight,
                height: segH,
              }}
              title={chapters[seg.index]?.name ?? `Chapter ${seg.index + 1}`}
              onClick={() => onSegmentClick?.(seg.index)}
            >
              <span
                className="book-bar-seg-fill"
                style={{ width: `${fill * 100}%` }}
              />
            </button>
          );
        })}

        {showPositionMarker && (
          <span
            className="book-bar-marker"
            style={{
              left: `clamp(8px, ${safeProgress * 100}%, calc(100% - 8px))`,
            }}
          />
        )}
      </div>
    </div>
  );
};
