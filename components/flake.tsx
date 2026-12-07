"use client";

import { motion, useReducedMotion } from "motion/react";
import { useMemo } from "react";
import { armPoint, buildFlake } from "@/features/tree/snowflake";

// Node and browser trig can differ in the last bit; round so SSR and hydration agree.
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** SVG twin of the 3D paper snowflake. Same seed => same flake everywhere. `draw` animates the cut lines in. */
export function Flake({ seed, className = "", draw = false, title }: { seed: number; className?: string; draw?: boolean; title?: string }) {
  const reduce = useReducedMotion();
  const f = useMemo(() => buildFlake(seed), [seed]);
  const hub = Array.from({ length: 6 }, (_, k) => armPoint(0, f.hub, k).map(r4).join(",")).join(" ");
  const animate = draw && !reduce;
  return (
    <svg viewBox="-1.12 -1.12 2.24 2.24" className={className} role={title ? "img" : undefined} aria-label={title} aria-hidden={!title}>
      <g stroke="currentColor" strokeLinecap="round" fill="none">
        {Array.from({ length: 6 }, (_, k) =>
          f.segs.map((g, i) => {
            const [x1, y1] = armPoint(g.x1, -g.y1, k);
            const [x2, y2] = armPoint(g.x2, -g.y2, k);
            return (
              <motion.line
                key={`${seed}-${k}-${i}`}
                x1={r4(x1)}
                y1={r4(y1)}
                x2={r4(x2)}
                y2={r4(y2)}
                strokeWidth={r4(g.w)}
                initial={animate ? { pathLength: 0, opacity: 0 } : false}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay: i * 0.05 + k * 0.03 }}
              />
            );
          }),
        )}
      </g>
      <polygon points={hub} fill="currentColor" />
    </svg>
  );
}
