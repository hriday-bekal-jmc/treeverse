-- Admin controls (decision 0007). Typing the admin name in the app only opens a passcode prompt: names have no
-- password, so the passcode is what makes someone admin. Every admin function re-checks it on the server.
--
-- Set (or change) the passcode once, in the Supabase SQL Editor — never in Git:
--   select private.set_admin_passcode('your long passcode here');

create schema if not exists private;
revoke all on schema private from public;

create table private.admin (
  id   int primary key default 1 check (id = 1),
  salt text not null,
  hash text not null
);
create table private.admin_failures (at timestamptz not null default now());

create function private.set_admin_passcode(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_salt text := gen_random_uuid()::text;
begin
  if char_length(coalesce(p_code, '')) < 12 then
    raise exception 'passcode needs at least 12 characters';
  end if;
  insert into private.admin (id, salt, hash)
  values (1, v_salt, encode(sha256(convert_to(v_salt || p_code, 'UTF8')), 'hex'))
  on conflict (id) do update set salt = excluded.salt, hash = excluded.hash;
  delete from private.admin_failures;
end $$;

-- true if p_code is the admin passcode. A wrong code is logged (so this must not raise afterwards: that would roll
-- the log back); 5 wrong tries in 15 minutes lock admin out for the rest of that window.
create function private.is_admin(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare a private.admin;
begin
  if (select count(*) from private.admin_failures where at > now() - interval '15 minutes') >= 5 then
    return false;
  end if;
  select * into a from private.admin where id = 1;
  if a.hash is null or encode(sha256(convert_to(a.salt || coalesce(p_code, ''), 'UTF8')), 'hex') <> a.hash then
    insert into private.admin_failures default values;
    return false;
  end if;
  return true;
end $$;

revoke all on all functions in schema private from public, anon, authenticated;

-- the admin name is not a player name
create or replace function public.enter(p_name text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v public.players;
  v_new boolean := false;
begin
  if char_length(v_name) not between 2 and 40 then
    raise exception 'name_invalid';
  end if;
  if lower(v_name) = 'hridaybekaladmin' then
    raise exception 'name_reserved';
  end if;
  insert into public.players (name) values (v_name)
  on conflict (name_key) do nothing
  returning * into v;
  v_new := v.id is not null;
  if not v_new then
    select * into v from public.players where name_key = lower(v_name);
  end if;
  return json_build_object('id', v.id, 'name', v.name, 'new', v_new);
end $$;

-- ───────────── admin API ─────────────
-- Each re-checks the passcode and returns {"ok": …} or {"error": "admin_denied"} (returned, not raised, so the
-- failed try stays logged).

create function public.admin_check(p_code text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  return json_build_object('ok', true);
end $$;

create function public.admin_players(p_code text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  return json_build_object('ok', coalesce((
    select json_agg(r order by r.created_at desc)
    from (
      select p.id, p.name, p.created_at,
             (select count(*) from public.santa_finds f where f.player_id = p.id)::int as found,
             (select count(*) from public.ornaments o where o.player_id = p.id)::int as ornaments
      from public.players p
    ) r
  ), '[]'::json));
end $$;

create function public.admin_delete_ornament(p_code text, p_anchor text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  delete from public.ornaments where anchor_key = p_anchor;
  return json_build_object('ok', true);
end $$;

-- p_player null = everyone (restart the whole hunt)
create function public.admin_reset_finds(p_code text, p_player uuid) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  delete from public.santa_finds where p_player is null or player_id = p_player;
  return json_build_object('ok', true);
end $$;

-- removes the player with their finds and ornaments (FK cascade)
create function public.admin_delete_player(p_code text, p_player uuid) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  delete from public.players where id = p_player;
  return json_build_object('ok', true);
end $$;

revoke all on function public.admin_check(text), public.admin_players(text), public.admin_delete_ornament(text, text),
  public.admin_reset_finds(text, uuid), public.admin_delete_player(text, uuid) from public;
grant execute on function public.admin_check(text), public.admin_players(text), public.admin_delete_ornament(text, text),
  public.admin_reset_finds(text, uuid), public.admin_delete_player(text, uuid) to anon, authenticated;
