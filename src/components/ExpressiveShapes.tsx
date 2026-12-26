import React, { useEffect, useRef, useState } from "react";
import { Bookmark, Pause, Play, Quote, RotateCcw } from "lucide-react";
import type { BookmarkKind } from "../types";

// Generates a smooth organic N-lobed scalloped "Cookie" / "SoftBurst" polygon SVG path
// centered at (50, 50) in a 0..100 viewBox.
export function buildCookiePath(
  lobes: number,
  outerR: number,
  innerR: number,
  steps = 180,
): string {
  const pts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const wave = 0.5 + 0.5 * Math.cos(theta * lobes);
    const r = innerR + (outerR - innerR) * Math.pow(wave, 0.78);
    const x = 50 + r * Math.cos(theta);
    const y = 50 + r * Math.sin(theta);
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(" ") + " Z";
}

// Generates a superellipse / rounded square SVG path (morph target for Cookie9Sided -> Square)
// parameterized by t in [0, 1]: t = 0 -> Cookie9Sided, t = 1 -> Rounded Squircle Square.
export function buildMorphCookieSquarePath(t: number, steps = 144): string {
  const clamped = Math.max(0, Math.min(1, t));
  const pts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    // Cookie9Sided radius
    const wave = 0.5 + 0.5 * Math.cos(theta * 9);
    const rCookie = 41.2 + (48.5 - 41.2) * Math.pow(wave, 0.75);
    // Rounded Square (superellipse n = 4.6) radius
    const sqR = 45.0 / Math.pow(Math.pow(Math.abs(cosT), 4.6) + Math.pow(Math.abs(sinT), 4.6), 1 / 4.6);
    const r = rCookie + (sqR - rCookie) * clamped;
    const x = 50 + r * cosT;
    const y = 50 + r * sinT;
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(" ") + " Z";
}

export const PATH_COOKIE_9 = buildCookiePath(9, 48.5, 41.2, 160);
export const PATH_COOKIE_12 = buildCookiePath(12, 48.5, 42.8, 160);
export const PATH_COOKIE_6 = buildCookiePath(6, 48.5, 41.5, 144);
export const PATH_SOFT_BURST = buildCookiePath(10, 49.0, 38.0, 160);
export const PATH_CLOVER_4 = buildCookiePath(4, 48.5, 36.2, 144);
export const PATH_FLOWER = buildCookiePath(8, 48.5, 37.5, 160);
export const PATH_HEART =
  "M50 86 C47 83 14 60 14 35 C14 21 25 12 37 12 C44 12 48 16 50 21 C52 16 56 12 63 12 C75 12 86 21 86 35 C86 60 53 83 50 86 Z";

export interface PlayButtonProps {
  playing: boolean;
  onClick: (e: React.MouseEvent) => void;
  size?: number;
  className?: string;
  title?: string;
}

/**
 * Faithful recreation of Voice's Material 3 Expressive PlayButton.kt:
 * - Morphs smoothly between Cookie9Sided (paused) and Rounded Square (playing)
 * - Spins 90deg with spring physics on click while counter-rotating the icon
 * - Scales down smoothly on press
 */
