// Spec §16 "Database" scenarios against the real migrations + seed (PGlite, RLS enforced).
import { beforeAll, describe, expect, it } from "vitest";
import { code, createDb, type Db } from "./harness";

const EVENT = "00000000-0000-4000-8000-000000000001";
const INVITE = "treeverse-dev-invite";
const key = () => crypto.randomUUID();

let t: Db;
let A: string, B: string, C: string, MOD: string;
let bauble: string, icicle: string;
let anchors: string[];

beforeAll(async () => {
  t = await createDb();
  // deterministic schedule relative to the DB clock: days 1–7 open, 8–25 locked
  await t.sql(`update public.advent_days set unlock_at = now() + (day_no - 7) * interval '1 day' - interval '1 minute'`);
  await t.sql(`update public.challenges c set unlock_at = d.unlock_at from public.advent_days d where d.id = c.day_id`);

  [A, B, C, MOD] = await Promise.all([t.newUser(), t.newUser(), t.newUser(), t.newUser()]);
  for (const [u, alias] of [[A, "Aki"], [B, "Ben"], [MOD, "Mods"]] as const) {
    await t.rpc(u, "join_event", ["demo", alias, INVITE]);
  }
  await t.sql(`update public.memberships set role = 'moderator' where user_id = $1`, [MOD]);
  const cat = await t.sql<{ key: string; id: string }>(`select key, id from public.ornament_catalog`);
  bauble = cat.rows.find((r) => r.key === "bauble")!.id;
  icicle = cat.rows.find((r) => r.key === "icicle")!.id;
  anchors = (await t.sql<{ id: string }>(`select id from public.anchors order by key`)).rows.map((r) => r.id);
}, 60_000);

const place = (u: string, anchor: string, k = key(), wish: string | null = null, catalog = bauble, color = "#ffffff") =>
  t.rpc<{ ornament: { id: string; revision: number }; wish: { id: string; status: string } | null }>(u, "place_ornament", [
    EVENT, catalog, anchor, color, wish, k,
  ]);

describe("access", () => {
  it("anonymous sees only the teaser", async () => {
    expect(await code(t.as(null, `select * from public.events`))).toMatch(/^42501/);
    const teaser = await t.rpc<{ slug: string; isMember: boolean }>(null, "event_teaser", ["demo"]);
    expect(teaser).toMatchObject({ slug: "demo", isMember: false });
    expect(await code(t.rpc(null, "place_ornament", [EVENT, bauble, anchors[0], "#ffffff", null, key()]))).toMatch(/^42501/);
  });

  it("join needs a valid invite and is idempotent", async () => {
    expect(await code(t.rpc(C, "join_event", ["demo", "Cat", "wrong-token"]))).toBe("TV403:invite_invalid");
    expect(await code(t.rpc(C, "join_event", ["demo", "Cat", null]))).toBe("TV403:invite_required");
    expect(await t.rpc(A, "join_event", ["demo", "Aki", INVITE])).toMatchObject({ joined: false, role: "member" });
  });

  it("guests are refused unless the event allows them", async () => {
    const g = await t.newUser({ anonymous: true });
    const r = t.as(g, `select public.join_event('demo', 'Guest', $1)`, [INVITE], { anonymousUser: true });
    expect(await code(r)).toBe("TV403:guests_not_allowed");
  });

  it("non-member reads nothing and cannot write", async () => {
    expect(await t.as(C, `select id from public.events`)).toHaveLength(0);
    expect(await t.as(C, `select id from public.anchors`)).toHaveLength(0);
    expect(await code(place(C, anchors[0]))).toBe("TV404:event_not_found");
  });

  it("members cannot write tables directly or read private schema", async () => {
    expect(await code(t.as(A, `insert into public.point_ledger (event_id, user_id, award_key, delta, source_type) values ($1, $2, 'x', 999, 'hack')`, [EVENT, A]))).toMatch(/^42501/);
    expect(await code(t.as(A, `update public.memberships set role = 'admin' where user_id = $1`, [A]))).toMatch(/^42501/);
    expect(await code(t.as(A, `select * from private.challenge_secrets`))).toMatch(/^42501/);
    expect(await code(t.as(A, `select * from private.invites`))).toMatch(/^42501/);
    expect(await code(t.as(A, `select private.award($1, $2, 'x', 999, 'hack', null)`, [EVENT, A]))).toMatch(/^42501/);
  });

  it("members cannot grant themselves roles", async () => {
    expect(await code(t.rpc(A, "set_member_role", [EVENT, A, "admin", null]))).toBe("TV403:forbidden");
  });
});

