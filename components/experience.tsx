"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Stage, Wordmark } from "./stage";
import { buildAnchors, type Anchor, type Band, type Region } from "@/features/tree/geometry";
import { hideSanta, skipIntro, useViewer, type LightMode, type Quality } from "@/stores/viewer";
import { Frost } from "./frost";
import { adventDay, demoEvent } from "@/lib/event";

// Same deterministic manifest the scene uses; keeps three.js out of this bundle.
const ANCHORS = buildAnchors();
const BY_KEY = new Map(ANCHORS.map((a) => [a.key, a]));
const EASE = [0.16, 1, 0.3, 1] as const;
const label = { front: "Front", right: "Right", back: "Back", left: "Left", low: "Lower", mid: "Middle", high: "Upper" };
const sizeLabel = { sm: "Small", md: "Medium", lg: "Large" };

export default function Experience() {
  const listRef = useRef<HTMLDialogElement>(null);
  const openList = () => listRef.current?.showModal();

  return (
    <div className="fixed inset-0 overflow-hidden">
      <Stage mode="explore" fallback={<NoWebGL onOpenList={openList} />} />
      <Frost />

      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-3 bg-gradient-to-b from-night/70 to-transparent px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <div className="pointer-events-auto flex items-center gap-3">
          <Link href="/" aria-label="Back to TreeVerse home" className="grid h-11 place-items-center rounded-full px-1">
            <Wordmark />
          </Link>
          {demoEvent.isDemo && (
            <span className="rounded-full border border-gold/30 bg-gold/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-gold">
              Placeholder tree
            </span>
          )}
        </div>
        <SettingsButton />
      </header>

      <SnowDay />

      <Hint />
      <SkipIntro />
      <SantaHunt />
      <SelectedCard />
      <Dock onOpenList={openList} />
      <BranchList ref={listRef} />
    </div>
  );
}

function IconButton({ label, onClick, pressed, children, ...rest }: { label: string; onClick?: () => void; pressed?: boolean; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`grid size-12 place-items-center rounded-full transition-all duration-300 ease-out active:scale-90 ${
        pressed ? "bg-snow text-night" : "text-snow hover:bg-snow/10"
      }`}
      {...rest}
    >
      {children}
    </button>
  );
}

const Svg = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

function Dock({ onOpenList }: { onOpenList: () => void }) {
  const showAnchors = useViewer((s) => s.showAnchors);
  const globe = useViewer((s) => s.globe);
  const playing = useViewer((s) => s.introAt !== null);
  const { set, request } = useViewer.getState();
  useShake(globe);
  return (
    <motion.nav
      aria-label="Tree controls"
      inert={playing}
      initial={{ y: 80, opacity: 0 }}
      animate={playing ? { y: 80, opacity: 0 } : { y: 0, opacity: 1 }}
      transition={{ duration: 1.1, ease: EASE, delay: playing ? 0 : 0.3 }}
      className="glass fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full p-1.5"
    >
      <IconButton label="Reset view" onClick={() => request({ kind: "reset" })}>
        <Svg d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
      </IconButton>
      <IconButton label="Show branch sockets" pressed={showAnchors} onClick={() => set({ showAnchors: !showAnchors })}>
        <Svg d="M12 3v3m0 12v3M3 12h3m12 0h3M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
      </IconButton>
      {globe && (
        <IconButton label="Shake the snow globe" onClick={shake}>
          <Svg d="M12 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6 21h12M9 8h.01M14 7h.01M12 11h.01M8 13h.01M16 12h.01" />
        </IconButton>
      )}
      <IconButton label="Play the finale" onClick={() => set({ finaleAt: performance.now() })}>
        <Svg d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4l3 3 3-3M9 20l3-3 3 3" />
      </IconButton>
      <span className="mx-1 h-6 w-px bg-snow/15" aria-hidden />
      <button
        type="button"
        onClick={onOpenList}
        className="h-12 whitespace-nowrap rounded-full px-5 text-sm font-medium text-snow transition-colors hover:bg-snow/10"
      >
        Branch list
      </button>
    </motion.nav>
  );
}

