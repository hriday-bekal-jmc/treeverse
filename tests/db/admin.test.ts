// Admin controls: passcode-gated on the server, failed tries logged and locked out, actions take effect.
import { beforeAll, describe, expect, it } from "vitest";
import { code, createDb, type Db } from "./harness";

let t: Db;
const CODE = "correct horse battery staple";
type R = { ok?: unknown; error?: string };
const admin = (fn: string, args: unknown[]) => t.rpc<R>(fn, args);

beforeAll(async () => {
  t = await createDb();
  await t.sql(`select private.set_admin_passcode($1)`, [CODE]); // as the owner, like the Supabase SQL editor
}, 60_000);

describe("admin", () => {
  it("the admin name can't be taken as a player", async () => {
    expect(await code(t.rpc("enter", ["HridayBekalAdmin"]))).toBe("P0001:name_reserved");
  });

  it("anon can't reach the passcode or set one", async () => {
    expect(await code(t.anon(`select * from private.admin`))).toMatch(/^42501/);
    expect(await code(t.anon(`select private.set_admin_passcode('xxxxxxxxxxxxxxxxxxxx')`))).toMatch(/^42501/);
  });

  it("needs the passcode for every action, and the actions work", async () => {
    const p = await t.rpc<{ id: string }>("enter", ["Kai"]);
    await t.rpc("find_santa", [p.id, 1]);
    await t.rpc("place_ornament", [p.id, "a050", "bauble", "#c8323c", "rude words"]);

    expect(await admin("admin_delete_ornament", ["wrong", "a050"])).toEqual({ error: "admin_denied" });
    expect((await t.anon(`select 1 from public.ornaments`)).length).toBe(1);

    expect(await admin("admin_check", [CODE])).toEqual({ ok: true });
    const list = (await admin("admin_players", [CODE])).ok as { name: string; found: number; ornaments: number }[];
    expect(list).toContainEqual(expect.objectContaining({ name: "Kai", found: 1, ornaments: 1 }));

    await admin("admin_delete_ornament", [CODE, "a050"]);
    expect((await t.anon(`select 1 from public.ornaments`)).length).toBe(0);
    await admin("admin_reset_finds", [CODE, null]);
    expect((await t.anon(`select 1 from public.santa_finds`)).length).toBe(0);
    await admin("admin_delete_player", [CODE, p.id]);
    expect((await t.anon(`select 1 from public.players where name = 'Kai'`)).length).toBe(0);
  });

  it("five wrong tries lock admin out, even with the right passcode", async () => {
    await t.sql(`delete from private.admin_failures`);
    for (let i = 0; i < 5; i++) expect(await admin("admin_check", [`guess ${i}`])).toEqual({ error: "admin_denied" });
    expect(await admin("admin_check", [CODE])).toEqual({ error: "admin_denied" });
    await t.sql(`update private.admin_failures set at = now() - interval '16 minutes'`);
    expect(await admin("admin_check", [CODE])).toEqual({ ok: true });
  });
});
