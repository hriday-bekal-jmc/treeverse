-- Write path (spec §8.2). Every mutation is one SECURITY DEFINER function = one transaction.
-- Each function derives the caller from auth.uid() (never a parameter), re-checks membership,
-- event status, ownership and limits, and is idempotent (receipt, natural key, or revision CAS).
--
-- Errors: SQLSTATE 'TVnnn' where nnn is the HTTP status the API layer should return;
-- the message is a stable machine code (e.g. 'anchor_taken'). No SQL detail leaks to clients.

-- ───────────────────────── private helpers ─────────────────────────

create or replace function private.fail(p_code text, p_message text)
returns void language plpgsql as $$
begin
  raise exception using errcode = p_code, message = p_message;
end $$;

create or replace function private.uid()
returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then perform private.fail('TV401', 'sign_in_required'); end if;
  return v;
end $$;

-- Returns the caller's active membership; 404 (not 403) for non-members so event existence doesn't leak.
create or replace function private.require_member(
  p_event uuid,
  p_roles text[] default array['member', 'moderator', 'admin'],
  p_lock boolean default false
) returns public.memberships language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  if p_lock then
    select * into m from public.memberships where event_id = p_event and user_id = private.uid() for update;
  else
    select * into m from public.memberships where event_id = p_event and user_id = private.uid();
  end if;
  if not found or m.status <> 'active' then perform private.fail('TV404', 'event_not_found'); end if;
  if not (m.role = any (p_roles)) then perform private.fail('TV403', 'forbidden'); end if;
  return m;
end $$;

create or replace function private.require_writable(p_event uuid)
returns public.events language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event;
  if not found then perform private.fail('TV404', 'event_not_found'); end if;
  if e.status <> 'live' then perform private.fail('TV403', 'event_not_writable'); end if;
  return e;
end $$;

-- Fixed-window limiter. A refused call rolls back its own increment, so the window stays at max until it rolls over.
-- ponytail: old windows are never purged; add a cleanup cron if the table ever matters (it holds ~1 row/user/minute of activity).
create or replace function private.rate_limit(p_bucket text, p_max integer, p_window interval default '1 minute')
returns void language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into private.rate_limits as r (user_id, bucket, window_start, hits)
  values (private.uid(), p_bucket, date_bin(p_window, now(), timestamptz '2000-01-01'), 1)
  on conflict (user_id, bucket, window_start) do update set hits = r.hits + 1
  returning hits into n;
  if n > p_max then perform private.fail('TV429', 'rate_limited'); end if;
end $$;

create or replace function private.hash_json(j jsonb)
returns bytea language sql immutable as $$ select sha256(convert_to(j::text, 'UTF8')) $$;

