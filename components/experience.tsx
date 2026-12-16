"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Stage, Wordmark } from "./stage";
import { buildAnchors, type Anchor, type Band, type Region } from "@/features/tree/geometry";
import { isTouch, skipIntro, stick, useViewer, type LightMode, type Quality } from "@/stores/viewer";
import { adminLogin, adminLogout, askName, asAdmin, enterAs, hangOrnament, leave, myOrnamentCount, refresh, useGame } from "@/stores/game";
import {
  adminDeleteOmikuji,
  adminDeleteOrnament,
  adminDeletePlayer,
  adminPlayers,
  adminResetFinds,
  adminSetSantaLayout,
  adminSaveOmikuji,
  backendReady,
  OMIKUJI_MAX,
  OMIKUJI_RANKS,
  omikujiList,
  type Omikuji,
  type OmikujiRank,
  isAdminName,
  MESSAGE_MAX,
  ORNAMENT_LIMIT,
  SANTA_COUNT,
  type AdminPlayer,
  type Ornament,
  type OrnamentKind,
} from "@/lib/game";
import { Frost } from "./frost";
import { adventDay, demoEvent } from "@/lib/event";
import { errorCode, errorText, useLang, useT } from "@/lib/i18n";
import { closeSlip, useSky } from "@/stores/sky";
import { LangToggle } from "./lang-toggle";

// Same deterministic manifest the scene uses; keeps three.js out of this bundle.
const ANCHORS = buildAnchors();
const BY_KEY = new Map(ANCHORS.map((a) => [a.key, a]));
const EASE = [0.16, 1, 0.3, 1] as const;

