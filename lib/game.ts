// Talks to the game tables in Supabase (supabase/migrations/*_game.sql). Reads are plain selects; every
// write is an RPC that validates on the server. Nothing here is faked: without the env vars the game is off.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const backendReady = !!(URL && KEY);

let client: SupabaseClient | null = null;
function db() {
  if (!backendReady) throw new GameError("offline");
  client ??= createClient(URL!, KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export type Player = { id: string; name: string };
export type OrnamentKind = "bauble" | "star" | "bell";
export type Ornament = { anchor_key: string; kind: OrnamentKind; color: string; message: string; created_at: string; player_id: string; name: string };
export type LeaderRow = { name: string; found: number; reached_at: string; rank: number; golden: boolean };
export type OmikujiRank = "daikichi" | "chukichi" | "shokichi" | "kichi" | "suekichi";
export const OMIKUJI_RANKS: OmikujiRank[] = ["daikichi", "chukichi", "shokichi", "kichi", "suekichi"];
export type Omikuji = { id: number; rank: OmikujiRank; text_ja: string; text_en: string | null };
export const OMIKUJI_MAX = 160;

/** Used when the game server isn't connected or has no slips (same as the ones the migration seeds). */
export const DEFAULT_OMIKUJI: Omikuji[] = [
  { id: -1, rank: "daikichi", text_ja: "金曜日、受信トレイが空っぽになるでしょう。", text_en: "Your inbox will be empty by Friday." },
  { id: -2, rank: "chukichi", text_ja: "誰かがオフィスにお菓子を持ってきてくれます。", text_en: "Someone will bring snacks to the office." },
  { id: -3, rank: "chukichi", text_ja: "次の会議は5分早く終わります。", text_en: "Your next meeting ends five minutes early." },
  { id: -4, rank: "shokichi", text_ja: "デプロイは一発で通ります。たぶん。", text_en: "Your next deploy passes first time. Probably." },
  { id: -5, rank: "kichi", text_ja: "温かい飲み物が、いつもより美味しく感じられる一日です。", text_en: "A day when warm drinks taste better than usual." },
];

export const SANTA_COUNT = 10;
export const ORNAMENT_LIMIT = 3;
export const MESSAGE_MAX = 240;

const MESSAGES: Record<string, string> = {
  offline: "The game server isn't connected yet.",
  name_invalid: "Names need 2–40 characters.",
  player_unknown: "We couldn't find your account. Enter your name again.",
  anchor_taken: "Someone just hung an ornament on this branch. Pick another one.",
  limit_reached: `You've hung all ${ORNAMENT_LIMIT} of your ornaments.`,
  message_invalid: `Write a message (up to ${MESSAGE_MAX} characters).`,
  ornament_invalid: "That ornament can't go there.",
  santa_invalid: "That isn't one of the Santas.",
  name_reserved: "That name is reserved.",
  admin_denied: "Wrong passcode, or too many tries (wait 15 minutes).",
  layout_invalid: "There are two sets of Santa spots: 1 or 2.",
  omikuji_invalid: `A slip needs a rank and Japanese text (up to ${OMIKUJI_MAX} characters).`,
};

export class GameError extends Error {
  constructor(public code: string) {
    super(MESSAGES[code] ?? "Something went wrong. Check your connection and try again.");
  }
}

async function call<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new GameError(error.message);
  return data as T;
}

export const enter = (name: string) => call<Player & { new: boolean }>(db().rpc("enter", { p_name: name }));

export const findSanta = (player: string, santa: number) => call<number>(db().rpc("find_santa", { p_player: player, p_santa: santa }));

export const placeOrnament = (player: string, o: { anchor: string; kind: OrnamentKind; color: string; message: string }) =>
  call(db().rpc("place_ornament", { p_player: player, p_anchor: o.anchor, p_kind: o.kind, p_color: o.color, p_message: o.message }));

/** finds in the given set; `*` so a database from before per-set finds (no layout column = all set 1) still reads */
export const myFinds = async (player: string, layout: 1 | 2) =>
  (await call<{ santa: number; layout?: number }[]>(db().from("santa_finds").select("*").eq("player_id", player)))
    .filter((r) => (r.layout ?? 1) === layout)
    .map((r) => r.santa);

export const playerExists = async (player: string) =>
  (await call<{ id: string }[]>(db().from("players").select("id").eq("id", player))).length > 0;

export const catchGoldenSanta = (player: string) => call<boolean>(db().rpc("catch_golden_santa", { p_player: player }));

export const hasGolden = async (player: string) =>
  (await call<{ player_id: string }[]>(db().from("golden_santa").select("player_id").eq("player_id", player))).length > 0;

/** which set of hidden-Santa spots is live (1 or 2; admin switches it) */
export const santaLayout = async () =>
  ((await call<{ santa_layout: number }[]>(db().from("game_settings").select("santa_layout")))[0]?.santa_layout ?? 1) as 1 | 2;
export const omikujiList = () => call<Omikuji[]>(db().from("omikuji").select("id, rank, text_ja, text_en").order("id"));

export const allOrnaments = () => call<Ornament[]>(db().from("tree_ornaments").select("*"));

export const leaderboard = () => call<LeaderRow[]>(db().from("leaderboard").select("*").order("rank"));

/* ───────── admin (every call re-checks the passcode on the server) ───────── */

/** Typing this name opens the admin passcode prompt; the passcode, not the name, grants admin. */
export const isAdminName = (name: string) => name.replace(/\s+/g, "").toLowerCase() === "hridaybekaladmin";

export type AdminPlayer = { id: string; name: string; created_at: string; found: number; ornaments: number; golden: boolean };

async function admin<T = true>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await call<{ ok?: T; error?: string }>(db().rpc(fn, args));
  if (r.error) throw new GameError(r.error);
  return r.ok as T;
}

export const adminCheck = (code: string) => admin("admin_check", { p_code: code });
export const adminPlayers = (code: string) => admin<AdminPlayer[]>("admin_players", { p_code: code });
export const adminDeleteOrnament = (code: string, anchor: string) => admin("admin_delete_ornament", { p_code: code, p_anchor: anchor });
/** player null = everyone */
export const adminResetFinds = (code: string, player: string | null) => admin("admin_reset_finds", { p_code: code, p_player: player });
export const adminDeletePlayer = (code: string, player: string) => admin("admin_delete_player", { p_code: code, p_player: player });
/** id null = new slip; text_en optional (blank = show the Japanese) */
export const adminSaveOmikuji = (code: string, o: { id: number | null; rank: OmikujiRank; text_ja: string; text_en: string }) =>
  admin("admin_save_omikuji", { p_code: code, p_id: o.id, p_rank: o.rank, p_ja: o.text_ja, p_en: o.text_en });
export const adminSetSantaLayout = (code: string, layout: 1 | 2) => admin("admin_set_santa_layout", { p_code: code, p_layout: layout });
export const adminDeleteOmikuji = (code: string, id: number) => admin("admin_delete_omikuji", { p_code: code, p_id: id });
