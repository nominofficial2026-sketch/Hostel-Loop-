"use client";

import { useEffect, useRef } from "react";

const BLUE = "#0400ff";
const GRID = "#0000a0";
const FPS = 30;
const MOVE_MS = 1200;
/** Where the lower edge sits, as a share of the screen height. Past the ends so waves and drips clear it. */
const FULL = 1.25;
const ABOVE = -0.3;

export type CurtainLevel = "above" | "full" | "rest";

/**
 * The phone's lower edge: a smooth uneven drape, lowest left of the middle and sweeping up on the
 * right. Heights at even steps across the screen, as shares of the `between` gap.
 */
const DRAPE = [0, 0.15, 0.49, 0.65, 0.52, 0.45, 0.34, -0.1, -0.6];
function drape(u: number) {
  const f = Math.min(Math.max(u, 0), 1) * (DRAPE.length - 1);
  const i = Math.min(Math.floor(f), DRAPE.length - 2);
  const at = (k: number) => DRAPE[Math.min(Math.max(k, 0), DRAPE.length - 1)];
  const [a, b, c, d, t] = [at(i - 1), at(i), at(i + 1), at(i + 2), f - i];
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); // Catmull-Rom
}

/**
 * The blue blob as a curtain hanging from the top of the screen. It pours down over the logo when
 * the app opens, lifts to show sign-in, and pours down again after a correct PIN. On phones
 * (`between` given) it has the smooth drape above and comes to rest behind HOSTEL LOOP (`rest`);
 * on tablet and desktop it has a pixel edge with two drips and leaves (`above`).
 */
export function BlobCurtain({ level, between, onFull, className }: { level: CurtainLevel; /** px from the top */ between?: { top: number; bottom: number }; onFull?: () => void; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const props = useRef({ level, between, onFull });
  useEffect(() => {
    props.current = { level, between, onFull };
  }, [level, between, onFull]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let cell = 10;
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      cell = w < 640 ? 10 : 14; // the same cells as BlobOcean on wide screens
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(canvas);

    const target = () => {
      const { level: l, between: gap } = props.current;
      if (l === "full") return FULL;
      if (l === "above") return ABOVE;
      return gap && h ? (gap.top + (gap.bottom - gap.top) * 0.3) / h : 0.36;
    };
    let edge = ABOVE;
    let goal = edge;
    let from = edge;
    let startedAt = 0;
    let raf = 0;
    let last = 0;
    const t0 = performance.now();

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      if (edge <= ABOVE) return;
      ctx.fillStyle = BLUE;
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      const gap = props.current.between;
      if (gap) {
        const room = gap.bottom - gap.top;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let x = 0; x <= w + 4; x += 4) {
          const u = x / w;
          ctx.lineTo(x, h * edge + room * (drape(u) + 0.05 * Math.sin(u * 5 + t * 0.7) + 0.03 * Math.sin(u * 9 - t * 0.5)));
        }
        ctx.lineTo(w + 4, 0);
        ctx.closePath();
        ctx.fill();
        ctx.clip();
        ctx.beginPath();
        const low = Math.min(h, h * edge + room);
        for (let x = 0; x < w; x += cell) ctx.rect(x + 0.5, -1, cell - 1, low + 2);
        for (let y = 0; y < low; y += cell) ctx.rect(-1, y + 0.5, w + 2, cell - 1);
        ctx.stroke();
        ctx.restore();
        return;
      }
      ctx.beginPath();
      const drips = [
        { x: w * 0.8, y: h * (edge + 0.105 + Math.sin(t * 0.5) * 0.012), r: Math.min(w, h) * (0.052 + Math.sin(t * 0.7) * 0.008) },
        { x: w * 0.13, y: h * (edge + 0.075 + Math.cos(t * 0.4) * 0.01), r: Math.min(w, h) * (0.034 + Math.cos(t * 0.6) * 0.006) },
      ];
      for (let x = 0; x < w; x += cell) {
        const u = (x + cell / 2) / w;
        const y1 = h * (edge + 0.055 * Math.sin(u * 5.6 + 0.5 + t * 0.35) + 0.026 * Math.sin(u * 12.5 + 2 + t * 0.5));
        for (let y = 0; y < h; y += cell) {
          const cy = y + cell / 2;
          const cx = x + cell / 2;
          if (cy >= y1 && !drips.some((d) => (cx - d.x) ** 2 + (cy - d.y) ** 2 < d.r * d.r)) continue;
          ctx.fillRect(x, y, cell, cell);
          ctx.rect(x + 0.5, y + 0.5, cell - 1, cell - 1);
        }
      }
      ctx.stroke();
    };

    const tick = (now: number) => {
      const next = target();
      if (next !== goal) {
        goal = next;
        from = edge;
        startedAt = now;
      }
      const moving = edge !== goal;
      if (moving) {
        const p = reduce ? 1 : Math.min(1, (now - startedAt) / MOVE_MS);
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        edge = p >= 1 ? goal : from + (goal - from) * eased;
        if (p >= 1 && goal === FULL) props.current.onFull?.();
      }
      if (moving || now - last > 1000 / FPS) {
        last = now;
        draw(reduce ? 0 : (now - t0) / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div className={className} aria-hidden="true">
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}
