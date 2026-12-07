"use client";

import Link from "next/link";
import Lenis from "lenis";
import { useEffect, useState, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { Stage, Wordmark } from "./stage";
import { Flake } from "./flake";
import { seedFromText } from "@/features/tree/snowflake";
import { daysUntilChristmas, demoEvent, zonedDate } from "@/lib/event";

const EASE = [0.16, 1, 0.3, 1] as const;

export default function Landing() {
  const reduce = useReducedMotion();

  useEffect(() => {
    if (reduce) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.085, anchors: true });
    return () => lenis.destroy();
  }, [reduce]);

  return (
    <>
      <Stage mode="hero" />
      <TopBar />
      <Rail />
      <main className="relative z-10">
        <Hero />
        <Chapter id="wish" n="01" title="Every wish is a *snowflake*">
          <p>
            No two alike. Your words are folded and cut into a paper snowflake only they could make, then hung on a branch
            — live on every screen in the room.
          </p>
          <WishFlake />
          <WishCards />
        </Chapter>
        <Chapter id="doors" n="02" title="Twenty-five *doors*">
          <p>
            A present unlocks each midnight, Tokyo time. Riddles, a treasure hunt, a reindeer arrival, a snowball toss.
            Missed a day? It waits for you.
          </p>
          <Doors />
        </Chapter>
        <Chapter id="star" n="03" title="The snowflake is *missing*" accent>
          <p>
            Somewhere between the first door and the last, the great snowflake vanished from the top of the tree. Five
            clues. One deduction. On the 25th the culprit is revealed — and a wave of frost brings it home.
          </p>
        </Chapter>
        <Finale />
      </main>
    </>
  );
}

function TopBar() {
  return (
    <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b from-night/85 via-night/40 to-transparent px-5 pb-8 pt-4 sm:px-8 sm:pt-6">
      <Link href="/" aria-label="TreeVerse home">
        <Wordmark />
      </Link>
      <div className="flex items-center gap-3">
        {demoEvent.isDemo && (
          <span className="hidden rounded-full border border-snow/15 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-snow-dim sm:inline">
            Demo tree
          </span>
        )}
        <Link
          href={`/e/${demoEvent.slug}`}
          className="glass inline-flex h-11 items-center rounded-full px-5 text-sm font-medium transition-colors hover:bg-snow/10"
        >
          Enter
        </Link>
      </div>
    </header>
  );
}

const CHAPTERS = ["Intro", "Wish", "Doors", "Flake", "Join"];

function Rail() {
  const { scrollYProgress } = useScroll();
  const fill = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  return (
    <nav aria-label="Chapters" className="fixed right-6 top-1/2 z-30 hidden -translate-y-1/2 lg:block">
      <div className="relative h-56 w-px bg-snow/15">
        <motion.div style={{ scaleY: fill }} className="absolute inset-0 origin-top bg-gradient-to-b from-gold to-gold" />
      </div>
      <ol className="absolute -left-16 top-0 flex h-56 flex-col justify-between text-right font-mono text-[10px] uppercase tracking-[0.2em] text-snow-dim/70">
        {CHAPTERS.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
    </nav>
  );
}

/** Word-by-word blur-rise reveal. `*text*` renders as gold italic.
 *  The heading observes visibility; words are clipped children, so they can't observe themselves. */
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
        <span key={k} aria-hidden className="inline-block overflow-hidden pb-[0.12em] align-bottom">
          <motion.span
            className={`inline-block ${italic ? "shimmer pr-[0.08em] italic" : ""}`}
            custom={k}
            variants={{
              hidden: { y: "105%", opacity: 0, filter: "blur(10px)" },
              show: (k: number) => ({
                y: "0%",
                opacity: 1,
                filter: "blur(0px)",
                transition: { duration: 1.15, ease: EASE, delay: delay + k * 0.055 },
              }),
            }}
          >
            {w}
          </motion.span>
          {" "}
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
      viewport={{ once: true, amount: 0.4 }}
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
        href={`/e/${demoEvent.slug}`}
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

function Hero() {
  const nights = useNights();
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 600], [0, -120]);
  const opacity = useTransform(scrollY, [0, 450], [1, 0]);
  return (
    <motion.section
      style={{ y, opacity }}
      className="flex min-h-svh flex-col justify-end px-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-8 md:justify-center md:pb-0 lg:px-16"
    >
      <div className="max-w-[44rem] rounded-3xl bg-gradient-to-t from-night/80 to-transparent pt-24 md:bg-none md:pt-0">
        <FadeUp className="mb-6 flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-[0.24em] text-snow-dim">
          <span>
            {demoEvent.team.en} · <span lang="ja">{demoEvent.team.ja}</span>
          </span>
          {nights !== null && (
            <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1 text-gold">
              <span className="size-1.5 animate-pulse rounded-full bg-gold" />
              {nights === 0 ? "Merry Christmas" : `${nights} night${nights === 1 ? "" : "s"} to go`}
            </span>
          )}
        </FadeUp>
        <Reveal
          as="h1"
          text="A tree made of *light,* hung with everyone's *wishes.*"
          className="font-display text-[clamp(2.9rem,8.2vw,6.4rem)] leading-[0.94] tracking-[-0.025em] text-glow"
          delay={0.2}
        />
        <FadeUp delay={0.9} className="mt-7 max-w-md text-[15px] leading-relaxed text-snow-dim sm:text-base">
          Scan the code beside the real tree, step inside its digital twin, and leave something that glows for the whole
          office.
        </FadeUp>
        <FadeUp delay={1.1} className="mt-9 flex flex-wrap items-center gap-5">
          <PrimaryCTA>Step inside</PrimaryCTA>
          <a href="#wish" className="group inline-flex h-11 items-center gap-2 text-sm text-snow-dim hover:text-snow">
            How it works
            <span className="inline-block transition-transform duration-500 group-hover:translate-y-1">↓</span>
          </a>
        </FadeUp>
      </div>
    </motion.section>
  );
}

