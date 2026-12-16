-- Each Santa set keeps its own finds (decision 0010): switching sets no longer deletes anything, it only changes
-- which set's count the game and the leaderboard show. Switching back brings that set's counts back.
-- Existing finds belong to set 1 (the column default).

alter table public.santa_finds add column layout smallint not null default 1 check (layout in (1, 2));
alter table public.santa_finds drop constraint santa_finds_pkey;
alter table public.santa_finds add primary key (player_id, layout, santa);

create or replace function public.find_santa(p_player uuid, p_santa int) returns int
language plpgsql security definer set search_path = '' as $$
declare v_layout int := (select santa_layout from public.game_settings);
begin
  if p_santa is null or p_santa not between 1 and 10 then
    raise exception 'santa_invalid';
  end if;
  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'player_unknown';
  end if;
  insert into public.santa_finds (player_id, layout, santa) values (p_player, v_layout, p_santa)
  on conflict do nothing;
  return (select count(*)::int from public.santa_finds where player_id = p_player and layout = v_layout);
end $$;

-- the live set only
create or replace view public.leaderboard with (security_invoker = true) as
select p.name,
       count(*)::int as found,
       max(f.found_at) as reached_at,
       row_number() over (
         order by count(*) desc, (g.player_id is not null) desc, max(f.found_at), p.name
       )::int as rank,
       (g.player_id is not null) as golden
from public.santa_finds f
join public.players p on p.id = f.player_id
left join public.golden_santa g on g.player_id = p.id
where f.layout = (select santa_layout from public.game_settings)
group by p.id, p.name, g.player_id;

-- switching keeps every set's finds
create or replace function public.admin_set_santa_layout(p_code text, p_layout int) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  if p_layout is null or p_layout not in (1, 2) then return json_build_object('error', 'layout_invalid'); end if;
  update public.game_settings set santa_layout = p_layout where id;
  return json_build_object('ok', true);
end $$;

-- restarting the hunt clears the live set's finds only (and Golden Santas, as before)
create or replace function public.admin_reset_finds(p_code text, p_player uuid) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  delete from public.santa_finds
   where layout = (select santa_layout from public.game_settings) and (p_player is null or player_id = p_player);
  delete from public.golden_santa where p_player is null or player_id = p_player;
  return json_build_object('ok', true);
end $$;

create or replace function public.admin_players(p_code text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  return json_build_object('ok', coalesce((
    select json_agg(r order by r.created_at desc)
    from (
      select p.id, p.name, p.created_at,
             (select count(*) from public.santa_finds f
               where f.player_id = p.id and f.layout = (select santa_layout from public.game_settings))::int as found,
             (select count(*) from public.ornaments o where o.player_id = p.id)::int as ornaments,
             exists (select 1 from public.golden_santa g where g.player_id = p.id) as golden
      from public.players p
    ) r
  ), '[]'::json));
end $$;
