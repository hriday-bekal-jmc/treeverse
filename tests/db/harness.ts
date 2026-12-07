// In-process Postgres 17 (PGlite) with minimal stand-ins for the Supabase pieces our SQL touches:
// API roles, auth.users/uid()/jwt(), realtime.messages/topic()/send(). Runs the real migrations + seed.
// Not a substitute for testing on Supabase itself (Realtime delivery, PostgREST, concurrency) — see README.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SUPABASE_STUB = /* sql */ `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;

  create schema auth;
  create table auth.users (id uuid primary key, email text, is_anonymous boolean not null default false);
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;

  create schema realtime;
  create table realtime.messages (
    id bigint generated always as identity primary key,
    topic text not null, extension text not null, payload jsonb, event text, private boolean,
    inserted_at timestamptz not null default now());
  alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable as
    $$ select nullif(current_setting('realtime.topic', true), '') $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
    returns void language sql security definer as
    $$ insert into realtime.messages (topic, extension, payload, event, private) values (topic, 'broadcast', payload, event, private) $$;
  grant usage on schema realtime to authenticated;
  grant select on realtime.messages to authenticated;
  grant execute on function realtime.topic() to authenticated;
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
  await db.exec(readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8"));

  /** Run as an API role with RLS enforced. `user` null = anon. Each call is its own transaction. */
  async function as<T = Record<string, unknown>>(
    user: string | null,
    sql: string,
    params: unknown[] = [],
    opts: { topic?: string; anonymousUser?: boolean } = {},
  ): Promise<T[]> {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true), set_config('realtime.topic', $2, true)`, [
        user ? JSON.stringify({ sub: user, role: "authenticated", is_anonymous: !!opts.anonymousUser }) : "",
        opts.topic ?? "",
      ]);
      await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
      const r = await tx.query<T>(sql, params);
      return r.rows;
    });
  }

  /** Call a public RPC and return its single jsonb result. */
  async function rpc<T = Record<string, unknown>>(user: string | null, fn: string, args: unknown[]): Promise<T> {
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    const [row] = await as<{ r: T }>(user, `select public.${fn}(${ph}) as r`, args);
    return row.r;
  }

  async function newUser(opts: { anonymous?: boolean } = {}) {
    const id = crypto.randomUUID();
    await db.query(`insert into auth.users (id, is_anonymous) values ($1, $2)`, [id, !!opts.anonymous]);
    return id;
  }

  return { db, as, rpc, newUser, sql: db.query.bind(db) };
}

/** Postgres error code of a rejected promise (e.g. 'TV409', '42501'). */
export async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return `${err.code}:${err.message}`;
  }
  return "ok";
}
