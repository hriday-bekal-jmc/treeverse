"use client";

import Link from "next/link";
import Lenis from "lenis";
import { useEffect, useState, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { Stage, Wordmark } from "./stage";
import { daysUntilChristmas, demoEvent } from "@/lib/event";
import { backendReady, leaderboard, SANTA_COUNT, type LeaderRow } from "@/lib/game";
import { refresh } from "@/stores/game";
import { leaderScroll } from "@/stores/viewer";
import { useT } from "@/lib/i18n";
import { LangToggle } from "./lang-toggle";

const EASE = [0.16, 1, 0.3, 1] as const;
const ENTER = `/e/${demoEvent.slug}`;

export default function Landing() {
  const reduce = useReducedMotion();

  useEffect(() => {
    if (reduce) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.085, anchors: true });
    return () => lenis.destroy();
  }, [reduce]);

  // the tree behind the page shows everyone's ornaments
  useEffect(() => void refresh(), []);

  return (
    <>
      <Stage mode="hero" />
      <TopBar />
      <main className="relative z-10">
        <Hero />
        <Snow />
      </main>
    </>
  );
}

function TopBar() {
  const t = useT();
  return (
    <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b from-night/85 via-night/40 to-transparent px-5 pb-8 pt-4 sm:px-8 sm:pt-6">
      <Link href="/" aria-label={t.home}>
        <Wordmark />
      </Link>
      <div className="flex items-center gap-2">
        <LangToggle />
        <Link href={ENTER} className="glass inline-flex h-11 items-center rounded-full px-5 text-sm font-medium transition-colors hover:bg-snow/10">
          {t.enter}
        </Link>
      </div>
    </header>
  );
}

/** Word-by-word blur-rise reveal. `*text*` renders as shimmering italic. */
function Reveal({ text, as = "h2", className = "", delay = 0 }: { text: string; as?: "h1" | "h2"; className?: string; delay?: number }) {
  const Tag = as === "h1" ? motion.h1 : motion.h2;
  let i = 0;
  const parts = text.split("*").flatMap((seg, s) =>
    seg
      .split(" ")
      .filter(Boolean)
      .map((w) => ({ w, italic: s % 2 === 1, k: i++ })),
  );
  return (
    <Tag className={className} aria-label={text.replaceAll("*", "")} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.3 }}>
      {parts.map(({ w, italic, k }) => (
        <span key={k} aria-hidden className="mr-[0.22em] inline-block overflow-hidden pb-[0.12em] align-bottom last:mr-0">
          <motion.span
            className={`inline-block ${italic ? "shimmer pr-[0.08em] italic" : ""}`}
            custom={k}
            variants={{
              hidden: { y: "105%", opacity: 0, filter: "blur(10px)" },
              show: (k: number) => ({
                y: "0%",
                opacity: 1,
                filter: "blur(0px)",
                transition: { duration: 1.15, ease: EASE, delay: delay + k * 0.08 },
              }),
            }}
          >
            {w}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

function FadeUp({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 1.2, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Pulls toward the pointer on fine pointers; inert on touch. */
function Magnetic({ children }: { children: ReactNode }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 220, damping: 18 });
  const sy = useSpring(y, { stiffness: 220, damping: 18 });
  return (
    <motion.div
      style={{ x: sx, y: sy }}
      className="inline-block"
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - r.left - r.width / 2) * 0.3);
        y.set((e.clientY - r.top - r.height / 2) * 0.4);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.div>
  );
}

function PrimaryCTA({ children }: { children: ReactNode }) {
  return (
    <Magnetic>
      <Link
        href={ENTER}
        className="group relative inline-flex h-14 items-center gap-3 overflow-hidden rounded-full bg-snow pl-7 pr-2 text-[15px] font-medium text-night shadow-[0_0_60px_-10px_rgb(191_224_255/0.7)]"
      >
        <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/70 to-transparent transition-transform duration-1000 ease-out group-hover:translate-x-full" />
        <span className="relative">{children}</span>
        <span className="relative grid size-10 place-items-center rounded-full bg-night text-snow transition-transform duration-500 ease-out group-hover:rotate-[-45deg]">
          →
        </span>
      </Link>
    </Magnetic>
  );
}

function useNights() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setN(daysUntilChristmas(new Date(), demoEvent.timezone));
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);
  return n;
}

