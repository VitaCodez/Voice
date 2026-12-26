import React, { useEffect, useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { VoiceEngine, formatTime } from "../bend/engine";
import type { JumpBackState, M3Palette } from "../types";

interface WavySeekBarProps {
  playedMs: number;
  durationMs: number;
  playing: boolean;
  speed?: number;
  palette: M3Palette;
  onSeek: (targetLocalMs: number) => void;
  jumpBack?: JumpBackState | null;
  onJumpBack?: () => void;
  compact?: boolean;
  showTimeRow?: boolean;
}

/**
 * Faithful port of Voice's WavySeekBar (SeekSection.kt + ProgressWave.kt):
 * - Animated sine wave on played track when playing (sampled via Bend's parallel wave generator)
 * - Smoothly flattens when paused or scrubbing
 * - Rounded vertical pill thumb that grows taller & thinner during drag + floating time bubble
 * - Clickable remaining/length toggle + signature Jump-Back pill ("Back to MM:SS")
 */
export const WavySeekBar: React.FC<WavySeekBarProps> = ({
  playedMs,
  durationMs,
  playing,
  speed = 1.0,
  palette,
  onSeek,
  jumpBack,
  onJumpBack,
  compact = false,
  showTimeRow = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const [showLength, setShowLength] = useState(false);

  const safeDur = Math.max(1, durationMs);
  const liveFraction = Math.max(0, Math.min(1, playedMs / safeDur));
  const shownFraction = dragFraction ?? liveFraction;
  const shownMs = Math.round(shownFraction * safeDur);
  const dragging = dragFraction !== null;

  const stateRef = useRef({
    fraction: shownFraction,
    playing,
    dragging,
    palette,
    compact,
  });
  stateRef.current = { fraction: shownFraction, playing, dragging, palette, compact };

  const ampRef = useRef(playing ? 1 : 0);
  const phaseRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = stateRef.current;

      const targetAmp = st.playing && !st.dragging ? 1 : 0;
      ampRef.current += (targetAmp - ampRef.current) * Math.min(1, dt * 6.5);
      if (st.playing && !st.dragging) {
        // ProgressWave.WavesPerSecond = 0.2 -> 0.4 * pi rad/s (gently lively on desktop)
        phaseRef.current += dt * Math.PI * 2 * 0.45;
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w > 0 && h > 0) {
        const bw = Math.round(w * dpr);
        const bh = Math.round(h * dpr);
        if (canvas.width !== bw || canvas.height !== bh) {
          canvas.width = bw;
          canvas.height = bh;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const inset = st.compact ? 8 : 12;
        const strokeW = st.compact ? 4 : 5;
        const thumbW = st.dragging ? 3 : st.compact ? 4 : 5;
        const thumbH = st.dragging ? (st.compact ? 22 : 36) : st.compact ? 18 : 26;
        const gap = st.compact ? 4 : 5;
        const centerY = h / 2;
        const end = w - inset;
        const span = Math.max(1, end - inset);
        const thumbX = inset + span * st.fraction;

        const activeEnd = thumbX - thumbW / 2 - gap;
        if (activeEnd > inset) {
          const maxAmp = (st.compact ? 2.4 : 3.4) * ampRef.current;
          const activeLen = activeEnd - inset;
          const pts = VoiceEngine.generateWavePointsParallel(
            phaseRef.current,
            maxAmp,
            st.compact ? 32 : 42,
            activeLen,
          );
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const x = inset + pts[i].x;
            const y = centerY + pts[i].dy;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = st.palette.primary;
          ctx.lineWidth = strokeW;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.stroke();
        }

        const inactiveStart = thumbX + thumbW / 2 + gap;
        if (inactiveStart < end) {
          ctx.beginPath();
          ctx.moveTo(inactiveStart, centerY);
          ctx.lineTo(end, centerY);
          ctx.strokeStyle = st.palette.secondaryContainer;
          ctx.lineWidth = strokeW;
          ctx.lineCap = "round";
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(end, centerY, 1.8, 0, Math.PI * 2);
          ctx.fillStyle = st.palette.primary;
          ctx.fill();
        }

        // Rounded vertical thumb pill
        const tx = thumbX - thumbW / 2;
        const ty = centerY - thumbH / 2;
        const r = thumbW / 2;
        ctx.fillStyle = st.palette.primary;
        ctx.beginPath();
        ctx.roundRect(tx, ty, thumbW, thumbH, r);
        ctx.fill();
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const fractionFromClientX = (clientX: number) => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const inset = compact ? 8 : 12;
    return Math.max(0, Math.min(1, (clientX - rect.left - inset) / Math.max(1, rect.width - inset * 2)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const f = fractionFromClientX(e.clientX);
    setDragFraction(f);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragFraction === null) return;
    setDragFraction(fractionFromClientX(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragFraction === null) return;
    const f = fractionFromClientX(e.clientX);
    setDragFraction(null);
    onSeek(Math.round(f * safeDur));
  };

  const remainingMs = VoiceEngine.remainingAtSpeed(shownMs, safeDur, speed);
  const speedChanged = Math.abs(speed - 1) > 0.01;
  const rightText = showLength
    ? formatTime(safeDur, safeDur)
    : `−${formatTime(remainingMs, safeDur)}${speedChanged && !compact ? ` · ${speed.toFixed(2).replace(/0$/, "")}×` : ""}`;

  return (
    <div className={`wavy-seek-wrap ${compact ? "is-compact" : ""}`}>
      <div
        ref={wrapRef}
        className="wavy-seek-hit"
        style={{ height: compact ? 26 : 44 }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragFraction(null)}
        role="slider"
        aria-label="Playback position"
        aria-valuemin={0}
        aria-valuemax={safeDur}
        aria-valuenow={shownMs}
        tabIndex={0}
      >
        {dragging && !compact && (
          <div
            className="wavy-seek-bubble"
            style={{
              left: `clamp(28px, ${shownFraction * 100}%, calc(100% - 28px))`,
            }}
          >
            {formatTime(shownMs, safeDur)}
          </div>
        )}
        <canvas ref={canvasRef} className="wavy-seek-canvas" />
      </div>

      {showTimeRow && (
        <div className="wavy-seek-times">
          <span className={`tnum ${dragging ? "is-dragging" : ""}`}>
            {formatTime(shownMs, safeDur)}
          </span>
          {jumpBack && onJumpBack && (
            <button
              type="button"
              className="jump-back-pill"
              onClick={onJumpBack}
              title="Jump back to previous position"
            >
              <Undo2 size={13} strokeWidth={2.4} />
              <span>Back to {jumpBack.label}</span>
            </button>
          )}
          <button
            type="button"
            className="wavy-seek-right tnum"
            onClick={() => setShowLength((v) => !v)}
            title="Toggle remaining time / total length"
          >
            {rightText}
          </button>
        </div>
      )}
    </div>
  );
};
