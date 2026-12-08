// In-process Postgres 17 (PGlite) with the Supabase API roles, running the real migrations.
// Not a substitute for Supabase itself (PostgREST, true concurrency) — see README.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SUPABASE_STUB = /* sql */ `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
`;

export type Db = Awaited<ReturnType<typeof createDb>>;

export async function createDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = join(process.cwd(), "supabase", "migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(join(dir, f), "utf8"));
    } catch (e) {
      throw new Error(`migration ${f} failed: ${(e as Error).message}`);
    }
  }

  /** Run as the anon API role (what the browser uses), RLS enforced. Each call is its own transaction. */
  async function anon<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return db.transaction(async (tx) => {
      await tx.exec(`set local role anon`);
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  /** Call a public RPC as anon and return its single result. */
  async function rpc<T = unknown>(fn: string, args: unknown[]): Promise<T> {
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    const [row] = await anon<{ r: T }>(`select public.${fn}(${ph}) as r`, args);
    return row.r;
  }

  return { db, anon, rpc, sql: db.query.bind(db) };
}

/** "code:message" of a rejected promise (e.g. 'P0001:anchor_taken', '42501:…'), or "ok". */
export async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return `${err.code}:${err.message}`;
  }
  return "ok";
}
