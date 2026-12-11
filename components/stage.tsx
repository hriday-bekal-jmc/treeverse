"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { skipIntro, useViewer } from "@/stores/viewer";
import type { Boot, BootEvent, SceneMode } from "@/features/tree/Scene";
import { Flake } from "./flake";
import { seedFromText } from "@/features/tree/snowflake";
import { useT } from "@/lib/i18n";

export const TEAM_SEED = seedFromText("Team Snowflake");

const Scene = dynamic(() => import("@/features/tree/Scene"), { ssr: false });

/** Pure-CSS poster: paints instantly, before any JS or 3D asset (spec §4.3 step 1). */
export function Poster() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden bg-night">
      <div
        className="absolute left-1/2 top-[54%] h-[78vmin] w-[58vmin] -translate-x-1/2 -translate-y-1/2"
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
    const g = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    g?.getExtension("WEBGL_lose_context")?.loseContext(); // free it now; browsers cap live contexts (~16)
    return !!g;
  } catch {
    return false;
  }
}

const NO_BOOT: Boot = { created: false, files: [0, 0], frame: false, warm: false, town: false };
const BOOT_TIMEOUT = 15_000; // never hold people at the loading screen longer than this

/** Fixed 3D stage. Poster first, then a loading screen that waits for everything (code, models, compiled shaders,
 *  the town) so nothing pops in or stutters once it lifts; the entrance starts after it.
 *  Next keeps visited pages alive but hidden (React Activity): effects clean up on hide and re-run on show,
 *  while the canvas itself survives. So canvas state is per-stage (not global), and a hidden stage stops rendering. */
export function Stage({ mode, fallback }: { mode: SceneMode; fallback?: ReactNode }) {
  const [gl, setGl] = useState<"checking" | "ok" | "none">("checking");
  const [{ boot, progress }, setBoot] = useState({ boot: NO_BOOT, progress: 0 });
  const [timedOut, setTimedOut] = useState(false);
  const [lost, setLost] = useState(false);
  const [active, setActive] = useState(true);
  const reduce = useReducedMotion();
  const ready = (boot.frame && boot.warm && boot.town) || timedOut;
  const intro = mode === "explore" && gl === "ok" && !reduce && !lost;
  const onBoot = useCallback(
    (e: BootEvent) =>
      setBoot((s) => {
        const boot = { ...s.boot, ...e };
        // never goes backwards (the file count can grow while models are discovered)
        return { boot, progress: Math.max(s.progress, bootProgress(boot)) };
      }),
    [],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot capability probe, browser-only
    setGl(hasWebGL() ? "ok" : "none");
    const t = setTimeout(() => setTimedOut(true), BOOT_TIMEOUT);
    return () => clearTimeout(t);
  }, []);

  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tracks Activity visibility
    setActive(true);
    return () => setActive(false);
  }, []);

  // the entrance plays every time you step into the tree; held at t=0 until loading is done
  useEffect(() => {
    if (!intro) return;
    const v = useViewer.getState();
    v.request({ kind: "top" });
    v.set({ introAt: Infinity });
    return () => useViewer.getState().set({ introAt: null });
  }, [intro]);
  useEffect(() => {
    if (intro && ready && useViewer.getState().introAt === Infinity) useViewer.getState().set({ introAt: performance.now() });
  }, [intro, ready]);

  return (
    <>
      <div className="fixed inset-0" onPointerDown={skipIntro}>
        <Poster />
        {gl === "ok" && !lost && (
          <div className={`absolute inset-0 transition-opacity duration-[1600ms] ease-out ${ready ? "opacity-100" : "opacity-0"}`}>
            <Scene mode={mode} active={active} revealed={ready} onBoot={onBoot} onLost={() => setLost(true)} />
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
      <AnimatePresence>{gl !== "none" && !lost && !ready && <Loader key="loader" boot={boot} progress={progress} />}</AnimatePresence>
      {gl === "ok" && ready && <MotionNotice />}
    </>
  );
}

/** Loading screen: the team snowflake cutting itself out, a progress bar fed by real downloads, and what's happening. */
function bootProgress(b: Boot) {
  const [loaded, total] = b.files;
  const p = 0.06 + (b.created ? 0.12 : 0) + 0.52 * (total > 0 ? loaded / total : 0) + (b.frame ? 0.1 : 0) + (b.warm ? 0.1 : 0) + (b.town ? 0.1 : 0);
  return Math.min(p, 1);
}

function Loader({ boot, progress }: { boot: Boot; progress: number }) {
  const t = useT();
  const [loaded, total] = boot.files;
  const filesDone = boot.created && total > 0 && loaded >= total;
  const pct = Math.round(Math.max(progress, 0.06) * 100);
  const status = !boot.created
    ? t.unwrapping
    : !filesDone
      ? `${t.buildingTown}${total ? ` · ${loaded}/${total}` : ""}`
      : !boot.frame || !boot.warm
        ? t.hangingLights
        : t.wakingSnowmen;
  return (
    <motion.div
      role="status"
      aria-label={t.loaderAria(pct)}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.04, filter: "blur(10px)", transition: { duration: 1, ease: [0.16, 1, 0.3, 1] } }}
      className="fixed inset-0 z-[60] grid place-items-center bg-[radial-gradient(ellipse_at_50%_40%,#0d2140,#01040d_70%)] text-snow"
    >
      <div className="flex flex-col items-center px-6 text-center">
        <div className="relative grid size-36 place-items-center">
          <div className="absolute inset-0 animate-pulse rounded-full bg-[radial-gradient(closest-side,rgb(191_224_255/0.35),transparent)]" />
          <div className="size-28 animate-[spin_14s_linear_infinite] text-snow drop-shadow-[0_0_18px_rgb(214_236_255/0.9)]">
            <Flake seed={TEAM_SEED} draw className="size-full" />
          </div>
        </div>
        <p className="mt-8 font-display text-4xl tracking-tight">Team Snowflake</p>
        <div className="mt-6 h-[3px] w-56 overflow-hidden rounded-full bg-snow/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-ice via-snow to-gold transition-[width] duration-700 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">
          {status} · {pct}%
        </p>
      </div>
    </motion.div>
  );
}