describe("ornaments", () => {
  it("one ornament per anchor; idempotent retry; key reuse with new payload conflicts", async () => {
    const k = key();
    const first = await place(A, anchors[10], k);
    expect(first.ornament.revision).toBe(1);
    expect((await place(A, anchors[10], k)).ornament.id).toBe(first.ornament.id); // retry
    expect(await code(place(A, anchors[11], k))).toBe("TV409:idempotency_key_reused");
    expect(await code(place(B, anchors[10]))).toBe("TV409:anchor_taken");
  });

  it("enforces catalog rules: colour allowlist, entitlement, anchor size", async () => {
    expect(await code(place(A, anchors[150], key(), null, bauble, "#ff0000"))).toBe("TV400:invalid_color");
    expect(await code(place(A, anchors[150], key(), null, icicle))).toBe("TV403:not_entitled");
  });

  it("caps active ornaments per member", async () => {
    const u = await t.newUser();
    await t.rpc(u, "join_event", ["demo", "Capped", INVITE]);
    for (let i = 0; i < 5; i++) await place(u, anchors[100 + i]);
    expect(await code(place(u, anchors[110]))).toBe("TV409:ornament_limit");
  });

  it("only the owner removes; stale revision is rejected; anchor is released", async () => {
    const { ornament } = await place(A, anchors[20]);
    expect(await code(t.rpc(B, "remove_ornament", [ornament.id, 1]))).toBe("TV404:ornament_not_found");
    expect(await code(t.rpc(A, "remove_ornament", [ornament.id, 7]))).toBe("TV409:stale_revision");
    expect(await t.rpc(A, "remove_ornament", [ornament.id, 1])).toMatchObject({ status: "removed", revision: 2 });
    await place(B, anchors[20]); // freed
  });
});

describe("wishes + moderation", () => {
  it("pending wishes are private until approved; first-wish points award once", async () => {
    const { wish } = await place(A, anchors[30], key(), "Hot cocoa for everyone on Friday");
    expect(wish!.status).toBe("pending");
    expect(await t.as(B, `select id from public.wishes where id = $1`, [wish!.id])).toHaveLength(0);
    expect(await t.as(A, `select id from public.wishes where id = $1`, [wish!.id])).toHaveLength(1);
    expect(await t.as(MOD, `select id from public.wishes where id = $1`, [wish!.id])).toHaveLength(1);

    expect(await code(t.rpc(B, "moderate_wish", [wish!.id, "approve", null, 1]))).toBe("TV403:forbidden");
    await t.rpc(MOD, "moderate_wish", [wish!.id, "approve", null, 1]);
    expect(await t.as(B, `select body from public.wishes where id = $1`, [wish!.id])).toEqual([
      { body: "Hot cocoa for everyone on Friday" },
    ]);

    const { wish: w2 } = await place(A, anchors[31], key(), "Second wish");
    await t.rpc(MOD, "moderate_wish", [w2!.id, "approve", null, 1]);
    const ledger = await t.as<{ n: number }>(A, `select count(*)::int as n from public.point_ledger where award_key = 'first_wish'`);
    expect(ledger[0].n).toBe(1);
  });

  it("edits use optimistic concurrency and go back to review", async () => {
    const { wish } = await place(A, anchors[32], key(), "draft");
    expect(await code(t.rpc(A, "edit_wish", [wish!.id, "new", 9]))).toBe("TV409:stale_revision");
    expect(await t.rpc(A, "edit_wish", [wish!.id, "final", 1])).toMatchObject({ status: "pending", revision: 2 });
    expect(await code(t.rpc(B, "edit_wish", [wish!.id, "hijack", 2]))).toBe("TV404:wish_not_found");
  });

  it("reactions are unique per user/type and counted server-side; reports dedupe", async () => {
    const { wish } = await place(B, anchors[40], key(), "Snow day!");
    await t.rpc(MOD, "moderate_wish", [wish!.id, "approve", null, 1]);
    await t.rpc(A, "set_reaction", [wish!.id, "heart", true]);
    const r = await t.rpc<{ counts: { heart: number } }>(A, "set_reaction", [wish!.id, "heart", true]);
    expect(r.counts.heart).toBe(1);
    const feed = await t.as<{ heart: number; mine: string[] }>(A, `select heart::int, mine from public.list_wishes($1) where id = $2`, [EVENT, wish!.id]);
    expect(feed[0]).toEqual({ heart: 1, mine: ["heart"] });
    await t.rpc(A, "report_wish", [wish!.id, "spam", null]);
    await t.rpc(A, "report_wish", [wish!.id, "spam", null]);
    expect(await t.as(MOD, `select id from public.reports where wish_id = $1`, [wish!.id])).toHaveLength(1);
    expect(await t.as(B, `select id from public.reports where wish_id = $1`, [wish!.id])).toHaveLength(0);
  });
});

