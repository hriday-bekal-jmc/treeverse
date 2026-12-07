"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { useViewer } from "@/stores/viewer";
import type { SceneMode } from "@/features/tree/Scene";
import { Flake } from "./flake";
import { seedFromText } from "@/features/tree/snowflake";

export const TEAM_SEED = seedFromText("Team Snowflake");

const Scene = dynamic(() => import("@/features/tree/Scene"), { ssr: false });

/** Pure-CSS poster: paints instantly, before any JS or 3D asset (spec §4.3 step 1). */
export function Poster({ shifted = false }: { shifted?: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden bg-night">
      <div
        className={`absolute top-[54%] h-[78vmin] w-[58vmin] -translate-x-1/2 -translate-y-1/2 ${shifted ? "left-1/2 md:left-[67%]" : "left-1/2"}`}
      >
        <div className="absolute inset-[-30%] rounded-full bg-[radial-gradient(closest-side,rgb(120_170_255/0.25),transparent)] blur-2xl" />
        <div
          className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_70%,#1b3f3a,#071a1c_55%,transparent_75%)] opacity-90"
          style={{ clipPath: "polygon(50% 0, 92% 88%, 8% 88%)", filter: "blur(6px)" }}
        />
        <div className="absolute left-1/2 top-[-6%] size-12 -translate-x-1/2 text-snow drop-shadow-[0_0_18px_rgb(214_236_255/0.9)]">
          <Flake seed={TEAM_SEED} className="size-full" />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-night to-transparent" />
    </div>
  );
}

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-[1.35rem] leading-none tracking-tight text-snow">
      <Flake seed={TEAM_SEED} className="size-5 text-ice drop-shadow-[0_0_8px_rgb(191_224_255/0.8)]" />
      TreeVerse
    </span>
  );
}

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Fixed 3D stage. Poster first; scene fades in once the first frame is up. */
export function Stage({ mode, fallback }: { mode: SceneMode; fallback?: ReactNode }) {
  const [gl, setGl] = useState<"checking" | "ok" | "none">("checking");
  const ready = useViewer((s) => s.ready);
  const lost = useViewer((s) => s.contextLost);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot capability probe, browser-only
    setGl(hasWebGL() ? "ok" : "none");
    return () => useViewer.getState().set({ ready: false });
  }, []);

  return (
    <div className="fixed inset-0">
      <Poster shifted={mode === "hero"} />
      {gl === "ok" && !lost && (
        <div className={`absolute inset-0 transition-opacity duration-[1600ms] ease-out ${ready ? "opacity-100" : "opacity-0"}`}>
          <Scene mode={mode} />
        </div>
      )}
      {(gl === "none" || lost) && fallback}
      {lost && mode === "explore" && (
        <div role="alert" className="glass absolute left-1/2 top-24 z-20 w-[min(92vw,26rem)] -translate-x-1/2 rounded-2xl p-5 text-sm">
          <p className="font-medium">The 3D view stopped (graphics memory was reclaimed).</p>
          <p className="mt-1 text-snow-dim">Reload to bring it back, or keep using the branch list.</p>
          <button onClick={() => location.reload()} className="mt-4 h-11 rounded-full bg-snow px-5 font-medium text-night">
            Reload 3D view
          </button>
        </div>
      )}
    </div>
  );
}