type Os = "ios" | "android" | "mac" | "windows" | "other";
function detectOs(): Os {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios"; // iPadOS says Mac
  if (/Android/.test(ua)) return "android";
  if (/Macintosh/.test(ua)) return "mac";
  if (/Windows/.test(ua)) return "windows";
  return "other";
}

/**
 * Reduce Motion (an OS accessibility setting) skips the entrance, and on iPhones Safari also makes the scene lag.
 * Say so once per visit, with where that device keeps the switch. Goes away by itself once the setting is off.
 */
function MotionNotice() {
  const t = useT();
  const reduce = useReducedMotion();
  const [os, setOs] = useState<Os | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only read (user agent, this visit's dismissal)
    if (!sessionStorage.getItem("tv:motion-note")) setOs(detectOs());
  }, []);
  const close = () => {
    sessionStorage.setItem("tv:motion-note", "1");
    setOs(null);
  };
  return (
    <AnimatePresence>
      {reduce && os && (
        <motion.div
          role="note"
          aria-labelledby="motion-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="glass glass-solid fixed bottom-28 left-1/2 z-40 w-[min(92vw,26rem)] -translate-x-1/2 rounded-3xl p-5 text-sm text-snow"
        >
          <p id="motion-title" className="font-medium">
            {t.motionTitle}
          </p>
          <p className="mt-1 text-snow-dim">{t.motionBody}</p>
          <p className="mt-3 rounded-2xl bg-snow/[0.07] px-3 py-2 font-medium">{t.motionSteps[os]}</p>
          <button type="button" onClick={close} className="mt-3 h-11 w-full rounded-full bg-snow font-medium text-night active:scale-[0.98]">
            {t.motionOk}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
