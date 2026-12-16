// Flying Santa extras: Golden Santa (leaderboard tie-break, admin reset) and admin-written omikuji slips.
import { beforeAll, describe, expect, it } from "vitest";
import { code, createDb, type Db } from "./harness";

let t: Db;
const CODE = "correct horse battery staple";
type R = { ok?: unknown; error?: string };

beforeAll(async () => {
  t = await createDb();
  await t.sql(`select private.set_admin_passcode($1)`, [CODE]);
}, 60_000);

describe("golden santa", () => {
  it("counts once per player, breaks leaderboard ties, and is cleared by a hunt restart", async () => {
    const a = await t.rpc<{ id: string }>("enter", ["Ami"]);
    const b = await t.rpc<{ id: string }>("enter", ["Bo"]);
    await t.rpc("find_santa", [a.id, 1]);
    await t.rpc("find_santa", [b.id, 1]); // Bo reached 1 later than Ami
    expect(await t.rpc("catch_golden_santa", [b.id])).toBe(true);
    expect(await t.rpc("catch_golden_santa", [b.id])).toBe(false);

    const board = await t.anon<{ name: string; rank: number; golden: boolean }>(`select name, rank, golden from public.leaderboard order by rank`);
    expect(board).toEqual([
      { name: "Bo", rank: 1, golden: true },
      { name: "Ami", rank: 2, golden: false },
    ]);

    expect(await code(t.rpc("catch_golden_santa", ["00000000-0000-0000-0000-000000000000"]))).toBe("P0001:player_unknown");
    expect(await code(t.anon(`insert into public.golden_santa (player_id) values ('${a.id}')`))).toMatch(/^42501/);

    await t.rpc<R>("admin_reset_finds", [CODE, null]);
    expect((await t.anon(`select 1 from public.golden_santa`)).length).toBe(0);
  });
});

describe("omikuji", () => {
  it("comes with slips anyone can read but only admin can change", async () => {
    const slips = await t.anon<{ rank: string }>(`select rank from public.omikuji`);
    expect(slips.length).toBeGreaterThan(0);
    expect(await code(t.anon(`delete from public.omikuji`))).toMatch(/^42501/);
    expect(await t.rpc<R>("admin_save_omikuji", ["wrong", null, "daikichi", "x", null])).toEqual({ error: "admin_denied" });
  });

  it("admin adds, edits and deletes slips; bad ones are refused", async () => {
    expect(await t.rpc<R>("admin_save_omikuji", [CODE, null, "daikichi", "  今日は良い日  ", "  "])).toEqual({ ok: true });
    const [mine] = await t.anon<{ id: number; text_ja: string; text_en: string | null }>(
      `select id, text_ja, text_en from public.omikuji order by id desc limit 1`,
    );
    expect(mine).toMatchObject({ text_ja: "今日は良い日", text_en: null });

    expect(await t.rpc<R>("admin_save_omikuji", [CODE, mine.id, "kichi", "改訂", "Revised"])).toEqual({ ok: true });
    expect((await t.anon(`select rank, text_en from public.omikuji where id = $1`, [mine.id]))[0]).toEqual({ rank: "kichi", text_en: "Revised" });

    expect(await t.rpc<R>("admin_save_omikuji", [CODE, null, "mega", "x", null])).toEqual({ error: "omikuji_invalid" });
    expect(await t.rpc<R>("admin_save_omikuji", [CODE, null, "kichi", "", null])).toEqual({ error: "omikuji_invalid" });

    expect(await t.rpc<R>("admin_delete_omikuji", [CODE, mine.id])).toEqual({ ok: true });
    expect((await t.anon(`select 1 from public.omikuji where id = $1`, [mine.id])).length).toBe(0);
  });
});

describe("santa layout", () => {
  it("anyone can read it; each set keeps its own finds", async () => {
    expect(await t.anon(`select santa_layout from public.game_settings`)).toEqual([{ santa_layout: 1 }]);
    const p = await t.rpc<{ id: string }>("enter", ["Layla"]);
    await t.rpc("find_santa", [p.id, 3]);
    expect(await t.rpc("find_santa", [p.id, 4])).toBe(2);
    await t.rpc("catch_golden_santa", [p.id]);
    await t.rpc("place_ornament", [p.id, "a077", "bauble", "#c8323c", "Merry!"]);

    expect(await t.rpc<R>("admin_set_santa_layout", ["wrong", 2])).toEqual({ error: "admin_denied" });
    expect(await t.rpc<R>("admin_set_santa_layout", [CODE, 3])).toEqual({ error: "layout_invalid" });
    expect(await t.rpc<R>("admin_set_santa_layout", [CODE, 2])).toEqual({ ok: true });
    expect(await t.anon(`select santa_layout from public.game_settings`)).toEqual([{ santa_layout: 2 }]);

    // set 2 starts at zero; set 1's finds wait
    expect(await t.anon(`select 1 from public.leaderboard`)).toEqual([]);
    expect(await t.rpc("find_santa", [p.id, 3])).toBe(1);
    expect(await t.anon(`select found from public.leaderboard`)).toEqual([{ found: 1 }]);
    expect((await t.rpc<{ ok: { found: number }[] }>("admin_players", [CODE])).ok[0].found).toBe(1);

    // reset clears the live set only
    expect(await t.rpc<R>("admin_reset_finds", [CODE, null])).toEqual({ ok: true });
    expect(await t.anon(`select layout, santa from public.santa_finds order by santa`)).toEqual([
      { layout: 1, santa: 3 },
      { layout: 1, santa: 4 },
    ]);

    // back to set 1: its count is back
    expect(await t.rpc<R>("admin_set_santa_layout", [CODE, 1])).toEqual({ ok: true });
    expect(await t.anon(`select found from public.leaderboard`)).toEqual([{ found: 2 }]);
    expect(await t.anon(`select name from public.players where id = '${p.id}'`)).toEqual([{ name: "Layla" }]);
    expect((await t.anon(`select message from public.ornaments where player_id = '${p.id}'`)).length).toBe(1);
    expect(await code(t.anon(`update public.game_settings set santa_layout = 1`))).toMatch(/^42501/);
  });
});