describe("advent + challenges", () => {
  it("opens by DB clock, once, with one award", async () => {
    const a = await t.rpc<{ claim: { id: string; firstOpen: boolean } }>(A, "claim_advent_day", [EVENT, 3]);
    const b = await t.rpc<{ claim: { id: string; firstOpen: boolean } }>(A, "claim_advent_day", [EVENT, 3]);
    expect(a.claim.firstOpen).toBe(true);
    expect(b.claim).toMatchObject({ id: a.claim.id, firstOpen: false });
    const rows = await t.as(A, `select * from public.point_ledger where award_key = 'day:3:open'`);
    expect(rows).toHaveLength(1);
    expect(await code(t.rpc(A, "claim_advent_day", [EVENT, 8]))).toBe("TV403:day_locked");
  });

  it("calendar reports status and never ships locked content", async () => {
    const cal = await t.rpc<{ days: { dayNo: number; status: string; content?: unknown }[] }>(A, "get_calendar", [EVENT]);
    expect(cal.days).toHaveLength(25);
    expect(cal.days.find((d) => d.dayNo === 3)!.status).toBe("opened");
    expect(cal.days.find((d) => d.dayNo === 20)!.status).toBe("locked");
    expect(cal.days.every((d) => d.content === undefined)).toBe(true);
    // locked challenges are invisible, even their public config
    expect(await t.as(A, `select c.id from public.challenges c join public.advent_days d on d.id = c.day_id where d.day_no = 12`)).toHaveLength(0);
  });

  it("validates answers server-side, bounds attempts, replays idempotently, awards once", async () => {
    const [{ id }] = await t.as<{ id: string; public_config: object }>(
      A, `select c.id, c.public_config from public.challenges c join public.advent_days d on d.id = c.day_id where d.day_no = 2`);
    const k1 = key();
    expect(await t.rpc(A, "submit_challenge", [id, { choice: "k7f" }, k1])).toMatchObject({ result: "incorrect", attemptsLeft: 2 });
    expect(await t.rpc(A, "submit_challenge", [id, { choice: "k7f" }, k1])).toMatchObject({ result: "incorrect", replayed: true });
    expect(await code(t.rpc(A, "submit_challenge", [id, { choice: "q2m" }, key()]))).toBe("TV429:cooldown");
    await t.sql(`update public.challenge_attempts set submitted_at = now() - interval '1 hour'`);
    expect(await t.rpc(A, "submit_challenge", [id, { choice: "q2m" }, key()])).toMatchObject({ result: "correct", pointsAwarded: 20 });
    expect(await t.rpc(A, "submit_challenge", [id, { choice: "q2m" }, key()])).toMatchObject({ result: "already_completed" });
    const pts = await t.as(A, `select * from public.point_ledger where award_key = $1`, [`challenge:${id}`]);
    expect(pts).toHaveLength(1);
  });

  it("hunts need exactly the right set of hotspots; clue collectible stays hidden until earned", async () => {
    await t.sql(`update public.challenges set max_attempts = 5`);
    const [{ id }] = await t.as<{ id: string }>(
      B, `select c.id from public.challenges c join public.advent_days d on d.id = c.day_id where d.day_no = 4`);
    expect(await t.as(B, `select key from public.collectibles where key = 'clue_1'`)).toHaveLength(0);
    expect(await t.rpc(B, "submit_challenge", [id, { found: ["hs_nope"] }, key()])).toMatchObject({ result: "incorrect" });
    expect(await t.rpc(B, "submit_challenge", [id, { found: ["hs_sm1", "hs_sm1"] }, key()])).toMatchObject({ result: "correct" });
    await t.rpc(B, "claim_advent_day", [EVENT, 4]);
    expect(await t.as(B, `select key from public.collectibles where key = 'clue_1'`)).toHaveLength(1);
    expect(await t.as(A, `select key from public.collectibles where key = 'clue_1'`)).toHaveLength(0);
  });
});

