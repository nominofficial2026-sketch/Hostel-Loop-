"use client";

import { useEffect, useRef } from "react";
import { WATER_HIGH, WATER_LOW, Water } from "@/lib/client/water";
import { cn } from "@/lib/utils";

const BLUE = "#0400ff";
const GRID = "#0000a0";
const CELL = 14; // px, the same cells as BlobCurtain on wide screens

/** The furthest the water can sink, in px. Text on the ocean must sit this far below `surface`. */
export const OCEAN_REACH = WATER_LOW;
const HEADROOM = WATER_HIGH + 60; // room above the calm line for crests and drops

/**
 * The blue pixel blob as an ocean along the bottom of the page (tablet and desktop). The movement
 * is simulated water (`lib/client/water.ts`); a finger or the mouse stirs it. `surface` is the
 * calm water line, in px from the top of a page `height` px tall.
 */
export function BlobOcean({ surface, height, risen }: { surface: number; height: number; risen: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let water = new Water(0, CELL);

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = BLUE;
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < water.columns; i++) {
        const x = i * CELL;
        const y = Math.round(HEADROOM - water.height(i));
        ctx.fillRect(x, y, CELL, h - y);
        // The grid stands still while the water moves through it.
        ctx.rect(x + 0.5, y + 0.5, CELL - 1, h);
        for (let g = Math.ceil((y + 3) / CELL) * CELL; g < h; g += CELL) {
          ctx.moveTo(x, g + 0.5);
          ctx.lineTo(x + CELL, g + 0.5);
        }
      }
      for (const d of water.drops) ctx.fillRect(Math.round(d.x), Math.round(HEADROOM - d.y), 8, 8);
      ctx.stroke();
    };

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const columns = Math.ceil(w / CELL);
      if (columns !== water.columns) {
        water = new Water(columns, CELL);
        for (let i = 0; i < 80; i++) water.advance(0.1); // already moving when it comes into view
      }
      draw();
    };
    const ro = new ResizeObserver(size);
    ro.observe(canvas);

    const stir = (e: PointerEvent) => {
      const line = canvas.getBoundingClientRect().top + HEADROOM;
      if (Math.abs(e.clientY - line) > WATER_HIGH) return;
      if (e.type === "pointerdown") water.push(e.clientX, -260, 34);
      else water.push(e.clientX, Math.max(-24, Math.min(24, -e.movementY * 2 + Math.abs(e.movementX) * 0.5)), 30);
    };

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      water.advance((now - last) / 1000);
      last = now;
      draw();
      raf = requestAnimationFrame(tick);
    };
    if (!reduce) {
      raf = requestAnimationFrame(tick);
      window.addEventListener("pointermove", stir, { passive: true });
      window.addEventListener("pointerdown", stir, { passive: true });
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", stir);
      window.removeEventListener("pointerdown", stir);
    };
  }, []);

  return (
    <div
      className={cn("pointer-events-none absolute inset-x-0 bottom-0 z-0 transition-transform duration-[1200ms] ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none", risen ? "translate-y-0" : "translate-y-full")}
      style={{ height: Math.max(0, height - surface + HEADROOM) }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}
