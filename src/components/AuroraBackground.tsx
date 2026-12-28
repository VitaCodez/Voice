import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { VoiceEngine } from "../core/engine";
import type { M3Palette } from "../types";

interface AuroraBackgroundProps {
  palette: M3Palette;
  dark: boolean;
  pureBlack: boolean;
  running: boolean;
  showStars: boolean;
  className?: string;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

/**
 * Faithful port of Voice's AuroraBackground.kt:
 * - 3 slowly drifting radial gradient blobs (primaryContainer, tertiaryContainer, secondaryContainer)
 * - 36 deterministic 4-point twinkling sparkle stars (`VoiceEngine.generateAuroraStars()`),
 *   smoothly fading in when Sleep Timer is active.
 */
export const AuroraBackground: React.FC<AuroraBackgroundProps> = ({
  palette,
  dark,
  pureBlack,
  running,
  showStars,
  className = "",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stars = useMemo(() => VoiceEngine.generateAuroraStars(), []);
  const timeRef = useRef(0);
  const starAlphaRef = useRef(showStars ? 1 : 0);
  const propsRef = useRef({ palette, dark, pureBlack, running, showStars });
  propsRef.current = { palette, dark, pureBlack, running, showStars };
  const drawNowRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();

    const drawSparkle = (cx: number, cy: number, s: number, color: string, alpha: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.beginPath();
      ctx.moveTo(0, -1);
      ctx.quadraticCurveTo(0, 0, 1, 0);
      ctx.quadraticCurveTo(0, 0, 0, 1);
      ctx.quadraticCurveTo(0, 0, -1, 0);
      ctx.quadraticCurveTo(0, 0, 0, -1);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.fill();
      ctx.restore();
    };

    const drawBlob = (cx: number, cy: number, radius: number, hex: string, alpha: number) => {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      grad.addColorStop(0, hexToRgba(hex, alpha));
      grad.addColorStop(1, hexToRgba(hex, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    };

    const paintFrame = (dt: number) => {
      const p = propsRef.current;

      if (p.running || p.showStars) {
        timeRef.current += dt;
      }

      const targetStar = p.showStars ? 1 : 0;
      starAlphaRef.current += (targetStar - starAlphaRef.current) * Math.min(1, dt * 2.5);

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

        ctx.fillStyle = p.palette.surface;
        ctx.fillRect(0, 0, w, h);

        const t = timeRef.current;
        const radius = Math.max(w, h) * 0.72;
        const strength = p.dark ? 0.56 : 0.88;

        if (!p.pureBlack) {
          drawBlob(
            w * (0.25 + 0.2 * Math.sin(t * 0.21)),
            h * (0.18 + 0.1 * Math.cos(t * 0.17)),
            radius * (1 + 0.08 * Math.sin(t * 0.5)),
            p.palette.primaryContainer,
            strength,
          );
          drawBlob(
            w * (0.85 + 0.15 * Math.cos(t * 0.19 + 1)),
            h * (0.5 + 0.12 * Math.sin(t * 0.23)),
            radius * 0.85,
            p.palette.tertiaryContainer,
            strength * 0.8,
          );
          drawBlob(
            w * (0.2 + 0.25 * Math.sin(t * 0.13 + 2)),
            h * (0.95 + 0.06 * Math.cos(t * 0.29)),
            radius * (1 + 0.1 * Math.cos(t * 0.4)),
            p.palette.secondaryContainer,
            strength * 0.85,
          );
        }

        if (starAlphaRef.current > 0.01) {
          for (const star of stars) {
            const twinkle = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * star.speed + star.phase));
            drawSparkle(
              star.x * w,
              24 + star.size + star.y * Math.max(80, h - 24),
              star.size,
              p.palette.primary,
              starAlphaRef.current * twinkle,
            );
          }
        }
      }
    };

    drawNowRef.current = () => paintFrame(0);

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      paintFrame(dt);
      raf = requestAnimationFrame(render);
    };

    paintFrame(0);
    raf = requestAnimationFrame(render);
    return () => {
      drawNowRef.current = null;
      cancelAnimationFrame(raf);
    };
  }, [stars]);

  // Repaint canvas synchronously before browser paint whenever theme or palette flips
  useLayoutEffect(() => {
    drawNowRef.current?.();
  }, [palette, dark, pureBlack]);

  return (
    <canvas
      ref={canvasRef}
      className={`aurora-canvas ${className}`}
      style={{ backgroundColor: palette.surface }}
    />
  );
};