/** Team name over the slowly turning tree. */
function Hero() {
  const t = useT();
  const nights = useNights();
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 600], [0, -100]);
  const opacity = useTransform(scrollY, [0, 450], [1, 0]);
  return (
    <motion.section style={{ y, opacity }} className="flex min-h-svh flex-col items-center justify-end px-5 pb-[max(2rem,env(safe-area-inset-bottom))] text-center">
      <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-0 -z-10 h-[45svh] bg-gradient-to-t from-night/90 via-night/50 to-transparent" />
      <div className="px-4">
        <Reveal
          as="h1"
          text="Team *Snowflake*"
          className="font-display text-[clamp(3.4rem,11vw,8.5rem)] leading-[0.9] tracking-[-0.03em] text-glow"
          delay={0.3}
        />
        <FadeUp delay={0.9} className="mt-4 flex flex-wrap items-center justify-center gap-3 font-mono text-[11px] uppercase tracking-[0.24em] text-snow [text-shadow:0_1px_12px_rgb(1_4_13)]">
          <span lang="ja">{demoEvent.team.ja}</span>
          {nights !== null && (
            <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1 text-gold">
              <span className="size-1.5 animate-pulse rounded-full bg-gold" />
              {t.nights(nights)}
            </span>
          )}
        </FadeUp>
      </div>
      <motion.span
        aria-hidden
        animate={{ y: [0, 6, 0] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
        className="mt-8 text-snow-dim/70"
      >
        ↓
      </motion.span>
    </motion.section>
  );
}

/** Let it snow + the Santa hunt leaderboard. */
function Snow() {
  const t = useT();
  return (
    <section className="flex min-h-svh flex-col items-center justify-center gap-14 px-5 pb-[max(3rem,env(safe-area-inset-bottom))] pt-24 lg:flex-row lg:items-center lg:justify-between lg:px-20">
      <div className="text-center lg:text-left">
        <Reveal key={t.letItSnow} text={t.letItSnow} className="font-display text-[clamp(3rem,10vw,7.5rem)] leading-[0.9] tracking-[-0.03em] text-glow" />
        <FadeUp delay={0.3} className="mt-10">
          <PrimaryCTA>{t.stepInside}</PrimaryCTA>
        </FadeUp>
      </div>
      <FadeUp delay={0.2} className="w-full max-w-md">
        <Leaderboard />
      </FadeUp>
    </section>
  );
}

function Leaderboard() {
  const t = useT();
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!backendReady) return;
    let live = true;
    const load = () =>
      leaderboard().then(
        (r) => {
          if (!live) return;
          setRows(r);
          setFailed(false);
        },
        () => live && setFailed(true),
      );
    void load();
    const id = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(id);
      leaderScroll.p = 0;
    };
  }, []);

  return (
    <div className="glass glass-solid rounded-3xl p-6" aria-labelledby="lb-title">
      <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-gold">{t.santaHunt}</p>
      <h2 id="lb-title" className="mt-1 font-display text-3xl">
        {t.leaderboard}
      </h2>
      <p className="mt-1 text-sm text-snow-dim">
        {t.lbIntro(SANTA_COUNT)}
      </p>
      {!backendReady ? (
        <p className="mt-5 text-sm text-snow-dim">{t.lbOffline}</p>
      ) : failed && !rows ? (
        <p className="mt-5 text-sm text-snow-dim">{t.lbFailed}</p>
      ) : rows === null ? (
        <p className="mt-5 text-sm text-snow-dim">{t.loading}</p>
      ) : rows.length === 0 ? (
        <p className="mt-5 text-sm text-snow-dim">{t.lbEmpty}</p>
      ) : (
        // everyone, not a top 10: the list scrolls once it's long
        // data-lenis-prevent: the wheel scrolls this list, not the page; its scroll turns the tree behind (Scene HeroRig)
        <ol
          data-lenis-prevent
          onScroll={(e) => {
            const el = e.currentTarget;
            leaderScroll.p = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
          }}
          className="mt-5 max-h-[26rem] space-y-1.5 overflow-y-auto overscroll-contain pr-1"
          tabIndex={0}
          aria-label={t.leaderboard}
        >
          {rows.map((r) => (
            <li
              key={r.name}
              className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${r.rank === 1 ? "bg-gold/15 text-snow" : "bg-snow/[0.04]"}`}
            >
              <span className={`w-6 text-center font-mono text-sm ${r.rank <= 3 ? "text-gold" : "text-snow-dim"}`}>{r.rank}</span>
              <span className="min-w-0 flex-1 truncate">
                {r.name}
                {r.golden && (
                  <span title={t.golden} aria-label={t.golden} className="ml-1.5">
                    ⭐
                  </span>
                )}
              </span>
              <span className="font-mono text-sm tabular-nums">
                {r.found}
                <span className="text-snow-dim">/{SANTA_COUNT}</span> {r.found >= SANTA_COUNT ? "🏆" : "🎅"}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
