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
 * The blue pixel blob as a curtain hanging from the top of the screen, with a slow wavy lower
 * edge and two drips. It pours down over the logo when the app opens, lifts to show sign-in,
 * and pours down again after a correct PIN. On phones it comes to rest behind HOSTEL LOOP
 * (`rest`, inside the `between` gap); on tablet and desktop it leaves (`above`).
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
      cell = w < 640 ? 10 : 14; // the same cells as BlobField on wide screens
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
      return gap && h ? (gap.top + gap.bottom) / 2 / h : 0.36;
    };
    /** At rest the waves are only as tall as the gap allows; on the move they are at full height. */
    const waves = (edge: number) => {
      const gap = props.current.between;
      if (!gap || !h || props.current.level !== "rest") return 1;
      const calm = Math.min(1, Math.max(0.15, (gap.bottom - gap.top - cell * 2) / 2 / h / 0.081));
      const near = Math.max(0, 1 - Math.abs(edge - target()) / 0.4);
      return 1 + (calm - 1) * near;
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
      ctx.beginPath();
      const amp = waves(edge);
      const drips = [
        { x: w * 0.8, y: h * (edge + (0.105 + Math.sin(t * 0.5) * 0.012) * amp), r: Math.min(w, h) * (0.052 + Math.sin(t * 0.7) * 0.008) },
        { x: w * 0.13, y: h * (edge + (0.075 + Math.cos(t * 0.4) * 0.01) * amp), r: Math.min(w, h) * (0.034 + Math.cos(t * 0.6) * 0.006) },
      ];
      for (let x = 0; x < w; x += cell) {
        const u = (x + cell / 2) / w;
        const y1 = h * (edge + amp * (0.055 * Math.sin(u * 5.6 + 0.5 + t * 0.35) + 0.026 * Math.sin(u * 12.5 + 2 + t * 0.5)));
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
