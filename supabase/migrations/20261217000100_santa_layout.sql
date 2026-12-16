-- Hidden-Santa layouts (decision 0010): the app has two sets of ten spots; the admin picks which one is live.
-- Switching starts the hunt again (everyone's finds go back to zero); names, ornaments, messages and Golden Santas stay.

create table public.game_settings (
  id           boolean primary key default true check (id), -- a single row
  santa_layout int not null default 1 check (santa_layout in (1, 2))
);
insert into public.game_settings default values;

alter table public.game_settings enable row level security;
revoke all on public.game_settings from anon, authenticated;
grant select on public.game_settings to anon, authenticated;
create policy settings_read on public.game_settings for select to anon, authenticated using (true);

create function public.admin_set_santa_layout(p_code text, p_layout int) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin(p_code) then return json_build_object('error', 'admin_denied'); end if;
  if p_layout is null or p_layout not in (1, 2) then return json_build_object('error', 'layout_invalid'); end if;
  update public.game_settings set santa_layout = p_layout where id;
  delete from public.santa_finds where true;
  return json_build_object('ok', true);
end $$;

revoke all on function public.admin_set_santa_layout(text, int) from public;
grant execute on function public.admin_set_santa_layout(text, int) to anon, authenticated;