function Chapter({ id, n, title, accent, children }: { id: string; n: string; title: string; accent?: boolean; children: ReactNode }) {
  return (
    <section id={id} className="flex min-h-[115svh] items-end px-5 pb-16 sm:px-8 md:items-center md:pb-0 lg:px-16">
      <div className="w-full max-w-xl rounded-[2rem] bg-gradient-to-t from-night via-night/90 to-transparent pt-20 md:bg-none md:pt-0">
        <FadeUp className="mb-5 flex items-center gap-4 font-mono text-[11px] uppercase tracking-[0.3em] text-snow-dim">
          <span className={accent ? "text-frost" : "text-gold"}>{n}</span>
          <span className="h-px w-12 bg-snow/20" />
        </FadeUp>
        <Reveal text={title} className="font-display text-[clamp(2.4rem,6vw,4.6rem)] leading-[0.98] tracking-[-0.02em]" />
        <FadeUp delay={0.25} className="mt-6 space-y-8 text-[15px] leading-relaxed text-snow-dim sm:text-base">
          {children}
        </FadeUp>
      </div>
    </section>
  );
}

const SAMPLE_WISHES = [
  { text: "Hot cocoa for the whole floor on Friday.", who: "Example", r: -2 },
  { text: "来年もよろしくお願いします！", who: "Example", r: 1.5 },
  { text: "May the printer finally rest in peace.", who: "Example", r: -0.5 },
];

function WishCards() {
  const reduce = useReducedMotion();
  return (
    <div className="hidden flex-wrap gap-3 sm:flex">
      {SAMPLE_WISHES.map((w, i) => (
        <motion.figure
          key={w.text}
          initial={{ opacity: 0, y: 30, rotate: 0 }}
          whileInView={{ opacity: 1, y: 0, rotate: w.r }}
          viewport={{ once: true }}
          transition={{ duration: 1, ease: EASE, delay: 0.3 + i * 0.12 }}
          className="glass max-w-[15rem] rounded-2xl px-4 py-3"
        >
          <motion.div
            animate={reduce ? undefined : { y: [0, -4, 0] }}
            transition={{ duration: 4 + i, repeat: Infinity, ease: "easeInOut" }}
          >
            <Flake seed={seedFromText(w.text)} className="mb-2 size-7 text-ice/80" />
            <blockquote className="font-display text-lg leading-snug text-snow">“{w.text}”</blockquote>
            <figcaption className="mt-2 font-mono text-[10px] uppercase tracking-[0.2em] text-snow-dim/70">{w.who}</figcaption>
          </motion.div>
        </motion.figure>
      ))}
    </div>
  );
}