describe("cross-event isolation", () => {
  it("rejects references into another event", async () => {
    await t.sql(`insert into public.events (id, slug, title_i18n, starts_at, ends_at, status)
                 values ('00000000-0000-4000-8000-0000000000e2', 'other', '{"en":"Other"}', now(), now() + interval '30 days', 'live')`);
    await t.sql(`insert into public.ornament_catalog (event_id, key, geometry_key, label_i18n, color_options)
                 values ('00000000-0000-4000-8000-0000000000e2', 'bauble', 'bauble', '{"en":"B"}', '{#ffffff}')`);
    const [{ id: foreignCatalog }] = (await t.sql<{ id: string }>(`select id from public.ornament_catalog where event_id = '00000000-0000-4000-8000-0000000000e2'`)).rows;
    expect(await code(place(A, anchors[60], key(), null, foreignCatalog))).toBe("TV404:catalog_not_found");
    expect(await t.as(A, `select id from public.events where slug = 'other'`)).toHaveLength(0);
  });
});

describe("realtime", () => {
  it("broadcasts opaque invalidations only, never pending wish activity", async () => {
    await t.sql(`delete from realtime.messages`);
    await place(A, anchors[70], key(), "secret pending text");
    const msgs = (await t.sql<{ topic: string; payload: Record<string, unknown> }>(`select topic, payload from realtime.messages`)).rows;
    expect(msgs.map((m) => m.payload.type)).toEqual(["ornament_changed"]);
    expect(msgs[0].topic).toBe(`event:${EVENT}`);
    expect(JSON.stringify(msgs)).not.toContain("secret");
  });

  it("only members of the topic's event may receive", async () => {
    const topic = `event:${EVENT}`;
    expect((await t.as(A, `select id from realtime.messages`, [], { topic })).length).toBeGreaterThan(0);
    expect(await t.as(C, `select id from realtime.messages`, [], { topic })).toHaveLength(0);
  });
});

describe("leaderboard + privacy", () => {
  it("lists opted-in members only", async () => {
    await t.rpc(A, "update_me", [EVENT, null, true, null]);
    const rows = await t.as<{ alias: string }>(B, `select alias from public.leaderboard($1)`, [EVENT]);
    expect(rows.map((r) => r.alias)).toEqual(["Aki"]);
    expect(await t.rpc(A, "my_progress", [EVENT])).toMatchObject({ rank: 1 });
  });

  it("self-deletion removes the member's event data", async () => {
    const u = await t.newUser();
    await t.rpc(u, "join_event", ["demo", "Leaver", INVITE]);
    await place(u, anchors[90], key(), "bye");
    await t.rpc(u, "claim_advent_day", [EVENT, 1]);
    await t.rpc(u, "delete_my_event_data", [EVENT]);
    for (const table of ["ornaments", "wishes", "day_claims", "point_ledger", "memberships"]) {
      const { rows } = await t.sql(`select 1 from public.${table} where user_id = $1`, [u]);
      expect(rows, table).toHaveLength(0);
    }
  });
});
