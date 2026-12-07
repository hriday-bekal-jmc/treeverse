-- Realtime (spec §10): DB-triggered Broadcast on private topic `event:{eventId}` after commit.
-- Payloads are opaque invalidations ({type,id,revision}); clients refetch through RLS.
-- Never sent: wish bodies, pending/rejected wish activity, emails, scores, answers.

create or replace function private.broadcast_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_event uuid;
  v_type text;
  v_id uuid;
  v_rev integer;
begin
  if tg_table_name = 'ornaments' then
    v_type := 'ornament_changed';
    if tg_op = 'DELETE' then v_event := old.event_id; v_id := old.id; v_rev := old.revision;
    else v_event := new.event_id; v_id := new.id; v_rev := new.revision; end if;
  elsif tg_table_name = 'wishes' then
    -- only approved wishes (or ones leaving approved) are visible to others
    if not ((tg_op <> 'INSERT' and old.status = 'approved') or (tg_op <> 'DELETE' and new.status = 'approved')) then
      return null;
    end if;
    v_type := 'wish_changed';
    if tg_op = 'DELETE' then v_event := old.event_id; v_id := old.id; v_rev := old.revision;
    else v_event := new.event_id; v_id := new.id; v_rev := new.revision; end if;
  else -- reactions: carry the wish id so clients refetch its counts
    v_type := 'reactions_changed';
    if tg_op = 'DELETE' then v_event := old.event_id; v_id := old.wish_id;
    else v_event := new.event_id; v_id := new.wish_id; end if;
  end if;

  perform realtime.send(
    jsonb_build_object('type', v_type, 'id', v_id, 'revision', v_rev), 'invalidate', 'event:' || v_event::text, true);
  return null;
end $$;
revoke all on function private.broadcast_change() from public, anon, authenticated;

create trigger ornaments_broadcast after insert or update or delete on public.ornaments
  for each row execute function private.broadcast_change();
create trigger wishes_broadcast after insert or update or delete on public.wishes
  for each row execute function private.broadcast_change();
create trigger reactions_broadcast after insert or delete on public.reactions
  for each row execute function private.broadcast_change();

-- Receive-only for active members of the topic's event; no INSERT policy, so clients cannot broadcast.
create policy treeverse_event_topic_members on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) ~ '^event:[0-9a-f-]{36}$'
    and (select private.is_active_member(substring((select realtime.topic()) from 7)::uuid))
  );
