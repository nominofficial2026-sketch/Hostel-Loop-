"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";

const N = 10;

/** Ten rounded blocks on an arc: how much of today's work is done. Blocks light up in turn. */
export function ArcGauge({ done, total, label, children }: { done: number; total: number; label: string; children: ReactNode }) {
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  // Never show "full" before everything is done, nor "empty" once something is.
  const lit = ratio >= 1 ? N : ratio > 0 ? Math.min(N - 1, Math.max(1, Math.round(ratio * N))) : 0;
  return (
    <div className="relative mx-auto w-full max-w-[340px] md:max-w-[400px]" role="img" aria-label={label}>
      <svg viewBox="0 0 320 192" className="w-full" aria-hidden="true">
        {Array.from({ length: N }, (_, i) => (
          <g key={i} transform={`translate(160 168) rotate(${-90 + i * 20}) translate(0 -128)`}>
            <motion.rect
              x={-20}
              y={-22}
              width={40}
              height={44}
              rx={12}
              fill={i < lit ? "var(--brand)" : "var(--gauge-off)"}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.15 + i * 0.05, duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
            />
          </g>
        ))}
      </svg>
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center text-center">{children}</div>
    </div>
  );
}