export const PlayButton: React.FC<PlayButtonProps> = ({
  playing,
  onClick,
  size = 104,
  className = "",
  title,
}) => {
  const [morphT, setMorphT] = useState(playing ? 1 : 0);
  const [turns, setTurns] = useState(0);
  const [pressed, setPressed] = useState(false);
  const morphRef = useRef(playing ? 1 : 0);
  const velRef = useRef(0);

  useEffect(() => {
    const target = playing ? 1 : 0;
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const stiffness = 210;
      const damping = 18;
      const force = (target - morphRef.current) * stiffness;
      velRef.current = (velRef.current + force * dt) * Math.exp(-damping * dt);
      morphRef.current += velRef.current * dt;

      if (Math.abs(target - morphRef.current) < 0.002 && Math.abs(velRef.current) < 0.002) {
        morphRef.current = target;
        velRef.current = 0;
        setMorphT(target);
        return;
      }
      setMorphT(Math.max(-0.08, Math.min(1.08, morphRef.current)));
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const path = buildMorphCookieSquarePath(Math.max(0, Math.min(1, morphT)));
  const iconSize = Math.round(size * 0.38);
  const rotation = turns * 90;

  return (
    <button
      type="button"
      className={`voice-play-btn ${className}`}
      title={title ?? (playing ? "Pause (Space)" : "Play (Space)")}
      aria-label={playing ? "Pause" : "Play"}
      style={{
        width: size,
        height: size,
        transform: `scale(${pressed ? 0.87 : 1})`,
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onClick={(e) => {
        setTurns((t) => t + 1);
        onClick(e);
      }}
    >
      <svg
        viewBox="0 0 100 100"
        className="voice-play-shape"
        style={{
          transform: `rotate(${rotation}deg)`,
        }}
      >
        <path d={path} fill="var(--m3-primary)" />
      </svg>
      <span className="voice-play-icon" style={{ color: "var(--m3-on-primary)" }}>
        {playing ? (
          <Pause size={iconSize} fill="currentColor" strokeWidth={0} />
        ) : (
          <Play
            size={iconSize}
            fill="currentColor"
            strokeWidth={0}
            style={{ marginLeft: Math.max(2, Math.round(size * 0.04)) }}
          />
        )}
      </span>
    </button>
  );
};

export const ShapedIcon: React.FC<{
  shapePath: string;
  size?: number;
  containerColor?: string;
  contentColor?: string;
  children?: React.ReactNode;
}> = ({
  shapePath,
  size = 42,
  containerColor = "var(--m3-primary)",
  contentColor = "var(--m3-on-primary)",
  children,
}) => (
  <div
    className="shaped-icon"
    style={{ width: size, height: size, color: contentColor }}
  >
    <svg viewBox="0 0 100 100" className="shaped-icon-bg">
      <path d={shapePath} fill={containerColor} />
    </svg>
    <div className="shaped-icon-fg">{children}</div>
  </div>
);

export function bookmarkShapeInfo(kind: BookmarkKind): {
  path: string;
  container: string;
  content: string;
  pinColor: string;
  label: string;
} {
  switch (kind) {
    case "Note":
      return {
        path: PATH_CLOVER_4,
        container: "var(--m3-primary-container)",
        content: "var(--m3-on-primary-container)",
        pinColor: "var(--m3-primary)",
        label: "Notes",
      };
    case "Favorite":
      return {
        path: PATH_HEART,
        container: "var(--m3-tertiary-container)",
        content: "var(--m3-on-tertiary-container)",
        pinColor: "var(--m3-tertiary)",
        label: "Favorites",
      };
    case "Quote":
      return {
        path: PATH_COOKIE_6,
        container: "var(--m3-secondary-container)",
        content: "var(--m3-on-secondary-container)",
        pinColor: "var(--m3-secondary)",
        label: "Quotes",
      };
    case "Revisit":
      return {
        path: PATH_SOFT_BURST,
        container: "var(--m3-primary)",
        content: "var(--m3-on-primary)",
        pinColor: "var(--m3-primary)",
        label: "Revisit",
      };
  }
}

export const BookmarkBadge: React.FC<{ kind: BookmarkKind; size?: number }> = ({
  kind,
  size = 42,
}) => {
  const info = bookmarkShapeInfo(kind);
  const iconSz = Math.round(size * 0.44);
  return (
    <ShapedIcon
      shapePath={info.path}
      size={size}
      containerColor={info.container}
      contentColor={info.content}
    >
      {kind === "Note" && <Bookmark size={iconSz} strokeWidth={2.2} />}
      {kind === "Favorite" && null}
      {kind === "Quote" && <Quote size={iconSz} strokeWidth={2.4} />}
      {kind === "Revisit" && <RotateCcw size={iconSz} strokeWidth={2.2} />}
    </ShapedIcon>
  );
};

export const NowPlayingBars: React.FC<{
  playing: boolean;
  level?: number;
  color?: string;
}> = ({ playing, level = 0.5, color = "var(--m3-on-primary)" }) => {
  const boost = playing ? 0.55 + Math.min(0.65, level * 0.9) : 0.35;
  return (
    <span
      className={`now-playing-bars ${playing ? "is-playing" : ""}`}
      style={{ color, ["--np-boost" as string]: boost }}
    >
      <span />
      <span />
      <span />
    </span>
  );
};
