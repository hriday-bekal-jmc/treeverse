// ponytail: static demo event until Phase 1 moves events into Postgres (spec §8 `events`).
export const demoEvent = {
  slug: "demo",
  title: "TreeVerse",
  team: { en: "Team Snowflake", ja: "チーム・スノーフレーク" },
  subtitle: "Office Christmas",
  timezone: "Asia/Tokyo",
  isDemo: true,
} as const;

/** Calendar date (YYYY-MM-DD parts) of `now` in `timeZone`. */
export function zonedDate(now: Date, timeZone: string) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return { y, m, d };
}

/** Whole days from today (in the event zone) until the next Dec 25; 0 on Christmas Day. */
export function daysUntilChristmas(now: Date, timeZone: string) {
  const { y, m, d } = zonedDate(now, timeZone);
  const today = Date.UTC(y, m - 1, d);
  let target = Date.UTC(y, 11, 25);
  if (target < today) target = Date.UTC(y + 1, 11, 25);
  return Math.round((target - today) / 86_400_000);
}

/** Advent day in the event zone: 0 before December, 1–25 through December, 25 after (holiday season). */
export function adventDay(now: Date, timeZone: string) {
  const { m, d } = zonedDate(now, timeZone);
  if (m === 12) return Math.min(d, 25);
  return m === 1 ? 25 : 0;
}

/** Cosmetic only: how much cotton snow has settled on the tree (0.3 on day 0 → 1 on day 25). */
export const snowCoverage = (day: number) => 0.3 + 0.7 * (Math.min(Math.max(day, 0), 25) / 25);