-- Same key + same payload => stored result. Same key + different payload => 409.
-- The advisory lock makes a concurrent duplicate wait for the first call, then read its receipt.
create or replace function private.receipt_lookup(p_event uuid, p_op text, p_key uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.mutation_receipts;
begin
  if p_key is null then perform private.fail('TV400', 'idempotency_key_required'); end if;
  perform pg_advisory_xact_lock(hashtextextended(private.uid()::text || p_op || p_key::text, 0));
  select * into r from private.mutation_receipts
  where event_id = p_event and user_id = private.uid() and operation = p_op and key = p_key;
  if not found then return null; end if;
  if r.payload_hash <> private.hash_json(p_payload) then perform private.fail('TV409', 'idempotency_key_reused'); end if;
  return r.result;
end $$;

create or replace function private.receipt_store(p_event uuid, p_op text, p_key uuid, p_payload jsonb, p_result jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into private.mutation_receipts (event_id, user_id, operation, key, payload_hash, result)
  values (p_event, private.uid(), p_op, p_key, private.hash_json(p_payload), p_result);
$$;

create or replace function private.award(p_event uuid, p_user uuid, p_key text, p_delta integer, p_source text, p_source_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_delta = 0 then return false; end if;
  insert into public.point_ledger (event_id, user_id, award_key, delta, source_type, source_id)
  values (p_event, p_user, p_key, p_delta, p_source, p_source_id)
  on conflict (event_id, user_id, award_key) do nothing;
  return found;
end $$;

create or replace function private.grant_collectible(p_event uuid, p_user uuid, p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.user_collectibles (event_id, user_id, collectible_id)
  select p_event, p_user, c.id from public.collectibles c where c.event_id = p_event and c.key = p_key
  on conflict do nothing;
  return found;
end $$;

create or replace function private.audit(p_event uuid, p_action text, p_target_type text, p_target_id text, p_meta jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into private.audit_log (event_id, actor_id, action, target_type, target_id, redacted_metadata)
  values (p_event, auth.uid(), p_action, p_target_type, p_target_id, p_meta);
$$;

create or replace function private.size_rank(s text)
returns integer language sql immutable as $$ select case s when 'sm' then 1 when 'md' then 2 else 3 end $$;

-- ───────────────────────── public: entry ─────────────────────────

create or replace function public.server_now()
returns timestamptz language sql stable as $$ select now() $$;

-- Minimal safe metadata for the QR landing; callable signed-out. Drafts are invisible.
create or replace function public.event_teaser(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'slug', e.slug, 'title', e.title_i18n, 'status', e.status,
    'startsAt', e.starts_at, 'endsAt', e.ends_at, 'timezone', e.timezone,
    'allowGuests', coalesce((e.settings ->> 'allow_guests')::boolean, false),
    'isMember', private.is_active_member(e.id),
    'serverNow', now())
  from public.events e
  where e.slug = p_slug and e.status in ('live', 'paused', 'archived');
$$;

create or replace function public.join_event(p_slug text, p_alias text, p_invite text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.uid();
  e public.events;
  m public.memberships;
  v_alias text := btrim(p_alias);
begin
  perform private.rate_limit('join', 5);
  select * into e from public.events where slug = p_slug and status = 'live';
  if not found then perform private.fail('TV404', 'event_not_found'); end if;

  select * into m from public.memberships where event_id = e.id and user_id = v_uid;
  if found then
    if m.status <> 'active' then perform private.fail('TV403', 'membership_suspended'); end if;
    return jsonb_build_object('eventId', e.id, 'role', m.role, 'joined', false);
  end if;

  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     and not coalesce((e.settings ->> 'allow_guests')::boolean, false) then
    perform private.fail('TV403', 'guests_not_allowed');
  end if;
  if char_length(coalesce(v_alias, '')) not between 2 and 24 then perform private.fail('TV400', 'invalid_alias'); end if;
  if p_invite is null then perform private.fail('TV403', 'invite_required'); end if;

  update private.invites i set uses = i.uses + 1
  where i.event_id = e.id and i.token_hash = sha256(convert_to(p_invite, 'UTF8'))
    and i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses);
  if not found then perform private.fail('TV403', 'invite_invalid'); end if;

  insert into public.memberships (event_id, user_id, public_alias) values (e.id, v_uid, v_alias)
  on conflict do nothing;
  insert into public.profiles (user_id, display_name) values (v_uid, v_alias) on conflict do nothing;
  return jsonb_build_object('eventId', e.id, 'role', 'member', 'joined', true);
end $$;

create or replace function public.update_me(
  p_event uuid,
  p_alias text default null,
  p_leaderboard_opt_in boolean default null,
  p_locale text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  m := private.require_member(p_event, p_lock => true);
  if p_alias is not null and char_length(btrim(p_alias)) not between 2 and 24 then
    perform private.fail('TV400', 'invalid_alias');
  end if;
  if p_locale is not null and p_locale not in ('en', 'ja') then perform private.fail('TV400', 'invalid_locale'); end if;
  update public.memberships
     set public_alias = coalesce(btrim(p_alias), public_alias),
         leaderboard_opt_in = coalesce(p_leaderboard_opt_in, leaderboard_opt_in)
   where event_id = p_event and user_id = m.user_id
  returning * into m;
  if p_locale is not null then
    update public.profiles set locale = p_locale, updated_at = now() where user_id = m.user_id;
  end if;
  return jsonb_build_object('alias', m.public_alias, 'leaderboardOptIn', m.leaderboard_opt_in, 'serverNow', now());
end $$;

-- Privacy: removes the caller's membership and, via FK cascades, all their event data. Works while paused/archived.
create or replace function public.delete_my_event_data(p_event uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.uid();
begin
  delete from public.memberships where event_id = p_event and user_id = v_uid;
  if not found then perform private.fail('TV404', 'event_not_found'); end if;
  perform private.audit(p_event, 'member.self_delete', 'membership', null);
  return jsonb_build_object('deleted', true, 'serverNow', now());
end $$;

-- ───────────────────────── public: shared tree ─────────────────────────

create or replace function public.place_ornament(
  p_event uuid, p_catalog uuid, p_anchor uuid, p_color text, p_wish text, p_key uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_payload jsonb := jsonb_build_object('event', p_event, 'catalog', p_catalog, 'anchor', p_anchor, 'color', p_color, 'wish', p_wish);
  v_res jsonb;
  m public.memberships;
  e public.events;
  cat public.ornament_catalog;
  anc public.anchors;
  v_count integer;
  v_orn uuid;
  v_wish uuid;
  v_wish_status text;
  v_body text := nullif(btrim(coalesce(p_wish, '')), '');
begin
  v_res := private.receipt_lookup(p_event, 'place_ornament', p_key, v_payload);
  if v_res is not null then return v_res; end if;

  m := private.require_member(p_event, p_lock => true); -- row lock serializes this member's cap check
  e := private.require_writable(p_event);
  perform private.rate_limit('place', 10);

  select * into cat from public.ornament_catalog where id = p_catalog and event_id = p_event and enabled;
  if not found then perform private.fail('TV404', 'catalog_not_found'); end if;
  if (cat.unlock_type = 'admin' and m.role <> 'admin')
     or (cat.unlock_type = 'earned' and not exists (
           select 1 from public.ornament_entitlements t
           where t.event_id = p_event and t.user_id = m.user_id and t.catalog_id = cat.id)) then
    perform private.fail('TV403', 'not_entitled');
  end if;
  if not (p_color = any (cat.color_options)) then perform private.fail('TV400', 'invalid_color'); end if;
  if v_body is not null and char_length(v_body) > 600 then perform private.fail('TV400', 'wish_too_long'); end if;

  select * into anc from public.anchors
  where id = p_anchor and event_id = p_event and model_id = e.active_model_id and enabled;
  if not found then perform private.fail('TV404', 'anchor_not_found'); end if;
  if private.size_rank(cat.size_class) > private.size_rank(anc.size_class) then
    perform private.fail('TV400', 'ornament_too_large_for_anchor');
  end if;

  select count(*) into v_count from public.ornaments
  where event_id = p_event and user_id = m.user_id and status = 'active';
  if v_count >= coalesce((e.settings ->> 'max_ornaments_per_member')::integer, 5) then
    perform private.fail('TV409', 'ornament_limit');
  end if;

  begin
    insert into public.ornaments (event_id, model_id, anchor_id, catalog_id, user_id, color)
    values (p_event, e.active_model_id, p_anchor, p_catalog, m.user_id, p_color)
    returning id into v_orn;
  exception when unique_violation then
    perform private.fail('TV409', 'anchor_taken');
  end;

  if v_body is not null then
    insert into public.wishes (event_id, ornament_id, user_id, body, status)
    values (p_event, v_orn, m.user_id, v_body,
            case when coalesce((e.settings ->> 'premoderation')::boolean, true) then 'pending' else 'approved' end)
    returning id, status into v_wish, v_wish_status;
    if v_wish_status = 'approved' then
      perform private.award(p_event, m.user_id, 'first_wish', 10, 'wish', v_wish);
    end if;
  end if;
  perform private.grant_collectible(p_event, m.user_id, 'badge_first_ornament');

  v_res := jsonb_build_object(
    'ornament', jsonb_build_object('id', v_orn, 'anchorId', p_anchor, 'catalogId', p_catalog, 'color', p_color,
                                   'status', 'active', 'revision', 1),
    'wish', case when v_wish is null then null
                 else jsonb_build_object('id', v_wish, 'status', v_wish_status, 'revision', 1) end,
    'serverNow', now());
  perform private.receipt_store(p_event, 'place_ornament', p_key, v_payload, v_res);
  return v_res;
end $$;

create or replace function public.edit_wish(p_wish uuid, p_body text, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  w public.wishes;
  e public.events;
  v_body text := btrim(coalesce(p_body, ''));
  v_premod boolean;
begin
  select * into w from public.wishes where id = p_wish for update;
  if not found or w.user_id <> private.uid() then perform private.fail('TV404', 'wish_not_found'); end if;
  perform private.require_member(w.event_id);
  e := private.require_writable(w.event_id);
  perform private.rate_limit('wish', 10);
  if w.status = 'removed' then perform private.fail('TV409', 'wish_removed'); end if;
  if w.revision <> p_expected_revision then perform private.fail('TV409', 'stale_revision'); end if;
  if char_length(v_body) not between 1 and 600 then perform private.fail('TV400', 'invalid_wish'); end if;

  v_premod := coalesce((e.settings ->> 'premoderation')::boolean, true);
  update public.wishes
     set body = v_body, revision = revision + 1, updated_at = now(),
         status = case when v_premod then 'pending' else 'approved' end,
         moderated_at = null, moderated_by = null, moderation_reason = null
   where id = p_wish
  returning * into w;
  if w.status = 'approved' then perform private.award(w.event_id, w.user_id, 'first_wish', 10, 'wish', w.id); end if;
  return jsonb_build_object('id', w.id, 'status', w.status, 'revision', w.revision, 'serverNow', now());
end $$;

-- Owner removal. Allowed while paused/archived (it is a deletion). Releases the anchor; points are kept
-- because awards are keyed per event, so remove/re-place cannot farm them.
create or replace function public.remove_ornament(p_ornament uuid, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.ornaments;
begin
  select * into o from public.ornaments where id = p_ornament for update;
  if not found or o.user_id <> private.uid() then perform private.fail('TV404', 'ornament_not_found'); end if;
  if o.status in ('active', 'unplaced') then
    if o.revision <> p_expected_revision then perform private.fail('TV409', 'stale_revision'); end if;
    update public.ornaments set status = 'removed', revision = revision + 1, updated_at = now()
     where id = o.id returning * into o;
    update public.wishes set status = 'removed', revision = revision + 1, updated_at = now()
     where ornament_id = o.id and status <> 'removed';
  end if;
  return jsonb_build_object('id', o.id, 'status', o.status, 'revision', o.revision, 'serverNow', now());
end $$;

create or replace function private.reaction_counts(p_wish uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'heart', count(*) filter (where type = 'heart'),
    'star', count(*) filter (where type = 'star'),
    'snowflake', count(*) filter (where type = 'snowflake'))
  from public.reactions where wish_id = p_wish;
$$;

create or replace function public.set_reaction(p_wish uuid, p_type text, p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.wishes; v_uid uuid := private.uid();
begin
  select * into w from public.wishes where id = p_wish and status = 'approved';
  if not found then perform private.fail('TV404', 'wish_not_found'); end if;
  perform private.require_member(w.event_id);
  perform private.require_writable(w.event_id);
  if p_type not in ('heart', 'star', 'snowflake') then perform private.fail('TV400', 'invalid_reaction'); end if;
  perform private.rate_limit('react', 30);
  if p_active then
    insert into public.reactions (event_id, wish_id, user_id, type) values (w.event_id, w.id, v_uid, p_type)
    on conflict do nothing;
  else
    delete from public.reactions where wish_id = w.id and user_id = v_uid and type = p_type;
  end if;
  return jsonb_build_object('wishId', w.id, 'counts', private.reaction_counts(w.id), 'serverNow', now());
end $$;

create or replace function public.report_wish(p_wish uuid, p_reason text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.wishes;
begin
  select * into w from public.wishes where id = p_wish and status = 'approved';
  if not found then perform private.fail('TV404', 'wish_not_found'); end if;
  perform private.require_member(w.event_id);
  if p_reason not in ('spam', 'offensive', 'personal_info', 'other') then perform private.fail('TV400', 'invalid_reason'); end if;
  if char_length(coalesce(p_note, '')) > 500 then perform private.fail('TV400', 'note_too_long'); end if;
  perform private.rate_limit('report', 10);
  insert into public.reports (event_id, wish_id, reporter_id, reason, note)
  values (w.event_id, w.id, private.uid(), p_reason, nullif(btrim(p_note), ''))
  on conflict (wish_id, reporter_id) do nothing;
  return jsonb_build_object('reported', true, 'serverNow', now());
end $$;

create or replace function public.moderate_wish(p_wish uuid, p_action text, p_reason text, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.wishes; v_status text;
begin
  select * into w from public.wishes where id = p_wish for update;
  if not found then perform private.fail('TV404', 'wish_not_found'); end if;
  perform private.require_member(w.event_id, array['moderator', 'admin']);
  if w.revision <> p_expected_revision then perform private.fail('TV409', 'stale_revision'); end if;
  v_status := case p_action when 'approve' then 'approved' when 'reject' then 'rejected' when 'remove' then 'removed' end;
  if v_status is null then perform private.fail('TV400', 'invalid_action'); end if;
  if p_action <> 'approve' and char_length(btrim(coalesce(p_reason, ''))) = 0 then
    perform private.fail('TV400', 'reason_required');
  end if;

  update public.wishes
     set status = v_status, revision = revision + 1, updated_at = now(), moderated_at = now(),
         moderated_by = auth.uid(), moderation_reason = nullif(btrim(p_reason), '')
   where id = w.id returning * into w;
  if p_action = 'remove' and w.ornament_id is not null then
    update public.ornaments set status = 'hidden', revision = revision + 1, updated_at = now()
     where id = w.ornament_id and status = 'active';
  end if;
  if p_action = 'approve' then
    perform private.award(w.event_id, w.user_id, 'first_wish', 10, 'wish', w.id);
  end if;
  update public.reports
     set status = case when p_action = 'approve' then 'dismissed' else 'actioned' end,
         reviewed_by = auth.uid(), reviewed_at = now()
   where wish_id = w.id and status = 'open';
  -- reason text may quote the wish; keep it out of the audit log
  perform private.audit(w.event_id, 'wish.' || p_action, 'wish', w.id::text);
  return jsonb_build_object('id', w.id, 'status', w.status, 'revision', w.revision, 'serverNow', now());
end $$;

-- Approved wishes, newest first, cursor = (created_at, id) of the last row seen.
create or replace function public.list_wishes(
  p_event uuid, p_before timestamptz default null, p_before_id uuid default null, p_limit integer default 30
) returns table (
  id uuid, ornament_id uuid, alias text, body text, created_at timestamptz,
  heart bigint, star bigint, snowflake bigint, mine text[]
) language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_event);
  return query
  select w.id, w.ornament_id, m.public_alias, w.body, w.created_at,
         count(*) filter (where r.type = 'heart'),
         count(*) filter (where r.type = 'star'),
         count(*) filter (where r.type = 'snowflake'),
         coalesce(array_agg(r.type) filter (where r.user_id = auth.uid()), '{}')
    from public.wishes w
    join public.memberships m on m.event_id = w.event_id and m.user_id = w.user_id
    left join public.reactions r on r.wish_id = w.id
   where w.event_id = p_event and w.status = 'approved'
     and (p_before is null or (w.created_at, w.id) < (p_before, p_before_id))
   group by w.id, m.public_alias
   order by w.created_at desc, w.id desc
   limit least(greatest(p_limit, 1), 100);
end $$;

-- ───────────────────────── public: advent ─────────────────────────

create or replace function public.get_calendar(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := private.uid();
begin
  perform private.require_member(p_event);
  return jsonb_build_object('serverNow', now(), 'days', coalesce((
    select jsonb_agg(jsonb_build_object(
      'dayNo', d.day_no, 'type', d.type, 'unlockAt', d.unlock_at, 'closesAt', d.close_at, 'teaser', d.teaser_i18n,
      'status', case
        when d.unlock_at > now() then 'locked'
        when exists (select 1 from public.challenges c where c.day_id = d.id)
             and not exists (select 1 from public.challenges c where c.day_id = d.id
                             and not exists (select 1 from public.challenge_completions cc
                                             where cc.challenge_id = c.id and cc.user_id = v_uid)) then 'completed'
        when exists (select 1 from public.day_claims dc where dc.day_id = d.id and dc.user_id = v_uid) then 'opened'
        else 'available' end
    ) order by d.day_no)
    from public.advent_days d where d.event_id = p_event and d.enabled), '[]'::jsonb));
end $$;

-- Opening is naturally idempotent: unique (event, day, user) claim + unique award keys.
-- Unlock is judged by the DB clock only. Re-reading an existing claim works even after the event closes.
create or replace function public.claim_advent_day(p_event uuid, p_day_no integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  e public.events;
  d public.advent_days;
  c public.day_claims;
  ac private.advent_content;
  v_first boolean := false;
begin
  m := private.require_member(p_event);
  select * into d from public.advent_days where event_id = p_event and day_no = p_day_no and enabled;
  if not found then perform private.fail('TV404', 'day_not_found'); end if;

  select * into c from public.day_claims where day_id = d.id and user_id = m.user_id;
  if not found then
    select * into e from public.events where id = p_event;
    if e.status <> 'live' then perform private.fail('TV403', 'event_not_writable'); end if;
    if d.unlock_at > now() then perform private.fail('TV403', 'day_locked'); end if;
    if d.close_at is not null and d.close_at <= now() then perform private.fail('TV403', 'day_closed'); end if;
    insert into public.day_claims (event_id, day_id, user_id, content_version)
    values (p_event, d.id, m.user_id, d.content_version)
    on conflict (event_id, day_id, user_id) do nothing;
    v_first := found;
    select * into c from public.day_claims where day_id = d.id and user_id = m.user_id;
  end if;

  select * into ac from private.advent_content where day_id = d.id and version = c.content_version;

  if v_first then
    perform private.award(p_event, m.user_id, 'day:' || d.day_no || ':open',
                          coalesce((ac.reward_config ->> 'points')::integer, 10), 'advent', d.id);
    if ac.reward_config ? 'collectible' then
      perform private.grant_collectible(p_event, m.user_id, ac.reward_config ->> 'collectible');
    end if;
    if ac.reward_config ? 'catalog' then
      insert into public.ornament_entitlements (event_id, user_id, catalog_id, source_key)
      select p_event, m.user_id, k.id, 'day:' || d.day_no
        from public.ornament_catalog k where k.event_id = p_event and k.key = ac.reward_config ->> 'catalog'
      on conflict do nothing;
    end if;
    if (select count(*) from public.day_claims where event_id = p_event and user_id = m.user_id) >= 5 then
      perform private.grant_collectible(p_event, m.user_id, 'badge_five_days');
    end if;
  end if;

  return jsonb_build_object(
    'dayNo', d.day_no, 'type', d.type,
    'content', coalesce(ac.content_i18n, '{}'), 'payload', coalesce(ac.payload, '{}'),
    'challengeIds', coalesce((select jsonb_agg(ch.id) from public.challenges ch where ch.day_id = d.id), '[]'),
    'claim', jsonb_build_object('id', c.id, 'openedAt', c.opened_at, 'contentVersion', c.content_version, 'firstOpen', v_first),
    'serverNow', now());
end $$;

-- ───────────────────────── public: challenges ─────────────────────────

create or replace function public.submit_challenge(p_challenge uuid, p_answer jsonb, p_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ch public.challenges;
  m public.memberships;
  a public.challenge_attempts;
  s private.challenge_secrets;
  v_n integer;
  v_last timestamptz;
  v_correct boolean;
  v_result text;
begin
  if p_key is null then perform private.fail('TV400', 'idempotency_key_required'); end if;
  if jsonb_typeof(p_answer) <> 'object' or pg_column_size(p_answer) > 2000 then
    perform private.fail('TV400', 'invalid_answer');
  end if;
  select * into ch from public.challenges where id = p_challenge;
  if not found then perform private.fail('TV404', 'challenge_not_found'); end if;
  m := private.require_member(ch.event_id);
  if ch.unlock_at > now() then perform private.fail('TV404', 'challenge_not_found'); end if; -- invisible until unlock

  -- one submission at a time per user+challenge (two tabs, double taps)
  perform pg_advisory_xact_lock(hashtextextended('challenge:' || ch.id::text || ':' || m.user_id::text, 0));

  select * into a from public.challenge_attempts
   where challenge_id = ch.id and user_id = m.user_id and idempotency_key = p_key;
  if found then
    if a.answer <> p_answer then perform private.fail('TV409', 'idempotency_key_reused'); end if;
    return jsonb_build_object('attemptId', a.id, 'result', a.result, 'replayed', true, 'serverNow', now());
  end if;

  if exists (select 1 from public.challenge_completions where challenge_id = ch.id and user_id = m.user_id) then
    return jsonb_build_object('result', 'already_completed', 'serverNow', now());
  end if;

  perform private.require_writable(ch.event_id);
  if ch.close_at is not null and ch.close_at <= now() then perform private.fail('TV403', 'challenge_closed'); end if;

  select count(*), max(submitted_at) into v_n, v_last
    from public.challenge_attempts where challenge_id = ch.id and user_id = m.user_id;
  if v_n >= ch.max_attempts then perform private.fail('TV409', 'no_attempts_left'); end if;
  if v_last is not null and v_last + make_interval(secs => ch.cooldown_seconds) > now() then
    perform private.fail('TV429', 'cooldown');
  end if;
  perform private.rate_limit('challenge', 20);

  select * into s from private.challenge_secrets where challenge_id = ch.id;
  if not found then perform private.fail('TV404', 'challenge_not_found'); end if;
  v_correct := case ch.type
    when 'hunt' then
      (select coalesce(array_agg(distinct x order by x), '{}') from jsonb_array_elements_text(
         case when jsonb_typeof(p_answer -> 'found') = 'array' then p_answer -> 'found' else '[]' end) x)
      = (select array_agg(distinct x order by x) from jsonb_array_elements_text(s.answer_config -> 'hotspots') x)
    else (p_answer ->> 'choice') is not distinct from (s.answer_config ->> 'choice')
  end;
  -- the final deduction is an official one-shot whose verdict is revealed on the finale, not now
  v_result := case when ch.type = 'deduction' then 'submitted' when v_correct then 'correct' else 'incorrect' end;

  insert into public.challenge_attempts (event_id, challenge_id, user_id, idempotency_key, attempt_no, answer, result)
  values (ch.event_id, ch.id, m.user_id, p_key, v_n + 1, p_answer, v_result)
  returning * into a;

  if v_result = 'correct' then
    insert into public.challenge_completions (event_id, challenge_id, user_id, attempt_id)
    values (ch.event_id, ch.id, m.user_id, a.id);
    perform private.award(ch.event_id, m.user_id, 'challenge:' || ch.id, ch.reward_points, 'challenge', ch.id);
    if ch.reward_collectible is not null then
      perform private.grant_collectible(ch.event_id, m.user_id, ch.reward_collectible);
    end if;
  end if;

  return jsonb_build_object(
    'attemptId', a.id, 'result', v_result, 'attemptsLeft', ch.max_attempts - a.attempt_no,
    'pointsAwarded', case when v_result = 'correct' then ch.reward_points else 0 end, 'serverNow', now());
end $$;

-- ───────────────────────── public: progress ─────────────────────────

create or replace function public.my_progress(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.memberships; v_points bigint;
begin
  m := private.require_member(p_event);
  select coalesce(sum(delta), 0) into v_points from public.point_ledger where event_id = p_event and user_id = m.user_id;
  return jsonb_build_object(
    'points', v_points,
    'rank', case when m.leaderboard_opt_in then (
      select count(*) + 1 from (
        select l.user_id from public.point_ledger l
          join public.memberships mm on mm.event_id = l.event_id and mm.user_id = l.user_id
         where l.event_id = p_event and mm.leaderboard_opt_in and mm.status = 'active'
         group by l.user_id having sum(l.delta) > v_points) better) end,
    'openedDays', (select coalesce(jsonb_agg(d.day_no order by d.day_no), '[]') from public.day_claims c
                     join public.advent_days d on d.id = c.day_id where c.event_id = p_event and c.user_id = m.user_id),
    'collectibles', (select coalesce(jsonb_agg(k.key), '[]') from public.user_collectibles u
                       join public.collectibles k on k.id = u.collectible_id
                      where u.event_id = p_event and u.user_id = m.user_id),
    'serverNow', now());
end $$;

-- Opted-in only; equal scores share a rank; ties listed by alias.
create or replace function public.leaderboard(p_event uuid, p_limit integer default 50, p_offset integer default 0)
returns table (rank bigint, alias text, points bigint, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_event);
  return query
  select rank() over (order by coalesce(sum(l.delta), 0) desc), m.public_alias, coalesce(sum(l.delta), 0)::bigint,
         m.user_id = auth.uid()
    from public.memberships m
    left join public.point_ledger l on l.event_id = m.event_id and l.user_id = m.user_id
   where m.event_id = p_event and m.status = 'active' and m.leaderboard_opt_in
   group by m.user_id, m.public_alias
   order by 1, 2
   limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;

-- ───────────────────────── admin ─────────────────────────

-- Returns the raw token once; only its sha256 is stored. ~244 bits from two v4 UUIDs (CSPRNG).
create or replace function public.create_invite(p_event uuid, p_expires_at timestamptz default null, p_max_uses integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id uuid;
begin
  perform private.require_member(p_event, array['admin']);
  insert into private.invites (event_id, token_hash, expires_at, max_uses, created_by)
  values (p_event, sha256(convert_to(v_token, 'UTF8')), p_expires_at, p_max_uses, auth.uid())
  returning id into v_id;
  perform private.audit(p_event, 'invite.create', 'invite', v_id::text,
                        jsonb_build_object('expiresAt', p_expires_at, 'maxUses', p_max_uses));
  return jsonb_build_object('id', v_id, 'token', v_token);
end $$;

create or replace function public.revoke_invite(p_event uuid, p_invite uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member(p_event, array['admin']);
  update private.invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite and event_id = p_event;
  if not found then perform private.fail('TV404', 'invite_not_found'); end if;
  perform private.audit(p_event, 'invite.revoke', 'invite', p_invite::text);
  return jsonb_build_object('revoked', true);
end $$;

create or replace function public.set_member_role(p_event uuid, p_user uuid, p_role text, p_status text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  perform private.require_member(p_event, array['admin']);
  if p_user = auth.uid() then perform private.fail('TV403', 'cannot_change_own_role'); end if;
  if p_role not in ('member', 'moderator', 'admin') or coalesce(p_status, 'active') not in ('active', 'suspended') then
    perform private.fail('TV400', 'invalid_role');
  end if;
  update public.memberships set role = p_role, status = coalesce(p_status, status)
   where event_id = p_event and user_id = p_user returning * into m;
  if not found then perform private.fail('TV404', 'member_not_found'); end if;
  perform private.audit(p_event, 'member.role', 'membership', p_user::text,
                        jsonb_build_object('role', m.role, 'status', m.status));
  return jsonb_build_object('role', m.role, 'status', m.status);
end $$;

create or replace function public.set_event_status(p_event uuid, p_status text, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  perform private.require_member(p_event, array['admin']);
  if p_status not in ('draft', 'live', 'paused', 'archived') then perform private.fail('TV400', 'invalid_status'); end if;
  update public.events set status = p_status, revision = revision + 1, updated_at = now()
   where id = p_event and revision = p_expected_revision returning * into e;
  if not found then perform private.fail('TV409', 'stale_revision'); end if;
  perform private.audit(p_event, 'event.status', 'event', p_event::text, jsonb_build_object('status', p_status));
  return jsonb_build_object('status', e.status, 'revision', e.revision);
end $$;

-- Switch the active tree model. Ornaments move by anchor key mapping {"oldKey":"newKey"}; unmapped or
-- colliding ones become 'unplaced' inventory, never silently deleted. Dry run (default) only reports.
create or replace function public.publish_model(p_event uuid, p_model uuid, p_mapping jsonb default '{}', p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.events;
  v_old uuid;
  v_moved integer := 0;
  v_unplaced integer := 0;
begin
  perform private.require_member(p_event, array['admin']);
  select * into e from public.events where id = p_event for update;
  v_old := e.active_model_id;
  if not exists (select 1 from public.tree_models where id = p_model and event_id = p_event
                 and status in ('validated', 'published')) then
    perform private.fail('TV404', 'model_not_publishable');
  end if;
  if not exists (select 1 from public.anchors where model_id = p_model and enabled) then
    perform private.fail('TV400', 'model_has_no_anchors');
  end if;

  if v_old is not null and v_old <> p_model then
    create temporary table if not exists pg_temp.tv_moves (ornament_id uuid, new_anchor uuid, keep boolean) on commit drop;
    truncate pg_temp.tv_moves;
    insert into pg_temp.tv_moves
    select o.id, na.id,
           na.id is not null and row_number() over (partition by na.id order by o.created_at, o.id) = 1
      from public.ornaments o
      join public.anchors a on a.id = o.anchor_id
      left join public.anchors na on na.model_id = p_model and na.enabled and na.key = p_mapping ->> a.key
     where o.event_id = p_event and o.model_id = v_old and o.status = 'active';
    select count(*) filter (where keep), count(*) filter (where not keep) into v_moved, v_unplaced from pg_temp.tv_moves;

    if not p_dry_run then
      update public.ornaments o set status = 'unplaced', anchor_id = null, revision = o.revision + 1, updated_at = now()
        from pg_temp.tv_moves mv where mv.ornament_id = o.id and not mv.keep;
      update public.ornaments o set model_id = p_model, anchor_id = mv.new_anchor, revision = o.revision + 1, updated_at = now()
        from pg_temp.tv_moves mv where mv.ornament_id = o.id and mv.keep;
    end if;
  end if;

  if not p_dry_run then
    update public.tree_models set status = 'retired' where id = v_old and id <> p_model;
    update public.tree_models set status = 'published' where id = p_model;
    update public.events set active_model_id = p_model, revision = revision + 1, updated_at = now() where id = p_event;
    perform private.audit(p_event, 'model.publish', 'tree_model', p_model::text,
                          jsonb_build_object('from', v_old, 'moved', v_moved, 'unplaced', v_unplaced));
  end if;
  return jsonb_build_object('dryRun', p_dry_run, 'from', v_old, 'to', p_model, 'moved', v_moved, 'unplaced', v_unplaced);
end $$;

-- ───────────────────────── grants ─────────────────────────
-- Everything in public: authenticated only (anon gets the teaser). Private helpers: owner only,
-- except the two RLS helpers granted in 0200.

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, n.nspname as ns
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.ns = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function private.is_active_member(uuid), private.has_event_role(uuid, text[]) to authenticated;
grant execute on function public.event_teaser(text), public.server_now() to anon;
