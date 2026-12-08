-- TreeVerse office game (decision 0006): no sign-in. A person types their name; the same name later is the
-- same account (names are unique in the office). Everything here is readable by anyone with the link;
-- all writes go through the functions below, which validate every input.

-- ───────────────────────── tables ─────────────────────────

create table public.players (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 2 and 40),
  -- "Aki  Tanaka" and "aki tanaka" are the same person
  name_key   text generated always as (lower(name)) stored unique,
  created_at timestamptz not null default now()
);

create table public.santa_finds (
  player_id uuid not null references public.players on delete cascade,
  santa     smallint not null check (santa between 1 and 10),
  found_at  timestamptz not null default now(),
  primary key (player_id, santa)
);

create table public.ornaments (
  -- a001…a160: the tree's branch sockets (features/tree/geometry.ts buildAnchors). One ornament per socket.
  anchor_key text primary key check (anchor_key ~ '^a(00[1-9]|0[1-9][0-9]|1[0-5][0-9]|160)$'),
  player_id  uuid not null references public.players on delete cascade,
  kind       text not null check (kind in ('bauble', 'star', 'bell')),
  color      text not null check (color ~ '^#[0-9a-f]{6}$'),
  message    text not null check (char_length(message) between 1 and 240),
  created_at timestamptz not null default now()
);
create index ornaments_player_idx on public.ornaments (player_id);

-- ───────────────────────── read access ─────────────────────────
-- Supabase grants everything on new public tables to the API roles; take it back and allow reads only.

alter table public.players enable row level security;
alter table public.santa_finds enable row level security;
alter table public.ornaments enable row level security;
revoke all on public.players, public.santa_finds, public.ornaments from anon, authenticated;
grant select on public.players, public.santa_finds, public.ornaments to anon, authenticated;
create policy players_read on public.players for select to anon, authenticated using (true);
create policy finds_read on public.santa_finds for select to anon, authenticated using (true);
create policy ornaments_read on public.ornaments for select to anon, authenticated using (true);

-- Most Santas first; on a tie, whoever reached that count first.
create view public.leaderboard with (security_invoker = true) as
select p.name,
       count(*)::int as found,
       max(f.found_at) as reached_at,
       row_number() over (order by count(*) desc, max(f.found_at), p.name)::int as rank
from public.santa_finds f
join public.players p on p.id = f.player_id
group by p.id, p.name;

create view public.tree_ornaments with (security_invoker = true) as
select o.anchor_key, o.kind, o.color, o.message, o.created_at, o.player_id, p.name
from public.ornaments o
join public.players p on p.id = o.player_id;

revoke all on public.leaderboard, public.tree_ornaments from anon, authenticated;
grant select on public.leaderboard, public.tree_ornaments to anon, authenticated;

-- ───────────────────────── writes ─────────────────────────
-- Errors: SQLSTATE P0001 with a stable message the app maps to text (name_invalid, anchor_taken, …).

create function public.enter(p_name text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v public.players;
  v_new boolean := false;
begin
  if char_length(v_name) not between 2 and 40 then
    raise exception 'name_invalid';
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

create function public.find_santa(p_player uuid, p_santa int) returns int
language plpgsql security definer set search_path = '' as $$
begin
  if p_santa is null or p_santa not between 1 and 10 then
    raise exception 'santa_invalid';
  end if;
  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'player_unknown';
  end if;
  insert into public.santa_finds (player_id, santa) values (p_player, p_santa)
  on conflict do nothing;
  return (select count(*)::int from public.santa_finds where player_id = p_player);
end $$;

create function public.place_ornament(p_player uuid, p_anchor text, p_kind text, p_color text, p_message text)
returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_msg text := btrim(coalesce(p_message, ''));
begin
  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'player_unknown';
  end if;
  if char_length(v_msg) not between 1 and 240 then
    raise exception 'message_invalid';
  end if;
  -- one player at a time, so two quick taps can't both slip under the limit
  perform pg_advisory_xact_lock(hashtext(p_player::text));
  if (select count(*) from public.ornaments where player_id = p_player) >= 3 then
    raise exception 'limit_reached';
  end if;
  begin
    insert into public.ornaments (anchor_key, player_id, kind, color, message)
    values (p_anchor, p_player, p_kind, lower(p_color), v_msg);
  exception
    when unique_violation then raise exception 'anchor_taken';
    when check_violation then raise exception 'ornament_invalid';
  end;
  return json_build_object('anchor_key', p_anchor);
end $$;

revoke all on function public.enter(text), public.find_santa(uuid, int),
  public.place_ornament(uuid, text, text, text, text) from public;
grant execute on function public.enter(text), public.find_santa(uuid, int),
  public.place_ornament(uuid, text, text, text, text) to anon, authenticated;
