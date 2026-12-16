-- Flying Santa extras (decision 0009): catching the sleigh in the sky earns a Golden Santa (a ⭐ on the leaderboard,
-- outside the 10-Santa count), and the present he drops holds an omikuji slip. Admin writes the slips.

-- ───────────────────────── golden Santa ─────────────────────────

create table public.golden_santa (
  player_id uuid primary key references public.players on delete cascade,
  caught_at timestamptz not null default now()
);

-- ───────────────────────── omikuji ─────────────────────────
-- rank is a fixed key the app shows as 大吉 / Great blessing etc.; text_en is optional (falls back to text_ja)

create table public.omikuji (
  id         bigint generated always as identity primary key,
  rank       text not null check (rank in ('daikichi', 'chukichi', 'shokichi', 'kichi', 'suekichi')),
  text_ja    text not null check (char_length(text_ja) between 1 and 160),
  text_en    text check (text_en is null or char_length(text_en) between 1 and 160),
  created_at timestamptz not null default now()
);

insert into public.omikuji (rank, text_ja, text_en) values
  ('daikichi', '金曜日、受信トレイが空っぽになるでしょう。', 'Your inbox will be empty by Friday.'),
  ('daikichi', '今年いちばんのアイデアは、コーヒーを飲んだ直後にひらめきます。', 'Your best idea of the year arrives right after your next coffee.'),
  ('chukichi', '誰かがオフィスにお菓子を持ってきてくれます。', 'Someone will bring snacks to the office.'),
  ('chukichi', '次の会議は5分早く終わります。', 'Your next meeting ends five minutes early.'),
  ('shokichi', 'デプロイは一発で通ります。たぶん。', 'Your next deploy passes first time. Probably.'),
  ('shokichi', '探していたファイルは、二つ目に開いたフォルダにあります。', 'The file you need is in the second folder you open.'),
  ('kichi', '温かい飲み物が、いつもより美味しく感じられる一日です。', 'A day when warm drinks taste better than usual.'),
  ('suekichi', '小さな幸運が、年末に向けてゆっくり近づいています。', 'A small piece of luck is slowly heading your way before New Year.');

-- ───────────────────────── read access ─────────────────────────

alter table public.golden_santa enable row level security;
alter table public.omikuji enable row level security;
revoke all on public.golden_santa, public.omikuji from anon, authenticated;
grant select on public.golden_santa, public.omikuji to anon, authenticated;
create policy golden_read on public.golden_santa for select to anon, authenticated using (true);
create policy omikuji_read on public.omikuji for select to anon, authenticated using (true);

-- Leaderboard: same ranking, with a Golden Santa breaking a tie (new column at the end, so this is a plain replace).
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
group by p.id, p.name, g.player_id;

revoke all on public.leaderboard from anon, authenticated;
grant select on public.leaderboard to anon, authenticated;

-- ───────────────────────── writes ─────────────────────────

-- true the first time this player catches him
create function public.catch_golden_santa(p_player uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_rows int;
begin
  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'player_unknown';
  end if;
  insert into public.golden_santa (player_id) values (p_player) on conflict do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end $$;

revoke all on function public.catch_golden_santa(uuid) from public;
grant execute on function public.catch_golden_santa(uuid) to anon, authenticated;

-- ───────────────────────── admin ─────────────────────────

-- p_id null = new slip
create function public.admin_save_omikuji(p_code text, p_id bigint, p_rank text, p_ja text, p_en text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_ja text := btrim(coalesce(p_ja, ''));
  v_en text := nullif(btrim(coalesce(p_en, '')), '');
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  begin
    if p_id is null then
      insert into public.omikuji (rank, text_ja, text_en) values (p_rank, v_ja, v_en);
    else
      update public.omikuji set rank = p_rank, text_ja = v_ja, text_en = v_en where id = p_id;
    end if;
  exception when check_violation or not_null_violation then
    return json_build_object('error', 'omikuji_invalid');
  end;
  return json_build_object('ok', true);
end $$;

create function public.admin_delete_omikuji(p_code text, p_id bigint) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  delete from public.omikuji where id = p_id;
  return json_build_object('ok', true);
end $$;

-- restarting the hunt also clears Golden Santas
create or replace function public.admin_reset_finds(p_code text, p_player uuid) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  delete from public.santa_finds where p_player is null or player_id = p_player;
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
             (select count(*) from public.santa_finds f where f.player_id = p.id)::int as found,
             (select count(*) from public.ornaments o where o.player_id = p.id)::int as ornaments,
             exists (select 1 from public.golden_santa g where g.player_id = p.id) as golden
      from public.players p
    ) r
  ), '[]'::json));
end $$;

revoke all on function public.admin_save_omikuji(text, bigint, text, text, text), public.admin_delete_omikuji(text, bigint)
  from public;
grant execute on function public.admin_save_omikuji(text, bigint, text, text, text), public.admin_delete_omikuji(text, bigint)
  to anon, authenticated;
