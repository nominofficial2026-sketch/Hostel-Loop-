"use client";

import { useEffect, useRef } from "react";

/** Colours of the Swishy "Text + blob" look: electric blue cells with a deep-blue grid line. */
const BLUE = "#0400ff";
const GRID = "#0000a0";
const CELL = 14; // px — small pixels
const FPS = 30;

type Ball = { ax: number; ay: number; fx: number; fy: number; px: number; py: number; ox: number; oy: number; r: number; /** breathing: speed, phase, depth */ fr: number; pr: number; amp: number };

/**
 * A few blue pixel patches (2–4, random each visit) drifting over the page, in the style of the
 * Swishy "Text + blob" scene — drawn on one canvas so it stays light on tablets.
 *
 * Each patch is two or three metaballs close together, so its outline is organic rather than a
 * circle. A grid cell lights up when the summed field of all balls reaches 1 (the classic
 * metaball threshold), giving the pixel edge.
 */
export function BlobField({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    window.addEventListener("resize", size);

    // 2–4 patches at random spots; each patch = 2–3 balls clustered together.
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const balls: Ball[] = [];
    const minDim = Math.min(window.innerWidth, window.innerHeight);
    /** One patch = a cluster of balls; `spread` scatters them so the outline is irregular. */
    const patch = (cx: number, cy: number, base: number, parts: number, spread: number, reach: number) => {
      for (let i = 0; i < parts; i++) {
        balls.push({
          ax: cx + rand(-spread, spread),
          ay: cy + rand(-spread, spread) * (w > h ? 1.4 : 0.8),
          fx: rand(0.04, 0.09), // drift speed (rad/s)
          fy: rand(0.035, 0.08),
          px: rand(0, Math.PI * 2),
          py: rand(0, Math.PI * 2),
          ox: rand(0.4, 1) * reach, // drift reach (fraction of the screen)
          oy: rand(0.4, 1) * reach,
          r: base * rand(0.55, 1),
          fr: rand(0.12, 0.3),
          pr: rand(0, Math.PI * 2),
          amp: rand(0.1, 0.24),
        });
      }
    };
    // One big, irregular shape in the bottom-right corner (running off the edge); kept small enough
    // to stay clear of the tagline. The patch at the top belongs to the phone (BlobCurtain) only.
    patch(rand(1, 1.04), rand(0.98, 1.04), minDim * rand(0.11, 0.135), 5, 0.05, 0.012);
    // …and two small accents: one beside the HOSTEL LOOP wordmark, one beside the card,
    // on random sides, each a random small size.
    const wordSide = Math.random() < 0.5;
    patch(wordSide ? rand(0.12, 0.17) : rand(0.83, 0.88), rand(0.13, 0.2), minDim * rand(0.025, 0.045), 2, 0.012, 0.015);
    patch(wordSide ? rand(0.69, 0.74) : rand(0.26, 0.31), rand(0.55, 0.7), minDim * rand(0.03, 0.05), 2, 0.012, 0.015);
    // …plus two more small ones and one medium one in the open side areas, each 3–4 balls so the
    // outline is irregular rather than round.
    patch(rand(0.04, 0.12), rand(0.55, 0.75), minDim * rand(0.035, 0.05), 3, 0.022, 0.02);
    patch(rand(0.88, 0.96), rand(0.3, 0.45), minDim * rand(0.035, 0.05), 3, 0.022, 0.02);
    const mediumLeft = Math.random() < 0.5;
    patch(mediumLeft ? rand(0.06, 0.16) : rand(0.84, 0.94), mediumLeft ? rand(0.36, 0.48) : rand(0.6, 0.72), minDim * rand(0.07, 0.09), 4, 0.035, 0.025);

    let raf = 0;
    let last = 0;
    const t0 = performance.now();
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const pts = balls.map((b) => {
        const x = (b.ax + Math.sin(t * b.fx + b.px) * b.ox) * w;
        const y = (b.ay + Math.cos(t * b.fy + b.py) * b.oy) * h;
        // Each ball breathes on its own rhythm, so every shape keeps changing size and outline.
        const r = b.r * (1 + Math.sin(t * b.fr + b.pr) * b.amp);
        return { x, y, r2: r * r };
      });
      const cols = Math.ceil(w / CELL);
      const rows = Math.ceil(h / CELL);
      ctx.fillStyle = BLUE;
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = 0; y < rows; y++) {
        const cy = (y + 0.5) * CELL;
        for (let x = 0; x < cols; x++) {
          const cx = (x + 0.5) * CELL;
          let sum = 0;
          for (const p of pts) {
            const dx = cx - p.x;
            const dy = cy - p.y;
            sum += p.r2 / (dx * dx + dy * dy + 1);
            if (sum >= 1) break;
          }
          if (sum >= 1) {
            ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
            ctx.rect(x * CELL + 0.5, y * CELL + 0.5, CELL - 1, CELL - 1);
          }
        }
      }
      ctx.stroke();
    };

    const tick = (now: number) => {
      if (now - last > 1000 / FPS) {
        last = now;
        draw(reduce ? 0 : (now - t0) / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
    };
  }, []);

  return (
    <div className={className} aria-hidden="true">
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}
