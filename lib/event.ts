// ponytail: static demo event until Phase 1 moves events into Postgres (spec §8 `events`).
export const demoEvent = {
  slug: "demo",
  title: "TreeVerse",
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