function SettingsButton() {
  const s = useViewer();
  return (
    <div className="pointer-events-auto">
      <button
        type="button"
        popoverTarget="settings"
        aria-label="Display settings"
        className="glass grid size-11 place-items-center rounded-full text-snow"
      >
        <Svg d="M4 7h10m4 0h2M4 17h4m4 0h8M14 5v4M8 15v4" />
      </button>
      <div
        id="settings"
        popover="auto"
        className="pop glass glass-solid fixed right-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.5rem)] m-0 w-[min(92vw,20rem)] rounded-3xl p-5 text-snow sm:right-6"
      >
        <h2 className="font-display text-2xl">Display</h2>
        <p className="mt-1 text-xs text-snow-dim">Saved on this device only.</p>

        <Row label="Snowfall">
          <Switch label="Snowfall" on={s.snow} onChange={(v) => s.set({ snow: v })} />
        </Row>
        <Row label="Snow globe">
          <Switch
            label="Snow globe"
            on={s.globe}
            onChange={(v) => {
              s.set({ globe: v });
              if (v) void askMotion();
            }}
          />
        </Row>
        <Segmented<LightMode>
          legend="Lights"
          value={s.lights}
          options={[
            ["frost", "Frost"],
            ["gold", "Gold"],
            ["aurora", "Aurora"],
          ]}
          onChange={(v) => s.set({ lights: v })}
        />
        <Segmented<Quality>
          legend="Quality"
          value={s.quality}
          options={[
            ["auto", "Auto"],
            ["high", "High"],
            ["low", "Battery"],
          ]}
          onChange={(v) => s.set({ quality: v })}
        />
      </div>
    </div>
  );
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 rounded-full transition-colors duration-300 ${on ? "bg-ice" : "bg-snow/15"}`}
    >
      <span className={`absolute top-1 size-5 rounded-full bg-snow shadow transition-all duration-300 ease-[var(--ease-spring)] ${on ? "left-6" : "left-1"}`} />
    </button>
  );
}

/** iOS needs motion permission from a tap; elsewhere it's implicit. */
async function askMotion() {
  const DM = (globalThis as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  try {
    await DM?.requestPermission?.();
  } catch {
    // denied or not from a gesture: the Shake button still works
  }
}

const shake = () => useViewer.getState().set({ shakeAt: performance.now() });

/** Physical shake → globe swirl while the globe is on. */
function useShake(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.acceleration ?? e.accelerationIncludingGravity;
      if (!a) return;
      const g = e.acceleration ? 0 : 9.81;
      const m = Math.abs(Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) - g);
      const now = performance.now();
      if (m > 14 && now - last > 400) {
        last = now;
        shake();
      }
    };
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [enabled]);
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-5 flex items-center justify-between">
      <span className="text-sm">{label}</span>
      {children}
    </div>
  );
}

function Segmented<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset className="mt-5">
      <legend className="mb-2 text-sm">{legend}</legend>
      <div className="relative grid grid-cols-3 rounded-full bg-snow/[0.07] p-1">
        {options.map(([v, l]) => (
          <label key={v} className="relative grid h-10 cursor-pointer place-items-center text-sm">
            <input type="radio" name={legend} value={v} checked={value === v} onChange={() => onChange(v)} className="peer sr-only" />
            {value === v && (
              <motion.span layoutId={`seg-${legend}`} className="absolute inset-0 rounded-full bg-snow" transition={{ type: "spring", stiffness: 400, damping: 32 }} />
            )}
            <span className={`relative transition-colors peer-focus-visible:underline ${value === v ? "text-night" : "text-snow-dim"}`}>{l}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function SelectedCard() {
  const key = useViewer((s) => s.selected);
  const a = key ? BY_KEY.get(key) : undefined;
  const { set, request } = useViewer.getState();
  return (
    <>
      <p className="sr-only" aria-live="polite">
        {a ? `Selected branch ${a.key}, ${label[a.region]} ${label[a.band]}` : ""}
      </p>
      <AnimatePresence>
        {a && (
          <motion.section
            key="card"
            aria-label={`Branch ${a.key}`}
            initial={{ opacity: 0, y: 40, scale: 0.96, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 30, scale: 0.97, filter: "blur(6px)" }}
            transition={{ duration: 0.7, ease: EASE }}
            className="glass glass-solid fixed inset-x-3 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.75rem)] z-20 rounded-3xl p-5 sm:inset-x-auto sm:right-6 sm:top-24 sm:bottom-auto sm:w-80"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-gold">Branch socket</p>
                <h2 className="mt-1 font-display text-3xl">{a.key}</h2>
              </div>
              <IconButton label="Close" onClick={() => set({ selected: null })}>
                <Svg d="M6 6l12 12M18 6L6 18" />
              </IconButton>
            </div>
            <ul className="mt-3 flex flex-wrap gap-2 text-xs text-snow-dim">
              {[label[a.region], label[a.band], `${sizeLabel[a.size]} ornament`].map((t) => (
                <li key={t} className="rounded-full border border-snow/15 px-2.5 py-1">
                  {t}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm leading-relaxed text-snow-dim">
              Hanging ornaments and wishes opens once sign-in is live. For now, explore the branches.
            </p>
            <button
              type="button"
              onClick={() => request({ kind: "focus", anchorKey: a.key })}
              className="mt-4 h-11 w-full rounded-full bg-snow text-sm font-medium text-night transition-transform active:scale-[0.98]"
            >
              Fly to branch
            </button>
          </motion.section>
        )}
      </AnimatePresence>
    </>
  );
}

const BANDS: Band[] = ["high", "mid", "low"];
const REGIONS: Region[] = ["front", "right", "back", "left"];

/** Accessible 2D equivalent of tree picking (spec §6.3 keyboard alternative, §4.3 fallback). */
function BranchList({ ref }: { ref: React.RefObject<HTMLDialogElement | null> }) {
  const [region, setRegion] = useState<Region>("front");
  const pick = (a: Anchor) => {
    const { set, request } = useViewer.getState();
    set({ selected: a.key });
    request({ kind: "focus", anchorKey: a.key });
    ref.current?.close();
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby="branch-title"
      className="pop glass glass-solid m-auto max-h-[85svh] w-[min(94vw,34rem)] overflow-y-auto rounded-3xl p-0 text-snow backdrop:bg-night/60 backdrop:backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className="p-6">
        <div className="flex items-start justify-between">
          <div>
            <h2 id="branch-title" className="font-display text-3xl">
              Branches
            </h2>
            <p className="mt-1 text-sm text-snow-dim">Every socket on the tree, by side and height.</p>
          </div>
          <form method="dialog">
            <IconButton label="Close branch list">
              <Svg d="M6 6l12 12M18 6L6 18" />
            </IconButton>
          </form>
        </div>
        <div role="tablist" aria-label="Side of tree" className="mt-5 grid grid-cols-4 gap-1 rounded-full bg-snow/[0.07] p-1">
          {REGIONS.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={region === r}
              onClick={() => setRegion(r)}
              className={`h-10 rounded-full text-sm transition-colors ${region === r ? "bg-snow text-night" : "text-snow-dim hover:text-snow"}`}
            >
              {label[r]}
            </button>
          ))}
        </div>
        {BANDS.map((b) => {
          const items = ANCHORS.filter((a) => a.region === region && a.band === b);
          return (
            <section key={b} className="mt-6">
              <h3 className="font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">
                {label[b]} · {items.length}
              </h3>
              <ul className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                {items.map((a) => (
                  <li key={a.key}>
                    <button
                      type="button"
                      onClick={() => pick(a)}
                      className="h-11 w-full rounded-xl border border-snow/10 font-mono text-xs text-snow-dim transition-colors hover:border-gold/50 hover:text-snow"
                    >
                      {a.key}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </dialog>
  );
}

/** Advent snow build-up readout; plays the finale once on Christmas Day. */
function SnowDay() {
  const [day, setDay] = useState<number | null>(null);
  useEffect(() => {
    const d = adventDay(new Date(), demoEvent.timezone);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clock read must be client-side
    setDay(d);
    if (d === 25 && !sessionStorage.getItem("tv:finale")) {
      sessionStorage.setItem("tv:finale", "1");
      const t = setTimeout(() => useViewer.getState().set({ finaleAt: performance.now() }), 2500);
      return () => clearTimeout(t);
    }
  }, []);
  const playing = useViewer((s) => s.introAt !== null);
  if (day === null) return null;
  const text = day === 0 ? "Snow starts on 1 December" : day >= 25 ? "Christmas · fully snowed in" : `Advent snow · day ${day} of 25`;
  return (
    <p className={`pointer-events-none fixed left-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.25rem)] z-20 transition-opacity duration-1000 ${playing ? "opacity-0" : "opacity-100"} font-mono text-[10px] uppercase tracking-[0.18em] text-snow-dim sm:left-6`}>
      {text}
    </p>
  );
}

/** Hidden-Santa game: a quiet "still hiding" chip, then a found card with the time and a "hide him again". */
function SantaHunt() {
  const playing = useViewer((s) => s.introAt !== null);
  const { since, foundAt, seed } = useViewer((s) => s.santa);
  if (playing || seed === 0) return null;
  const secs = foundAt === null ? 0 : Math.max(1, Math.round((foundAt - since) / 1000));
  const took = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
  return (
    <AnimatePresence mode="wait">
      {foundAt === null ? (
        <motion.p
          key={`hiding-${seed}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { delay: 0.6, duration: 1 } }}
          exit={{ opacity: 0 }}
          className="pointer-events-none fixed right-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.75rem)] z-20 font-mono text-[10px] uppercase tracking-[0.2em] text-snow-dim sm:right-6"
        >
          🎅 Santa is hiding in the tree
        </motion.p>
      ) : (
        <motion.div
          key={`found-${seed}`}
          role="status"
          initial={{ opacity: 0, y: 16, scale: 0.96, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
          transition={{ duration: 0.7, ease: EASE }}
          className="glass fixed left-1/2 top-24 z-30 flex -translate-x-1/2 items-center gap-4 rounded-full py-2 pl-5 pr-2 text-sm text-snow"
        >
          <span>
            🎅 You found Santa! <span className="text-snow-dim">in {took}</span>
          </span>
          <button type="button" onClick={() => hideSanta()} className="h-9 rounded-full bg-snow px-4 text-xs font-medium text-night">
            Hide him again
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function SkipIntro() {
  const playing = useViewer((s) => s.introAt !== null);
  return (
    <AnimatePresence>
      {playing && (
        <motion.button
          type="button"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { delay: 1.2, duration: 1 } }}
          exit={{ opacity: 0, transition: { duration: 0.4 } }}
          onClick={skipIntro}
          className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 z-30 h-11 -translate-x-1/2 rounded-full px-5 font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim transition-colors hover:text-snow"
        >
          Skip intro
        </motion.button>
      )}
    </AnimatePresence>
  );
}

function Hint() {
  const [show, setShow] = useState(false);
  const playing = useViewer((s) => s.introAt !== null);
  useEffect(() => {
    if (playing || localStorage.getItem("tv:hinted")) return;
    const on = setTimeout(() => setShow(true), 1800);
    const off = setTimeout(() => setShow(false), 9000);
    const dismiss = () => setShow(false);
    window.addEventListener("pointerdown", dismiss, { once: true });
    localStorage.setItem("tv:hinted", "1");
    return () => {
      clearTimeout(on);
      clearTimeout(off);
      window.removeEventListener("pointerdown", dismiss);
    };
  }, [playing]);
  return (
    <AnimatePresence>
      {show && (
        <motion.p
          role="status"
          initial={{ opacity: 0, y: 12, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
          transition={{ duration: 0.9, ease: EASE }}
          className="glass fixed left-1/2 top-24 z-20 -translate-x-1/2 whitespace-nowrap rounded-full px-5 py-2.5 text-sm text-snow"
        >
          Drag to orbit · Zoom into any branch · Right-drag / two fingers to move · Tap a branch
          <span className="mt-1 block text-center text-snow-dim">Psst… Santa is hiding somewhere inside the tree.</span>
        </motion.p>
      )}
    </AnimatePresence>
  );
}

function NoWebGL({ onOpenList }: { onOpenList: () => void }) {
  return (
    <div className="absolute inset-0 z-10 grid place-items-center p-6 text-center">
      <div className="glass max-w-sm rounded-3xl p-6">
        <h2 className="font-display text-3xl">The 2D tree</h2>
        <p className="mt-2 text-sm text-snow-dim">3D isn’t available on this device, so here’s the same tree as a list. Everything works the same way.</p>
        <button type="button" onClick={onOpenList} className="mt-5 h-11 rounded-full bg-snow px-6 text-sm font-medium text-night">
          Open branch list
        </button>
      </div>
    </div>
  );
}