export default function Experience() {
  const t = useT();
  const listRef = useRef<HTMLDialogElement>(null);
  const openList = () => listRef.current?.showModal();
  useLiveGame();

  return (
    <div className="fixed inset-0 overflow-hidden">
      <Stage mode="explore" fallback={<NoWebGL onOpenList={openList} />} />
      <Frost />

      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-3 bg-gradient-to-b from-night/70 to-transparent px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <div className="pointer-events-auto flex items-center gap-3">
          <Link href="/" aria-label={t.backHome} className="grid h-11 place-items-center rounded-full px-1">
            <Wordmark />
          </Link>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <AdminButton />
          <LangToggle />
          <HelpButton />
          <SettingsButton />
        </div>
      </header>

      <SnowDay />

      <Hint />
      <SkipIntro />
      <SantaHunt />
      <SelectedCard />
      <Dock onOpenList={openList} />
      <Joystick />
      <BranchList ref={listRef} />
      <NameGate />
      <OmikujiSlip />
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
  const t = useT();
  return (
    <motion.nav
      aria-label={t.treeControls}
      inert={playing}
      initial={{ y: 80, opacity: 0 }}
      animate={playing ? { y: 80, opacity: 0 } : { y: 0, opacity: 1 }}
      transition={{ duration: 1.1, ease: EASE, delay: playing ? 0 : 0.3 }}
      className="glass fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full p-1.5"
    >
      <IconButton label={t.resetView} onClick={() => request({ kind: "reset" })}>
        <Svg d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
      </IconButton>
      <IconButton label={t.showSockets} pressed={showAnchors} onClick={() => set({ showAnchors: !showAnchors })}>
        <Svg d="M12 3v3m0 12v3M3 12h3m12 0h3M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
      </IconButton>
      {globe && (
        <IconButton label={t.shakeGlobe} onClick={shake}>
          <Svg d="M12 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6 21h12M9 8h.01M14 7h.01M12 11h.01M8 13h.01M16 12h.01" />
        </IconButton>
      )}
      <IconButton label={t.finale} onClick={() => set({ finaleAt: performance.now() })}>
        <Svg d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4l3 3 3-3M9 20l3-3 3 3" />
      </IconButton>
      <span className="mx-1 h-6 w-px bg-snow/15" aria-hidden />
      <button
        type="button"
        onClick={onOpenList}
        className="h-12 whitespace-nowrap rounded-full px-5 text-sm font-medium text-snow transition-colors hover:bg-snow/10"
      >
        {t.branchList}
      </button>
    </motion.nav>
  );
}

function SettingsButton() {
  const s = useViewer();
  const t = useT();
  return (
    <div className="pointer-events-auto">
      <button
        type="button"
        popoverTarget="settings"
        aria-label={t.displaySettings}
        className="glass grid size-11 place-items-center rounded-full text-snow"
      >
        <Svg d="M4 7h10m4 0h2M4 17h4m4 0h8M14 5v4M8 15v4" />
      </button>
      <div
        id="settings"
        popover="auto"
        className="pop glass glass-solid fixed right-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.5rem)] m-0 w-[min(92vw,20rem)] rounded-3xl p-5 text-snow sm:right-6"
      >
        <Me />
        <h2 className="mt-5 font-display text-2xl">{t.display}</h2>
        <p className="mt-1 text-xs text-snow-dim">{t.savedHere}</p>

        <Row label={t.snowfall}>
          <Switch label={t.snowfall} on={s.snow} onChange={(v) => s.set({ snow: v })} />
        </Row>
        <Row label={t.sound}>
          <Switch label={t.sound} on={s.sound} onChange={(v) => s.set({ sound: v })} />
        </Row>
        <Row label={t.music}>
          <Switch label={t.music} on={s.music} onChange={(v) => s.set({ music: v })} />
        </Row>
        <Row label={t.snowGlobe}>
          <Switch
            label={t.snowGlobe}
            on={s.globe}
            onChange={(v) => {
              s.set({ globe: v });
              if (v) void askMotion();
            }}
          />
        </Row>
        <Segmented<LightMode>
          name="lights"
          legend={t.lights}
          value={s.lights}
          options={[
            ["frost", t.frost],
            ["gold", t.gold],
            ["aurora", t.aurora],
          ]}
          onChange={(v) => s.set({ lights: v })}
        />
        <Segmented<Quality>
          name="quality"
          legend={t.quality}
          value={s.quality}
          options={[
            ["auto", t.auto],
            ["high", t.high],
            ["low", t.battery],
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

function Segmented<T extends string>({ name, legend, value, options, onChange }: { name: string; legend: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset className="mt-5">
      <legend className="mb-2 text-sm">{legend}</legend>
      <div className="relative grid grid-cols-3 rounded-full bg-snow/[0.07] p-1">
        {options.map(([v, l]) => (
          <label key={v} className="relative grid h-10 cursor-pointer place-items-center text-sm">
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="peer sr-only" />
            {value === v && (
              <motion.span layoutId={`seg-${name}`} className="absolute inset-0 rounded-full bg-snow" transition={{ type: "spring", stiffness: 400, damping: 32 }} />
            )}
            <span className={`relative transition-colors peer-focus-visible:underline ${value === v ? "text-night" : "text-snow-dim"}`}>{l}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function SelectedCard() {
  const t = useT();
  const key = useViewer((s) => s.selected);
  const a = key ? BY_KEY.get(key) : undefined;
  const { set, request } = useViewer.getState();
  return (
    <>
      <p className="sr-only" aria-live="polite">
        {a ? t.selected(a.key, t.side[a.region], t.band[a.band]) : ""}
      </p>
      <AnimatePresence>
        {a && (
          <motion.section
            key="card"
            aria-label={t.branchAria(a.key)}
            initial={{ opacity: 0, y: 40, scale: 0.96, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 30, scale: 0.97, filter: "blur(6px)" }}
            transition={{ duration: 0.7, ease: EASE }}
            // capped to the space between the top bar and the dock: on short phones the middle scrolls, so the close button
            // and "fly to" never get pushed off screen
            className="glass glass-solid fixed inset-x-3 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.75rem)] z-20 flex max-h-[calc(100dvh-max(1rem,env(safe-area-inset-bottom))-4.75rem-max(5.5rem,calc(env(safe-area-inset-top)+4.5rem)))] flex-col rounded-3xl p-5 sm:inset-x-auto sm:right-6 sm:top-24 sm:bottom-auto sm:max-h-[calc(100dvh-8rem)] sm:w-80"
          >
            <div className="flex shrink-0 items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-gold">{t.branch}</p>
                <h2 className="mt-1 font-display text-3xl">{a.key}</h2>
              </div>
              <IconButton label={t.close} onClick={() => set({ selected: null })}>
                <Svg d="M6 6l12 12M18 6L6 18" />
              </IconButton>
            </div>
            <div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
              <ul className="mt-3 flex flex-wrap gap-2 text-xs text-snow-dim">
                {[t.side[a.region], t.band[a.band], t.sizedOrnament(t.size[a.size])].map((x) => (
                  <li key={x} className="rounded-full border border-snow/15 px-2.5 py-1">
                    {x}
                  </li>
                ))}
              </ul>
              <BranchBody anchorKey={a.key} />
            </div>
            <button
              type="button"
              onClick={() => request({ kind: "focus", anchorKey: a.key })}
              className="mt-3 h-11 w-full shrink-0 rounded-full border border-snow/20 text-sm font-medium text-snow transition-transform hover:bg-snow/10 active:scale-[0.98]"
            >
              {t.flyTo}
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
  const t = useT();
  const [region, setRegion] = useState<Region>("front");
  const ornaments = useGame((s) => s.ornaments);
  const me = useGame((s) => s.player?.id);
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
              {t.branches}
            </h2>
            <p className="mt-1 text-sm text-snow-dim">
              {t.branchesIntro[0]}
              <span className="text-pine">{t.branchesIntro[1]}</span>
              {t.branchesIntro[2]}
            </p>
          </div>
          <form method="dialog">
            <IconButton type="submit" label={t.closeBranchList}>
              <Svg d="M6 6l12 12M18 6L6 18" />
            </IconButton>
          </form>
        </div>
        <div role="tablist" aria-label={t.sideOfTree} className="mt-5 grid grid-cols-4 gap-1 rounded-full bg-snow/[0.07] p-1">
          {REGIONS.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={region === r}
              onClick={() => setRegion(r)}
              className={`h-10 rounded-full text-sm transition-colors ${region === r ? "bg-snow text-night" : "text-snow-dim hover:text-snow"}`}
            >
              {t.side[r]}
            </button>
          ))}
        </div>
        {BANDS.map((b) => {
          const items = ANCHORS.filter((a) => a.region === region && a.band === b);
          return (
            <section key={b} className="mt-6">
              <h3 className="font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">
                {t.band[b]} · {items.length}
              </h3>
              <ul className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                {items.map((a) => {
                  const o = ornaments[a.key];
                  return (
                    <li key={a.key}>
                      <button
                        type="button"
                        onClick={() => pick(a)}
                        aria-label={o ? t.ornamentBy(a.key, o.name) : a.key}
                        className={`flex h-11 w-full flex-col items-center justify-center rounded-full border px-2 font-mono text-xs leading-tight transition-colors ${
                          o
                            ? `border-pine/70 bg-pine/25 text-snow hover:bg-pine/40 ${o.player_id === me ? "ring-1 ring-gold/70" : ""}`
                            : "border-snow/10 text-snow-dim hover:border-gold/50 hover:text-snow"
                        }`}
                      >
                        {o ? (
                          <>
                            <span className="w-full truncate font-sans text-[11px] font-medium">{o.name}</span>
                            <span className="text-[9px] text-snow-dim">{a.key}</span>
                          </>
                        ) : (
                          a.key
                        )}
                      </button>
                    </li>
                  );
                })}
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
  const t = useT();
  if (day === null) return null;
  const text = t.snowDay(day);
  return (
    <p className={`pointer-events-none fixed left-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.25rem)] z-20 transition-opacity duration-1000 ${playing ? "opacity-0" : "opacity-100"} font-mono text-[10px] uppercase tracking-[0.18em] text-snow-dim sm:left-6`}>
      {text}
    </p>
  );
}

/** Santa hunt: how many of the ten you've found, and a cheer each time you find one. */
function SantaHunt() {
  const playing = useViewer((s) => s.introAt !== null);
  const player = useGame((s) => s.player);
  const found = useGame((s) => s.found.length);
  const just = useGame((s) => s.justFound);
  const guest = useGame((s) => s.guest);
  const golden = useGame((s) => s.golden);
  const justGolden = useGame((s) => s.justGolden);
  const t = useT();
  const [cheer, setCheer] = useState<number | null>(null);
  useEffect(() => {
    if (!just) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show the toast for a few seconds per find
    setCheer(just.santa);
    const t = setTimeout(() => setCheer(null), 3500);
    return () => clearTimeout(t);
  }, [just]);
  useEffect(() => {
    if (!justGolden) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- same toast, for the Golden Santa
    setCheer(-1);
    const t = setTimeout(() => setCheer(null), 4500);
    return () => clearTimeout(t);
  }, [justGolden]);
  if (playing) return null;
  if (!player)
    return backendReady && guest ? (
      <button
        type="button"
        onClick={askName}
        className="glass fixed right-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.75rem)] z-30 h-10 rounded-full px-4 text-xs font-medium text-snow sm:right-6"
      >
        🎅 {t.joinGame}
      </button>
    ) : null;
  const all = found >= SANTA_COUNT;
  return (
    <>
      <p className="pointer-events-none fixed right-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.75rem)] z-20 font-mono text-[10px] uppercase tracking-[0.2em] text-snow-dim sm:right-6">
        {t.santasFound(found, SANTA_COUNT)}
        {golden && (
          <span title={t.golden} aria-label={t.golden} className="ml-1.5">
            ⭐
          </span>
        )}
      </p>
      <AnimatePresence>
        {cheer !== null && (
          <motion.p
            key={cheer}
            role="status"
            initial={{ opacity: 0, y: 16, scale: 0.96, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
            transition={{ duration: 0.7, ease: EASE }}
            className="glass fixed left-1/2 top-24 z-30 -translate-x-1/2 whitespace-nowrap rounded-full px-5 py-2.5 text-sm text-snow"
          >
            {cheer === -1 ? t.goldenCaught : all ? t.foundAll : <>{t.foundOne} <span className="text-snow-dim">{t.ofN(found, SANTA_COUNT)}</span></>}
          </motion.p>
        )}
      </AnimatePresence>
    </>
  );
}

function SkipIntro() {
  const t = useT();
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
          {t.skipIntro}
        </motion.button>
      )}
    </AnimatePresence>
  );
}

/** Controls info tile for this device (fingers or mouse). Not a fixture: it comes up once per visit as the entrance
 *  ends, or from the ? button, and goes after a few seconds or as soon as you touch the scene. */
function Hint() {
  const t = useT();
  const show = useViewer((s) => s.help);
  const playing = useViewer((s) => s.introAt !== null);
  const touch = useMemo(() => isTouch(), []);
  const shown = useRef(false);
  useEffect(() => {
    if (playing || shown.current) return;
    const id = setTimeout(() => {
      shown.current = true;
      useViewer.getState().set({ help: true });
    }, 1200);
    return () => clearTimeout(id);
  }, [playing]);
  useEffect(() => {
    if (!show) return;
    const hide = () => useViewer.getState().set({ help: false });
    const id = setTimeout(hide, 8000);
    window.addEventListener("pointerdown", hide);
    return () => {
      clearTimeout(id);
      window.removeEventListener("pointerdown", hide);
    };
  }, [show]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          role="status"
          aria-label={t.controls}
          initial={{ opacity: 0, y: 12, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
          transition={{ duration: 0.6, ease: EASE }}
          className="glass pointer-events-none fixed left-1/2 top-24 z-20 w-[min(90vw,22rem)] -translate-x-1/2 rounded-3xl px-5 py-4 text-sm text-snow"
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">{t.controls}</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {(touch ? t.controlsTouch : t.controlsMouse).map(([how, what]) => (
              <Fragment key={how}>
                <dt className="font-medium">{how}</dt>
                <dd className="text-snow-dim">{what}</dd>
              </Fragment>
            ))}
          </dl>
          <p className="mt-3 border-t border-snow/10 pt-2.5 text-snow-dim">{t.hintSantas}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const STICK = 44; // px the knob can travel from centre

/** Phones: a thumb stick (bottom left) to walk around, alongside pinch to zoom and drag to look. */
function Joystick() {
  const t = useT();
  const [touch, setTouch] = useState(false);
  const playing = useViewer((s) => s.introAt !== null);
  const open = useViewer((s) => s.selected !== null); // the branch card sits right here on phones
  const knob = useRef<HTMLSpanElement>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- pointer type is browser-only (no hydration mismatch)
  useEffect(() => setTouch(isTouch()), []);
  useEffect(() => () => void Object.assign(stick, { x: 0, y: 0 }), []); // never keep walking after leaving the page
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - (r.left + r.width / 2);
    let y = e.clientY - (r.top + r.height / 2);
    const l = Math.hypot(x, y);
    if (l > STICK) [x, y] = [(x * STICK) / l, (y * STICK) / l];
    // small dead zone, so resting a thumb on it doesn't creep
    const k = l < 6 ? 0 : 1;
    Object.assign(stick, { x: (k * x) / STICK, y: (-k * y) / STICK });
    if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`;
  };
  const end = () => {
    Object.assign(stick, { x: 0, y: 0 });
    if (knob.current) knob.current.style.transform = "";
  };
  if (!touch || playing || open) return null;
  return (
    <div
      role="application"
      aria-label={t.joystick}
      className="glass fixed bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.75rem)] left-5 z-20 grid size-28 touch-none select-none place-items-center rounded-full"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span ref={knob} className="pointer-events-none size-12 rounded-full bg-snow/80 shadow-[0_0_18px_rgb(214_236_255/0.5)]" />
    </div>
  );
}

function HelpButton() {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t.showControls}
      title={t.showControls}
      onClick={() => useViewer.getState().set({ help: true })}
      className="glass grid size-11 place-items-center rounded-full font-display text-lg text-snow"
    >
      ?
    </button>
  );
}

/** The omikuji from the flying Santa's present: a paper slip that unrolls, with its fortune brushed in red. */
function OmikujiSlip() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const slip = useSky((s) => s.slip);
  useEffect(() => {
    if (!slip) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeSlip();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [slip]);
  const [kanji, sub] = slip ? t.ranks[slip.rank] : ["", ""];
  return (
    <AnimatePresence>
      {slip && (
        <motion.div
          key={slip.id}
          className="fixed inset-0 z-50 grid place-items-center bg-night/55 p-6 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => e.target === e.currentTarget && closeSlip()}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="slip-rank"
            initial={{ clipPath: "inset(0 0 100% 0)", y: -10 }}
            animate={{ clipPath: "inset(0 0 0% 0)", y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.9, ease: EASE }}
            className="omikuji relative w-[min(86vw,20rem)] rounded-sm px-7 pb-7 pt-6 text-center text-[#2a1a14]"
          >
            <p className="font-mono text-[10px] uppercase tracking-[0.35em] text-[#b3262e]">{t.omikuji}</p>
            <p className="mt-1 text-[11px] text-[#7a5a48]">{t.omikujiFrom}</p>
            <motion.h2
              id="slip-rank"
              initial={{ scale: 1.6, opacity: 0, rotate: -6 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ delay: 0.55, type: "spring", stiffness: 260, damping: 14 }}
              className="mt-4 font-serif text-[4.5rem] font-bold leading-none text-[#b3262e]"
            >
              {kanji}
            </motion.h2>
            <p className="mt-2 text-xs tracking-[0.2em] text-[#7a5a48]">{sub}</p>
            <p aria-hidden className="mt-4 text-[#b3262e]/60">
              ✦ ── ✦ ── ✦
            </p>
            <p className="mt-4 text-[15px] leading-relaxed">{(lang === "en" && slip.text_en) || slip.text_ja}</p>
            <span aria-hidden className="omikuji-stamp absolute bottom-16 right-4 grid size-11 place-items-center rounded-full font-serif text-lg">
              雪
            </span>
            <button
              type="button"
              autoFocus
              onClick={closeSlip}
              className="mt-6 h-11 w-full rounded-full bg-[#b3262e] text-sm font-medium text-[#fff6ea] active:scale-[0.98]"
            >
              {t.omikujiThanks}
            </button>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function NoWebGL({ onOpenList }: { onOpenList: () => void }) {
  const t = useT();
  return (
    <div className="absolute inset-0 z-10 grid place-items-center p-6 text-center">
      <div className="glass max-w-sm rounded-3xl p-6">
        <h2 className="font-display text-3xl">{t.noWebGLTitle}</h2>
        <p className="mt-2 text-sm text-snow-dim">{t.noWebGLBody}</p>
        <button type="button" onClick={onOpenList} className="mt-5 h-11 rounded-full bg-snow px-6 text-sm font-medium text-night">
          {t.openBranchList}
        </button>
      </div>
    </div>
  );
}

/** Keep finds + ornaments fresh: on entry, every 20 s while visible, and when the tab comes back. */
function useLiveGame() {
  const player = useGame((s) => s.player?.id);
  useEffect(() => {
    void refresh();
    const tick = () => document.visibilityState === "visible" && void refresh();
    const id = setInterval(tick, 20_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [player]);
}

/** Type your name to play. The same name later is the same account. */
function NameGate() {
  const player = useGame((s) => s.player);
  const [hydrated, setHydrated] = useState(false);
  const [name, setName] = useState("");
  const [passcode, setPasscode] = useState("");
  const adminCode = useGame((s) => s.adminCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useT();
  const lang = useLang((s) => s.lang);
  const asAdminName = isAdminName(name);
  useEffect(() => {
    // the saved name lives in localStorage, so only decide after hydration (no flash of the gate)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only storage read
    setHydrated(true);
  }, []);
  const looking = useGame((s) => s.guest);
  const open = hydrated && !player && !looking && !adminCode;
  // hold the entrance at its first frame while the gate is up; it plays as the gate fades away
  useEffect(() => {
    if (!open) return;
    const hold = (s: { introAt: number | null }) => {
      if (s.introAt !== null && s.introAt !== Infinity) useViewer.getState().set({ introAt: Infinity });
    };
    hold(useViewer.getState());
    const unsub = useViewer.subscribe(hold);
    return () => {
      unsub();
      const v = useViewer.getState();
      if (v.introAt === Infinity) v.set({ introAt: performance.now() });
    };
  }, [open]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (asAdminName) await adminLogin(passcode);
      else await enterAs(name);
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="gate"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.6 } }}
          className="fixed inset-0 z-40 grid place-items-center bg-night/45 p-4 backdrop-blur-[2px]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <motion.form
            onSubmit={submit}
            initial={{ y: 24, scale: 0.97, filter: "blur(8px)" }}
            animate={{ y: 0, scale: 1, filter: "blur(0px)" }}
            transition={{ duration: 0.9, ease: EASE, delay: 0.2 }}
            className="glass glass-solid w-[min(92vw,24rem)] rounded-3xl p-6 text-snow"
            aria-labelledby="gate-title"
          >
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-gold">{lang === "ja" ? demoEvent.team.ja : demoEvent.team.en}</p>
            <h2 id="gate-title" className="mt-1 font-display text-3xl">
              {t.whoThere}
            </h2>
            {backendReady ? (
              <>
                <label htmlFor="gate-name" className="mt-4 block text-sm text-snow-dim">
                  {t.nameLabel}
                </label>
                <input
                  id="gate-name"
                  autoFocus
                  required
                  minLength={2}
                  maxLength={40}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.namePlaceholder}
                  className="mt-3 h-12 w-full rounded-2xl border border-snow/15 bg-night/40 px-4 text-[16px] text-snow placeholder:text-snow-dim/50 focus:border-ice/60 focus:outline-none"
                />
                {asAdminName ? (
                  <>
                    <label htmlFor="gate-passcode" className="mt-4 block text-sm text-snow-dim">
                      {t.adminPasscode}
                    </label>
                    <input
                      id="gate-passcode"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      className="mt-2 h-12 w-full rounded-2xl border border-gold/40 bg-night/40 px-4 text-[16px] text-snow focus:border-gold focus:outline-none"
                    />
                  </>
                ) : (
                  <p className="mt-2 text-xs text-snow-dim/80">{t.uniqueHint}</p>
                )}
                {error && (
                  <p role="alert" className="mt-3 text-sm text-[#ff9c9c]">
                    {errorText(t, error)}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy || name.trim().length < 2 || (asAdminName && !passcode)}
                  className="mt-5 h-12 w-full rounded-full bg-snow text-sm font-medium text-night transition-opacity disabled:opacity-50"
                >
                  {busy ? t.entering : asAdminName ? t.enterAdmin : t.enter}
                </button>
              </>
            ) : (
              <p role="alert" className="mt-4 text-sm text-snow-dim">
                {t.gateOffline}
              </p>
            )}
            <button
              type="button"
              onClick={() => useGame.setState({ guest: true })}
              className="mt-3 h-11 w-full rounded-full text-sm text-snow-dim transition-colors hover:text-snow"
            >
              {t.lookAround}
            </button>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Me() {
  const t = useT();
  const player = useGame((s) => s.player);
  const admin = useGame((s) => s.adminCode !== null);
  if (admin)
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-gold/10 px-4 py-3">
        <p className="font-medium text-gold">{t.admin}</p>
        <button type="button" onClick={adminLogout} className="h-9 shrink-0 rounded-full border border-gold/40 px-3 text-xs hover:bg-gold/10">
          {t.leaveAdmin}
        </button>
      </div>
    );
  if (!player) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-snow/[0.06] px-4 py-3">
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-snow-dim">{t.playingAs}</p>
        <p className="truncate font-medium">{player.name}</p>
      </div>
      <button type="button" onClick={leave} className="h-9 shrink-0 rounded-full border border-snow/20 px-3 text-xs hover:bg-snow/10">
        {t.notYou}
      </button>
    </div>
  );
}

const KIND_LABEL: Record<OrnamentKind, string> = { bauble: "Bauble", star: "Star", bell: "Bell" };
const COLORS = ["#c8323c", "#e8c27a", "#2f7a4f", "#8fc3ec", "#f4f1ea", "#b05cc8"];

/** What's on a branch: someone's ornament + message, or (if it's free) the form to hang yours. */
function BranchBody({ anchorKey }: { anchorKey: string }) {
  const o = useGame((s) => s.ornaments[anchorKey]);
  const player = useGame((s) => s.player);
  const mine = useGame(myOrnamentCount);
  const t = useT();
  if (o)
    return (
      <>
        <OrnamentNote o={o} mine={o.player_id === player?.id} />
        <AdminRemoveOrnament anchorKey={anchorKey} by={o.name} />
      </>
    );
  if (!backendReady) return <p className="mt-4 text-sm text-snow-dim">{t.freeNoServer}</p>;
  if (!player) return <p className="mt-4 text-sm text-snow-dim">{t.freeNoPlayer}</p>;
  if (mine >= ORNAMENT_LIMIT) return <p className="mt-4 text-sm text-snow-dim">{t.freeLimit(ORNAMENT_LIMIT)}</p>;
  return <HangForm key={anchorKey} anchorKey={anchorKey} left={ORNAMENT_LIMIT - mine} />;
}

function OrnamentNote({ o, mine }: { o: Ornament; mine: boolean }) {
  const t = useT();
  return (
    <figure className="mt-4 rounded-2xl border border-pine/40 bg-pine/15 p-4">
      <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-snow-dim">
        <span className="size-3 rounded-full" style={{ background: o.color }} aria-hidden />
        {t.kind[o.kind]} · {t.taken}
      </span>
      <blockquote className="mt-2 whitespace-pre-wrap break-words font-display text-xl leading-snug">“{o.message}”</blockquote>
      <figcaption className="mt-2 text-xs text-snow-dim">
        — {o.name}
        {mine && t.you} · {new Date(o.created_at).toLocaleDateString(t.locale, { month: "short", day: "numeric" })}
      </figcaption>
    </figure>
  );
}

function HangForm({ anchorKey, left }: { anchorKey: string; left: number }) {
  const t = useT();
  const [kind, setKind] = useState<OrnamentKind>("bauble");
  const [color, setColor] = useState(COLORS[0]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await hangOrnament({ anchor: anchorKey, kind, color, message });
    } catch (err) {
      setError(errorCode(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mt-4">
      <p className="text-sm text-snow-dim">
        {t.hangIntro(left)}
      </p>
      <Segmented<OrnamentKind>
        name="ornament-kind"
        legend={t.ornament}
        value={kind}
        options={(Object.keys(KIND_LABEL) as OrnamentKind[]).map((k) => [k, t.kind[k]])}
        onChange={setKind}
      />
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm">{t.colour}</legend>
        <div className="flex gap-2">
          {COLORS.map((c) => (
            <label key={c} className="relative grid size-9 cursor-pointer place-items-center">
              <input type="radio" name="ornament-color" value={c} checked={color === c} onChange={() => setColor(c)} className="peer sr-only" aria-label={c} />
              <span className="size-7 rounded-full ring-offset-2 ring-offset-night transition-all peer-checked:ring-2 peer-checked:ring-snow peer-focus-visible:ring-2 peer-focus-visible:ring-ice" style={{ background: c }} />
            </label>
          ))}
        </div>
      </fieldset>
      <label htmlFor="ornament-message" className="mt-4 block text-sm">
        {t.message}
      </label>
      <textarea
        id="ornament-message"
        rows={3}
        required
        maxLength={MESSAGE_MAX}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder={t.messagePlaceholder}
        className="mt-2 w-full resize-none rounded-xl border border-snow/15 bg-night/40 px-3 py-2 text-[16px] text-snow placeholder:text-snow-dim/60 focus:border-ice/60 focus:outline-none"
      />
      <p className="mt-1 text-right font-mono text-[11px] text-snow-dim/70">
        {message.length}/{MESSAGE_MAX}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-[#ff9c9c]">
          {errorText(t, error)}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || !message.trim()}
        className="mt-3 h-11 w-full rounded-full bg-snow text-sm font-medium text-night transition-opacity disabled:opacity-50"
      >
        {busy ? t.hanging : t.hangIt}
      </button>
    </form>
  );
}

/* ───────────── admin ───────────── */

function AdminRemoveOrnament({ anchorKey, by }: { anchorKey: string; by: string }) {
  const admin = useGame((s) => s.adminCode !== null);
  const [error, setError] = useState<string | null>(null);
  if (!admin) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (!confirm(`Remove ${by}'s ornament from ${anchorKey}? The branch becomes free.`)) return;
          asAdmin((c) => adminDeleteOrnament(c, anchorKey)).catch((e: Error) => setError(e.message));
        }}
        className="mt-3 h-10 w-full rounded-full border border-[#ff9c9c]/40 text-sm text-[#ffb4b4] hover:bg-[#ff9c9c]/10"
      >
        Remove ornament (admin)
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-[#ff9c9c]">{error}</p>}
    </>
  );
}

function AdminButton() {
  const admin = useGame((s) => s.adminCode !== null);
  const ref = useRef<HTMLDialogElement>(null);
  if (!admin) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        className="h-11 rounded-full border border-gold/40 bg-gold/10 px-4 font-mono text-[11px] uppercase tracking-[0.18em] text-gold"
      >
        Admin
      </button>
      <AdminPanel dialog={ref} />
    </>
  );
}

/** The omikuji slips in the flying Santa's presents: add, edit, remove. */
function AdminOmikuji({ onError }: { onError: (m: string | null) => void }) {
  const [slips, setSlips] = useState<Omikuji[] | null>(null);
  const [added, setAdded] = useState(0); // remounts the blank "new slip" row after each add
  const load = () => omikujiList().then(setSlips, (e: Error) => onError(e.message));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the panel mounts
  }, []);
  const save = (o: { id: number | null; rank: OmikujiRank; text_ja: string; text_en: string }) =>
    asAdmin((c) => adminSaveOmikuji(c, o)).then(
      () => (onError(null), o.id === null && setAdded((n) => n + 1), load()),
      (e: Error) => onError(e.message),
    );
  const remove = (o: Omikuji) =>
    confirm(`Delete this slip? “${o.text_ja}”`) &&
    asAdmin((c) => adminDeleteOmikuji(c, o.id)).then(load, (e: Error) => onError(e.message));
  return (
    <section className="mt-6">
      <h3 className="font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">Omikuji slips · {slips?.length ?? "…"}</h3>
      <p className="mt-1 text-xs text-snow-dim">
        One is drawn at random when someone opens the flying Santa’s present. English is optional (blank shows the Japanese).
        {slips?.length === 0 && " With no slips, a built-in set is used."}
      </p>
      <ul className="mt-3 divide-y divide-snow/10">
        {slips?.map((o) => (
          <li key={o.id} className="py-3">
            <SlipEditor slip={o} onSave={save} onDelete={() => remove(o)} />
          </li>
        ))}
        <li className="py-3">
          <SlipEditor key={added} slip={null} onSave={save} />
        </li>
      </ul>
    </section>
  );
}

function SlipEditor({
  slip,
  onSave,
  onDelete,
}: {
  slip: Omikuji | null;
  onSave: (o: { id: number | null; rank: OmikujiRank; text_ja: string; text_en: string }) => Promise<unknown>;
  onDelete?: () => void;
}) {
  const [rank, setRank] = useState<OmikujiRank>(slip?.rank ?? "daikichi");
  const [ja, setJa] = useState(slip?.text_ja ?? "");
  const [en, setEn] = useState(slip?.text_en ?? "");
  const [busy, setBusy] = useState(false);
  const changed = !slip || rank !== slip.rank || ja !== slip.text_ja || en !== (slip.text_en ?? "");
  const field = "w-full rounded-xl border border-snow/15 bg-night/40 px-3 py-2 text-sm text-snow placeholder:text-snow-dim/60";
  return (
    <form
      className="grid gap-2 sm:grid-cols-[7rem_1fr]"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onSave({ id: slip?.id ?? null, rank, text_ja: ja, text_en: en }).finally(() => setBusy(false));
      }}
    >
      <select aria-label="Rank" value={rank} onChange={(e) => setRank(e.target.value as OmikujiRank)} className={field}>
        {OMIKUJI_RANKS.map((r) => (
          <option key={r} value={r}>
            {RANK_LABEL[r]}
          </option>
        ))}
      </select>
      <div className="grid gap-2">
        <textarea aria-label="Japanese text" required maxLength={OMIKUJI_MAX} rows={2} value={ja} onChange={(e) => setJa(e.target.value)} placeholder={slip ? "" : "New slip (Japanese)"} className={field} />
        <textarea aria-label="English text (optional)" maxLength={OMIKUJI_MAX} rows={2} value={en} onChange={(e) => setEn(e.target.value)} placeholder="English (optional)" className={field} />
        <div className="flex justify-end gap-2">
          {onDelete && (
            <button type="button" onClick={onDelete} className="h-9 rounded-full border border-[#ff9c9c]/40 px-3 text-xs text-[#ffb4b4] hover:bg-[#ff9c9c]/10">
              Delete
            </button>
          )}
          <button type="submit" disabled={busy || !changed || !ja.trim()} className="h-9 rounded-full bg-snow px-4 text-xs font-medium text-night disabled:opacity-40">
            {slip ? "Save" : "Add slip"}
          </button>
        </div>
      </div>
    </form>
  );
}

const RANK_LABEL: Record<OmikujiRank, string> = {
  daikichi: "大吉 Great",
  chukichi: "中吉 Middle",
  shokichi: "小吉 Small",
  kichi: "吉 Blessing",
  suekichi: "末吉 To come",
};

const LAYOUTS = [
  { n: 1, label: "Set 1 · first hunt", note: "5 in the tree, 5 around the town" },
  { n: 2, label: "Set 2 · contest", note: "3 easy near the start, 4 medium, 3 hard" },
] as const;

/** Which set of hidden-Santa spots is live. Each set keeps its own counts; switching back brings that set's counts back. */
function AdminSantaLayout({ act }: { act: (question: string, fn: (code: string) => Promise<unknown>) => void }) {
  const live = useGame((s) => s.layout);
  return (
    <section className="mt-6">
      <h3 className="font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">Santa positions</h3>
      <p className="mt-1 text-xs text-snow-dim">
        Switching moves all ten Santas for everyone. Each set keeps its own Santa counts, so switching back brings that set&rsquo;s
        counts back. Nothing is deleted.
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {LAYOUTS.map((l) => (
          <li key={l.n} className="flex items-center justify-between gap-3 rounded-2xl border border-snow/15 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">{l.label}</p>
              <p className="text-xs text-snow-dim">{l.note}</p>
            </div>
            {live === l.n ? (
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.22em] text-gold">Live</span>
            ) : (
              <button
                type="button"
                onClick={() =>
                  act(`Move every Santa to ${l.label}? Everyone sees that set's counts; the other set's counts are kept for later.`, (c) =>
                    adminSetSantaLayout(c, l.n),
                  )
                }
                className="h-9 shrink-0 rounded-full border border-snow/25 px-3 text-xs hover:bg-snow/10"
              >
                Use this set
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Everyone's progress and every ornament, with the tools to fix things. Each action is confirmed first. */
function AdminPanel({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  const [players, setPlayers] = useState<AdminPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ornaments = useGame((s) => s.ornaments);
  const layout = useGame((s) => s.layout);
  const load = () =>
    asAdmin(adminPlayers).then(
      (p) => (setPlayers(p), setError(null)),
      (e: Error) => setError(e.message),
    );
  const act = (question: string, fn: (code: string) => Promise<unknown>) => {
    if (!confirm(question)) return;
    asAdmin(fn).then(load, (e: Error) => setError(e.message));
  };
  const list = Object.values(ornaments).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <dialog
      ref={dialog}
      aria-labelledby="admin-title"
      onToggle={(e) => (e.currentTarget as HTMLDialogElement).open && void load()}
      className="pop glass glass-solid m-auto max-h-[88svh] w-[min(96vw,44rem)] overflow-y-auto rounded-3xl p-0 text-snow backdrop:bg-night/60 backdrop:backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
    >
      <div className="p-6">
        <div className="flex items-start justify-between">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-gold">Admin</p>
            <h2 id="admin-title" className="mt-1 font-display text-3xl">
              Players & ornaments
            </h2>
          </div>
          <form method="dialog">
            <IconButton type="submit" label="Close admin">
              <Svg d="M6 6l12 12M18 6L6 18" />
            </IconButton>
          </form>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-[#ff9c9c]">
            {error}
          </p>
        )}

        <AdminSantaLayout act={act} />

        <section className="mt-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">Players · {players?.length ?? "…"}</h3>
            <button
              type="button"
              onClick={() => act(`Restart the Santa hunt for EVERYONE in Set ${layout}? That set's finds and all Golden Santas are deleted. The other set is kept.`, (c) => adminResetFinds(c, null))}
              className="h-9 rounded-full border border-[#ff9c9c]/40 px-3 text-xs text-[#ffb4b4] hover:bg-[#ff9c9c]/10"
            >
              Restart hunt for everyone
            </button>
          </div>
          <ul className="mt-3 divide-y divide-snow/10">
            {players?.length === 0 && <li className="py-3 text-sm text-snow-dim">Nobody has entered yet.</li>}
            {players?.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                <span className="font-mono text-xs text-snow-dim">
                  🎅 {p.found}/{SANTA_COUNT}{p.golden ? " ⭐" : ""} · 🎄 {p.ornaments} · {new Date(p.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </span>
                <button
                  type="button"
                  disabled={p.found === 0 && !p.golden}
                  onClick={() => act(`Reset ${p.name}'s Set ${layout} Santa finds?`, (c) => adminResetFinds(c, p.id))}
                  className="h-9 rounded-full border border-snow/20 px-3 text-xs hover:bg-snow/10 disabled:opacity-40"
                >
                  Reset finds
                </button>
                <button
                  type="button"
                  onClick={() => act(`Delete ${p.name}? Their finds and ornaments are removed too. They can enter again later as a new player.`, (c) => adminDeletePlayer(c, p.id))}
                  className="h-9 rounded-full border border-[#ff9c9c]/40 px-3 text-xs text-[#ffb4b4] hover:bg-[#ff9c9c]/10"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.22em] text-snow-dim">Ornaments · {list.length}</h3>
          <ul className="mt-3 divide-y divide-snow/10">
            {list.length === 0 && <li className="py-3 text-sm text-snow-dim">No ornaments yet.</li>}
            {list.map((o) => (
              <li key={o.anchor_key} className="flex items-start gap-3 py-3">
                <span className="mt-1.5 size-3 shrink-0 rounded-full" style={{ background: o.color }} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm">“{o.message}”</p>
                  <p className="mt-0.5 font-mono text-[11px] text-snow-dim">
                    {o.name} · {o.anchor_key} · {KIND_LABEL[o.kind]}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => act(`Remove ${o.name}'s ornament from ${o.anchor_key}?`, (c) => adminDeleteOrnament(c, o.anchor_key))}
                  className="h-9 shrink-0 rounded-full border border-[#ff9c9c]/40 px-3 text-xs text-[#ffb4b4] hover:bg-[#ff9c9c]/10"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>

        <AdminOmikuji onError={setError} />
      </div>
    </dialog>
  );
}
