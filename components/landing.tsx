"use client";

import Link from "next/link";
import Lenis from "lenis";
import { useEffect, useState, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { Stage, Wordmark } from "./stage";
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
        <Chapter id="wish" n="01" title="Hang a *wish*">
          <p>
            Pick an ornament, choose a branch, write up to 240 characters. Once approved, it lights up on every screen in
            the room — live, no refresh.
          </p>
          <WishCards />
        </Chapter>
        <Chapter id="doors" n="02" title="Twenty-five *doors*">
          <p>
            A present unlocks each midnight, Tokyo time. Riddles, a treasure hunt, a reindeer arrival, a snowball toss.
            Missed a day? It waits for you.
          </p>
          <Doors />
        </Chapter>
        <Chapter id="star" n="03" title="The star is *missing*" accent>
          <p>
            Somewhere between the first door and the last, the star went dark. Five clues. One deduction. On the 25th,
            the culprit is revealed — and the light comes back.
          </p>
        </Chapter>
        <Finale />
      </main>
    </>
  );
}

function TopBar() {
  return (
    <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between px-5 py-4 sm:px-8 sm:py-6">
      <Link href="/" aria-label="TreeVerse home">
        <Wordmark />
      </Link>
      <div className="flex items-center gap-3">
        {demoEvent.isDemo && (
          <span className="hidden rounded-full border border-cream/15 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-cream-dim sm:inline">
            Demo tree
          </span>
        )}
        <Link
          href={`/e/${demoEvent.slug}`}
          className="glass inline-flex h-11 items-center rounded-full px-5 text-sm font-medium transition-colors hover:bg-cream/10"
        >
          Enter
        </Link>
      </div>
    </header>
  );
}

const CHAPTERS = ["Intro", "Wish", "Doors", "Star", "Join"];

function Rail() {
  const { scrollYProgress } = useScroll();
  const fill = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  return (
    <nav aria-label="Chapters" className="fixed right-6 top-1/2 z-30 hidden -translate-y-1/2 lg:block">
      <div className="relative h-56 w-px bg-cream/15">
        <motion.div style={{ scaleY: fill }} className="absolute inset-0 origin-top bg-gradient-to-b from-gold to-amber" />
      </div>
      <ol className="absolute -left-16 top-0 flex h-56 flex-col justify-between text-right font-mono text-[10px] uppercase tracking-[0.2em] text-cream-dim/70">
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
        className="group relative inline-flex h-14 items-center gap-3 overflow-hidden rounded-full bg-cream pl-7 pr-2 text-[15px] font-medium text-night shadow-[0_0_60px_-10px_rgb(255_179_71/0.7)]"
      >
        <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/70 to-transparent transition-transform duration-1000 ease-out group-hover:translate-x-full" />
        <span className="relative">{children}</span>
        <span className="relative grid size-10 place-items-center rounded-full bg-night text-cream transition-transform duration-500 ease-out group-hover:rotate-[-45deg]">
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
        <FadeUp className="mb-6 flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-[0.24em] text-cream-dim">
          <span>{demoEvent.subtitle} · Advent edition</span>
          {nights !== null && (
            <span className="inline-flex items-center gap-2 rounded-full border border-amber/30 bg-amber/10 px-3 py-1 text-amber">
              <span className="size-1.5 animate-pulse rounded-full bg-amber" />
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
        <FadeUp delay={0.9} className="mt-7 max-w-md text-[15px] leading-relaxed text-cream-dim sm:text-base">
          Scan the code beside the real tree, step inside its digital twin, and leave something that glows for the whole
          office.
        </FadeUp>
        <FadeUp delay={1.1} className="mt-9 flex flex-wrap items-center gap-5">
          <PrimaryCTA>Step inside</PrimaryCTA>
          <a href="#wish" className="group inline-flex h-11 items-center gap-2 text-sm text-cream-dim hover:text-cream">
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
        <FadeUp className="mb-5 flex items-center gap-4 font-mono text-[11px] uppercase tracking-[0.3em] text-cream-dim">
          <span className={accent ? "text-cranberry" : "text-amber"}>{n}</span>
          <span className="h-px w-12 bg-cream/20" />
        </FadeUp>
        <Reveal text={title} className="font-display text-[clamp(2.4rem,6vw,4.6rem)] leading-[0.98] tracking-[-0.02em]" />
        <FadeUp delay={0.25} className="mt-6 space-y-8 text-[15px] leading-relaxed text-cream-dim sm:text-base">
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
    <div className="flex flex-wrap gap-3">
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
            <blockquote className="font-display text-lg leading-snug text-cream">“{w.text}”</blockquote>
            <figcaption className="mt-2 font-mono text-[10px] uppercase tracking-[0.2em] text-cream-dim/70">{w.who}</figcaption>
          </motion.div>
        </motion.figure>
      ))}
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
                ? "border-amber/70 bg-amber/15 text-amber shadow-[0_0_30px_-4px_rgb(255_179_71/0.6)]"
                : open
                  ? "border-cream/20 bg-cream/[0.06] text-cream"
                  : "border-cream/10 text-cream-dim/50"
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
        text="Leave a little *light.*"
        className="font-display text-[clamp(3rem,10vw,8rem)] leading-[0.9] tracking-[-0.03em] text-glow"
      />
      <FadeUp delay={0.3} className="mt-6 max-w-md text-cream-dim [text-shadow:0_2px_18px_rgb(3_9_7/0.95)]">
        The tree is waiting. It takes less than a minute to hang your first wish.
      </FadeUp>
      <FadeUp delay={0.45} className="mt-10">
        <PrimaryCTA>Step inside the tree</PrimaryCTA>
      </FadeUp>
      <footer className="mt-24 font-mono text-[10px] uppercase leading-relaxed tracking-[0.2em] text-cream-dim/60">
        TreeVerse · demo build · procedural placeholder, not the scanned tree
      </footer>
    </section>
  );
}