const WISH_MAX = 240;

/** Live preview: type a wish, watch its snowflake cut itself. Nothing is saved or sent. */
function WishFlake() {
  const [text, setText] = useState("");
  const [seedText, setSeedText] = useState("A white Christmas for everyone");
  useEffect(() => {
    if (!text.trim()) return;
    const t = setTimeout(() => setSeedText(text.trim()), 280);
    return () => clearTimeout(t);
  }, [text]);
  const seed = seedFromText(seedText);
  return (
    <div className="glass flex items-center gap-5 rounded-3xl p-4 sm:p-5">
      <div className="relative grid size-28 shrink-0 place-items-center sm:size-32">
        <div className="absolute inset-2 rounded-full bg-[radial-gradient(closest-side,rgb(191_224_255/0.28),transparent)]" />
        <Flake key={seed} seed={seed} draw className="relative size-full text-snow drop-shadow-[0_0_12px_rgb(191_224_255/0.7)]" title="Your wish as a snowflake" />
      </div>
      <div className="min-w-0 flex-1">
        <label htmlFor="wish-try" className="font-mono text-[10px] uppercase tracking-[0.22em] text-gold">
          Try it · preview only
        </label>
        <textarea
          id="wish-try"
          rows={2}
          maxLength={WISH_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a wish…"
          className="mt-2 w-full resize-none rounded-xl border border-snow/15 bg-night/40 px-3 py-2 text-[15px] text-snow placeholder:text-snow-dim/60 focus:border-ice/60 focus:outline-none"
        />
        <p className="mt-1 flex justify-between text-[11px] text-snow-dim/70">
          <span>Not saved. Hanging it needs sign-in.</span>
          <span className="font-mono">
            {text.length}/{WISH_MAX}
          </span>
        </p>
      </div>
    </div>
  );
}

function Doors() {
  const [today, setToday] = useState(0);
  useEffect(() => {
    const { m, d } = zonedDate(new Date(), demoEvent.timezone);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client clock only for this decorative preview
    setToday(m === 12 ? Math.min(d, 25) : 0);
  }, []);
  return (
    <div className="grid w-full max-w-sm grid-cols-5 gap-2" aria-label="Advent calendar preview, not interactive">
      {Array.from({ length: 25 }, (_, i) => i + 1).map((d) => {
        const open = d <= today;
        return (
          <motion.div
            key={d}
            initial={{ opacity: 0, scale: 0.6, rotateX: -60 }}
            whileInView={{ opacity: 1, scale: 1, rotateX: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.9, ease: EASE, delay: 0.2 + ((d - 1) % 5) * 0.06 + Math.floor((d - 1) / 5) * 0.06 }}
            className={`relative grid aspect-square place-items-center rounded-xl border font-display text-xl ${
              d === today
                ? "border-gold/70 bg-gold/15 text-gold shadow-[0_0_30px_-4px_rgb(191_224_255/0.6)]"
                : open
                  ? "border-snow/20 bg-snow/[0.06] text-snow"
                  : "border-snow/10 text-snow-dim/50"
            }`}
          >
            {d}
            {d === 25 && <span className="absolute right-1.5 top-1 text-[10px] text-gold">✦</span>}
          </motion.div>
        );
      })}
    </div>
  );
}

function Finale() {
  return (
    <section className="flex min-h-[120svh] flex-col items-center justify-end px-5 pb-[max(3rem,env(safe-area-inset-bottom))] text-center">
      <Reveal
        text="Let it *snow.*"
        className="font-display text-[clamp(3rem,10vw,8rem)] leading-[0.9] tracking-[-0.03em] text-glow"
      />
      <FadeUp delay={0.3} className="mt-6 max-w-md text-snow-dim [text-shadow:0_2px_18px_rgb(3_9_7/0.95)]">
        The tree is waiting, and it gets snowier every day until Christmas. Your first snowflake takes less than a minute.
      </FadeUp>
      <FadeUp delay={0.45} className="mt-10">
        <PrimaryCTA>Step inside the tree</PrimaryCTA>
      </FadeUp>
      <footer className="mt-24 font-mono text-[10px] uppercase leading-relaxed tracking-[0.2em] text-snow-dim/60">
        TreeVerse · Team Snowflake · demo build · procedural placeholder, not the scanned tree
      </footer>
    </section>
  );
}
