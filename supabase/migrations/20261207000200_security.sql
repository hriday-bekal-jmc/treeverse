-- Authorization (spec §8.1). Clients may only SELECT through RLS; every write goes through the
-- SECURITY DEFINER functions in 0300, which re-check identity, membership, status and ownership.

-- ───────────────────────── helpers ─────────────────────────
-- SECURITY DEFINER so policies on memberships don't recurse; fixed empty search_path, fully qualified.
-- They only ever answer for auth.uid(): no caller-supplied user id.

create or replace function private.is_active_member(p_event uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.event_id = p_event and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;

create or replace function private.has_event_role(p_event uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.event_id = p_event and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role = any (p_roles)
  );
$$;

-- ───────────────────────── grants ─────────────────────────

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;  -- policies call the helpers above
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_active_member(uuid), private.has_event_role(uuid, text[]) to authenticated;

-- no direct writes from the API roles, ever; reads are filtered by RLS below
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
revoke all on all tables in schema public from anon;
grant select on all tables in schema public to authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema private revoke execute on functions from public;

-- ───────────────────────── RLS ─────────────────────────

alter table public.profiles              enable row level security;
alter table public.events                enable row level security;
alter table public.memberships           enable row level security;
alter table public.tree_models           enable row level security;
alter table public.anchors               enable row level security;
alter table public.ornament_catalog      enable row level security;
alter table public.ornament_entitlements enable row level security;
alter table public.ornaments             enable row level security;
alter table public.wishes                enable row level security;
alter table public.reactions             enable row level security;
alter table public.reports               enable row level security;
alter table public.advent_days           enable row level security;
alter table public.day_claims            enable row level security;
alter table public.challenges            enable row level security;
alter table public.challenge_attempts    enable row level security;
alter table public.challenge_completions enable row level security;
alter table public.point_ledger          enable row level security;
alter table public.collectibles          enable row level security;
alter table public.user_collectibles     enable row level security;

create policy profiles_own on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));

create policy events_member on public.events for select to authenticated
  using ((select private.is_active_member(id)));

-- members see co-members' alias/role (for attribution); never emails (those live in auth.users)
create policy memberships_member on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_active_member(event_id)));

create policy tree_models_member on public.tree_models for select to authenticated
  using (status = 'published' and (select private.is_active_member(event_id))
         or (select private.has_event_role(event_id, array['admin'])));

create policy anchors_member on public.anchors for select to authenticated
  using (enabled and (select private.is_active_member(event_id)));

create policy catalog_member on public.ornament_catalog for select to authenticated
  using (enabled and (select private.is_active_member(event_id)));

create policy entitlements_own on public.ornament_entitlements for select to authenticated
  using (user_id = (select auth.uid()));

-- an ornament carries no text, so active ones are visible even while their wish awaits moderation
create policy ornaments_member on public.ornaments for select to authenticated
  using ((status = 'active' and (select private.is_active_member(event_id)))
         or user_id = (select auth.uid())
         or (select private.has_event_role(event_id, array['moderator', 'admin'])));

-- pending/rejected/removed text: owner and moderators only
create policy wishes_visible on public.wishes for select to authenticated
  using ((status = 'approved' and (select private.is_active_member(event_id)))
         or user_id = (select auth.uid())
         or (select private.has_event_role(event_id, array['moderator', 'admin'])));

-- who-reacted is not exposed; counts come from public.list_wishes()
create policy reactions_own on public.reactions for select to authenticated
  using (user_id = (select auth.uid()));

create policy reports_own_or_mod on public.reports for select to authenticated
  using (reporter_id = (select auth.uid())
         or (select private.has_event_role(event_id, array['moderator', 'admin'])));

-- teasers are public to members by design; unlocked content lives in private.advent_content
create policy advent_days_member on public.advent_days for select to authenticated
  using (enabled and (select private.is_active_member(event_id)));

create policy day_claims_own on public.day_claims for select to authenticated
  using (user_id = (select auth.uid()));

-- challenge config (question + opaque options) only after unlock, by DB clock
create policy challenges_unlocked on public.challenges for select to authenticated
  using (unlock_at <= now() and (select private.is_active_member(event_id)));

create policy attempts_own on public.challenge_attempts for select to authenticated
  using (user_id = (select auth.uid()));

create policy completions_own on public.challenge_completions for select to authenticated
  using (user_id = (select auth.uid()));

create policy ledger_own on public.point_ledger for select to authenticated
  using (user_id = (select auth.uid()));

-- clue text is a spoiler: only badges are browsable; clues/cosmetics once earned
create policy collectibles_member on public.collectibles for select to authenticated
  using ((type = 'badge' and (select private.is_active_member(event_id)))
         or exists (select 1 from public.user_collectibles uc
                    where uc.collectible_id = collectibles.id and uc.user_id = (select auth.uid())));

create policy user_collectibles_own on public.user_collectibles for select to authenticated
  using (user_id = (select auth.uid()));
