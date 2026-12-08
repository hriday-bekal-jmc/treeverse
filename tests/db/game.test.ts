// The office game against the real migration (PGlite, RLS enforced, as the anon API role).
import { beforeAll, describe, expect, it } from "vitest";
import { code, createDb, type Db } from "./harness";

let t: Db;
type Player = { id: string; name: string; new: boolean };
const enter = (name: string) => t.rpc<Player>("enter", [name]);
const find = (id: string, n: number) => t.rpc<number>("find_santa", [id, n]);
const place = (id: string, anchor: string, msg = "Merry Christmas!", kind = "bauble", color = "#c8323c") =>
  t.rpc("place_ornament", [id, anchor, kind, color, msg]);

beforeAll(async () => {
  t = await createDb();
}, 60_000);

describe("players", () => {
  it("same name (any case/spacing) is the same account", async () => {
    const a = await enter("Aki Tanaka");
    expect(a).toMatchObject({ name: "Aki Tanaka", new: true });
    expect(await enter("  aki   TANAKA ")).toEqual({ ...a, new: false });
  });

  it("rejects empty or silly names", async () => {
    expect(await code(enter(" "))).toBe("P0001:name_invalid");
    expect(await code(enter("x".repeat(41)))).toBe("P0001:name_invalid");
  });

  it("anon can read but not write tables directly", async () => {
    expect((await t.anon(`select name from public.players`)).length).toBeGreaterThan(0);
    expect(await code(t.anon(`insert into public.players (name) values ('Mallory')`))).toMatch(/^42501/);
    expect(await code(t.anon(`update public.ornaments set message = 'x'`))).toMatch(/^42501/);
  });
});

describe("santa hunt", () => {
  it("counts each Santa once and checks the number", async () => {
    const b = await enter("Ben");
    expect(await find(b.id, 3)).toBe(1);
    expect(await find(b.id, 3)).toBe(1);
    expect(await find(b.id, 7)).toBe(2);
    expect(await code(find(b.id, 11))).toBe("P0001:santa_invalid");
    expect(await code(find(crypto.randomUUID(), 1))).toBe("P0001:player_unknown");
  });

  it("leaderboard: most found first; a tie goes to whoever got there first", async () => {
    const c = await enter("Cat");
    const d = await enter("Dan");
    await find(d.id, 1);
    await find(d.id, 2);
    await t.sql(`update public.santa_finds set found_at = now() - interval '1 hour' where player_id = $1`, [d.id]);
    await t.sql(`update public.santa_finds set found_at = now() - interval '30 minutes' where player_id = $1`, [
      (await enter("Ben")).id,
    ]);
    await find(c.id, 1);
    await find(c.id, 2);
    await find(c.id, 4); // Cat has the most
    const rows = await t.anon<{ name: string; found: number; rank: number }>(
      `select name, found, rank from public.leaderboard order by rank`,
    );
    expect(rows).toEqual([
      { name: "Cat", found: 3, rank: 1 },
      { name: "Dan", found: 2, rank: 2 }, // reached 2 an hour ago
      { name: "Ben", found: 2, rank: 3 }, // reached 2 half an hour ago
    ]);
  });
});

describe("ornaments", () => {
  it("locks the branch to the first person; max three each", async () => {
    const e = await enter("Emi");
    const f = await enter("Fumi");
    expect(await place(e.id, "a001")).toEqual({ anchor_key: "a001" });
    expect(await code(place(f.id, "a001"))).toBe("P0001:anchor_taken");
    await place(e.id, "a002", "Hi", "star", "#E8C27A");
    await place(e.id, "a003", "Yo", "bell", "#2f7a4f");
    expect(await code(place(e.id, "a004"))).toBe("P0001:limit_reached");
    const rows = await t.anon<{ anchor_key: string; name: string; color: string }>(
      `select anchor_key, name, color from public.tree_ornaments where name = 'Emi' order by anchor_key`,
    );
    expect(rows.map((r) => r.anchor_key)).toEqual(["a001", "a002", "a003"]);
    expect(rows[1].color).toBe("#e8c27a");
  });

  it("validates branch, kind, colour and message", async () => {
    const g = await enter("Gen");
    expect(await code(place(g.id, "a161"))).toBe("P0001:ornament_invalid");
    expect(await code(place(g.id, "a010", "hi", "rocket"))).toBe("P0001:ornament_invalid");
    expect(await code(place(g.id, "a010", "hi", "star", "red"))).toBe("P0001:ornament_invalid");
    expect(await code(place(g.id, "a010", "   "))).toBe("P0001:message_invalid");
    expect(await code(place(g.id, "a010", "x".repeat(241)))).toBe("P0001:message_invalid");
    expect(await place(g.id, "a160", "top!")).toEqual({ anchor_key: "a160" });
  });
});
