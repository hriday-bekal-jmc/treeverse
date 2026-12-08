"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { adventDay, demoEvent, snowCoverage } from "@/lib/event";

const CORNERS = [
  { pos: "left-0 top-0", at: "0% 0%" },
  { pos: "right-0 top-0", at: "100% 0%" },
  { pos: "left-0 bottom-0", at: "0% 100%" },
  { pos: "right-0 bottom-0", at: "100% 100%" },
] as const;

/** Frost creeping in from the screen corners; thicker as Advent goes on. Pure CSS/SVG, painted once. */
export function Frost() {
  const id = useId().replace(/:/g, "");
  const reduce = useReducedMotion();
  const [amount, setAmount] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the date is client-only
    setAmount(snowCoverage(adventDay(new Date(), demoEvent.timezone)));
  }, []);
  if (amount === null) return null;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-10">
      <svg className="absolute size-0">
        {/* fine ice speckle + branching frost patches, as alpha in near-white; mask reaches 0 before the box edge */}
        <filter id={`${id}s`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" />
          <feColorMatrix values="0 0 0 0 0.9  0 0 0 0 0.95  0 0 0 0 1  3.2 0 0 0 -1.55" />
        </filter>
        <filter id={`${id}c`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="5" seed="9" />
          <feColorMatrix values="0 0 0 0 0.88  0 0 0 0 0.94  0 0 0 0 1  5 0 0 0 -2.3" />
        </filter>
      </svg>
      {CORNERS.map((c, i) => (
        <motion.div
          key={c.at}
          className={`absolute ${c.pos} size-[min(52vmin,30rem)]`}
          style={{
            transformOrigin: c.at,
            maskImage: `radial-gradient(circle at ${c.at}, #000 0%, rgb(0 0 0 / 0.45) 20%, transparent 46%)`,
            WebkitMaskImage: `radial-gradient(circle at ${c.at}, #000 0%, rgb(0 0 0 / 0.45) 20%, transparent 46%)`,
          }}
          initial={reduce ? false : { opacity: 0, scale: 0.75 }}
          animate={{ opacity: 0.12 + 0.3 * amount, scale: 1 }}
          transition={{ duration: 5, ease: [0.16, 1, 0.3, 1], delay: 1 + i * 0.25 }}
        >
          <svg className="size-full" style={{ transform: `scale(${i % 2 ? -1 : 1}, ${i > 1 ? -1 : 1})` }}>
            <rect width="100%" height="100%" filter={`url(#${id}c)`} />
            <rect width="100%" height="100%" filter={`url(#${id}s)`} opacity="0.7" />
          </svg>
        </motion.div>
      ))}
    </div>
  );
}
