-- Isolated rehearsal, outside the pinned deployment order. No historical backfill.
begin;
create table maintenance_private.care_actions(
 history_id uuid primary key references public.maintenance_history(id) on delete cascade,
 task_id uuid not null references public.maintenance_tasks(id) on delete cascade,
 home_id uuid not null references public.homes(id) on delete cascade,
 actor uuid not null references auth.users(id) on delete cascade,
 recorded_at timestamptz not null default clock_timestamp(),
 previous_last date, previous_due date not null, undoable boolean not null default true
);
create index care_actions_actor on maintenance_private.care_actions(home_id,actor);
create index care_actions_user on maintenance_private.care_actions(actor);
create index care_actions_task on maintenance_private.care_actions(task_id) where undoable;
alter table maintenance_private.care_actions enable row level security;
revoke all on maintenance_private.care_actions from public, anon, authenticated, service_role;

-- The erasure worker has no direct read/write access to this private table.
-- A partial restore can reintroduce an attribution after the normal cascade.
-- Stop the checkpoint atomically. Never guess which registration owns an
-- unscoped, stale actor ID or silently delete the family's history.
create function maintenance_private.guard_care_erasure() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 -- Keep retries, deferral and failure reporting available even if a
 -- restored job already had records_erased set before the inconsistency.
 if tg_op='UPDATE' and old.records_erased and new.state<>'complete' then return new;end if;
 if (new.records_erased or new.state='complete') and exists(
  select 1 from maintenance_private.care_actions a where a.actor=new.user_id
 ) then raise exception 'Care attribution remains';end if;
 return new;
end;$$;
revoke all on function maintenance_private.guard_care_erasure() from public,anon,authenticated,service_role;
create trigger care_erasure_check before insert or update of records_erased,state
 on maintenance_private.account_deletion_requests
 for each row execute function maintenance_private.guard_care_erasure();

-- The caller can never supply a display name, actor, old dates or timestamp.
-- Only a new row from the live completion operation gets a receipt.
create function maintenance_private.record_care(target uuid) returns void
language plpgsql security definer set search_path='' as $$
declare t public.maintenance_tasks; hid uuid; entry uuid; today date;
begin
 if auth.uid() is null or not maintenance_private.maintenance_account_is_open() then raise exception 'Task unavailable';end if;
 select x.* into t from public.maintenance_tasks x where x.id=target
 and exists(select 1 from public.products p where p.id=x."productId" and maintenance_private.access_home(p."homeId")) for update;
 select "homeId" into hid from public.products where id=t."productId" for share;
 if hid is null or not maintenance_private.access_home(hid) then raise exception 'Task unavailable';end if;
 perform 1 from public.homes where id=hid for share;
 if not maintenance_private.owns_home(hid) then
  perform 1 from public.home_members where "homeId"=hid and user_id=auth.uid() for share;
  if not found then raise exception 'Task unavailable';end if;
 end if;
 today := (clock_timestamp() at time zone 'Asia/Tokyo')::date;
 insert into public.maintenance_history("taskId","productId","completedAt") values(t.id,t."productId",today)
 on conflict ("taskId","completedAt") do nothing returning id into entry;
 if entry is null then return;end if;
 update public.maintenance_tasks set "lastCompletedAt"=today,"nextDueAt"=today+t."intervalDays" where id=t.id;
 insert into maintenance_private.care_actions(history_id,task_id,home_id,actor,previous_last,previous_due)
 values(entry,t.id,hid,auth.uid(),t."lastCompletedAt",t."nextDueAt");
end;$$;
create or replace function public.complete_maintenance(task_id uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 -- Report a closed or unbound app session before RLS can turn it into
 -- a missing record. PostgREST returns 403 to authenticated clients.
 if maintenance_private.maintenance_account_is_open() is not true then
  raise insufficient_privilege using message='App account closed';
 end if;
 -- The authorized helper locks and rechecks the row. An invoker-side
 -- FOR UPDATE would require retaining direct PATCH permission.
 perform 1 from public.maintenance_tasks where id=task_id;
 if not found then raise exception 'Task unavailable';end if;
 perform maintenance_private.record_care(task_id);
end;$$;

-- Full snapshot comparison catches changes to names and notes as well as
-- dates. The caller cannot move a task or edit the completion itself.
create function maintenance_private.edit_care_task(original jsonb, proposed jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 t public.maintenance_tasks;
 baseline public.maintenance_tasks;
 edited public.maintenance_tasks;
 hid uuid;
begin
 if auth.uid() is null or not maintenance_private.maintenance_account_is_open()
   or jsonb_typeof(original) is distinct from 'object'
   or jsonb_typeof(proposed) is distinct from 'object'
 then raise exception 'Task unavailable';end if;
 baseline:=jsonb_populate_record(null::public.maintenance_tasks,original);
 edited:=jsonb_populate_record(null::public.maintenance_tasks,proposed);
 select x.* into t from public.maintenance_tasks x
 where x.id=baseline.id and exists(
  select 1 from public.products p where p.id=x."productId" and maintenance_private.access_home(p."homeId")
 ) for update;
 if not found then raise exception 'Task unavailable';end if;
 select "homeId" into hid from public.products where id=t."productId" for share;
 if hid is null or not maintenance_private.access_home(hid) then raise exception 'Task unavailable';end if;
 perform 1 from public.homes where id=hid for share;
 if not maintenance_private.owns_home(hid) then
  perform 1 from public.home_members where "homeId"=hid and user_id=auth.uid() for share;
  if not found then raise exception 'Task unavailable';end if;
 end if;
 if t is distinct from baseline or t.id is distinct from edited.id
    or t."productId" is distinct from edited."productId"
    or t."lastCompletedAt" is distinct from edited."lastCompletedAt"
 then raise exception 'Task changed';end if;
 update public.maintenance_tasks set name=edited.name,kind=edited.kind,
   "intervalDays"=edited."intervalDays","nextDueAt"=edited."nextDueAt",
   "sourceKind"=edited."sourceKind","sourceUrl"=edited."sourceUrl",
   "sourceNote"=edited."sourceNote","sourceFrequency"=edited."sourceFrequency"
 where id=t.id;
 if not found then raise exception 'Task unavailable';end if;
 return t.id;
end;$$;

create function public.edit_maintenance_task(original jsonb, proposed jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
begin
 -- Report a closed or unbound app session before RLS can turn it into
 -- a missing record. PostgREST returns 403 to authenticated clients.
 if maintenance_private.maintenance_account_is_open() is not true then
  raise insufficient_privilege using message='App account closed';
 end if;
 if not exists(select 1 from public.maintenance_tasks where id=(original->>'id')::uuid)
 then raise exception 'Task unavailable';end if;
 return maintenance_private.edit_care_task(original,proposed);
end;$$;
revoke all on function public.edit_maintenance_task(jsonb,jsonb),
 maintenance_private.edit_care_task(jsonb,jsonb) from public,anon,service_role;
grant execute on function public.edit_maintenance_task(jsonb,jsonb),
 maintenance_private.edit_care_task(jsonb,jsonb) to authenticated;

-- Invalidate even when another editor changes a value and then changes it back.
create function maintenance_private.invalidate_care_action() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='maintenance_tasks' then
  if new."productId" is distinct from old."productId" then
   delete from maintenance_private.care_actions where task_id=old.id;
  else
   update maintenance_private.care_actions set undoable=false where task_id=old.id and undoable;
  end if;
 elsif tg_table_name='maintenance_history' then
  delete from maintenance_private.care_actions where history_id=old.id;
 elsif tg_table_name='products' then
  delete from maintenance_private.care_actions a using public.maintenance_tasks t where t."productId"=old.id and a.task_id=t.id;
 elsif tg_table_name='home_members' then
  delete from maintenance_private.care_actions where home_id=old."homeId" and actor=old.user_id;
 elsif tg_table_name='homes' then
  delete from maintenance_private.care_actions where home_id=old.id and actor=old.owner_id;
 end if;
 return null;
end;$$;
revoke all on function maintenance_private.invalidate_care_action() from public,anon,authenticated,service_role;
create trigger care_changed after update on public.maintenance_tasks for each row execute function maintenance_private.invalidate_care_action();
create trigger care_history_changed after update on public.maintenance_history for each row execute function maintenance_private.invalidate_care_action();
create trigger care_moved after update of "homeId" on public.products for each row when (old."homeId" is distinct from new."homeId") execute function maintenance_private.invalidate_care_action();
create trigger care_departed after delete on public.home_members for each row execute function maintenance_private.invalidate_care_action();
create trigger care_handed_off after update of owner_id on public.homes for each row when (old.owner_id is distinct from new.owner_id) execute function maintenance_private.invalidate_care_action();

create function maintenance_private.reverse_care(entry uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a maintenance_private.care_actions; t public.maintenance_tasks;
begin
 if auth.uid() is null or not maintenance_private.maintenance_account_is_open() then raise exception 'Undo unavailable';end if;
 select x.* into t from public.maintenance_tasks x join maintenance_private.care_actions c on c.task_id=x.id
 where c.history_id=entry and c.actor=auth.uid() for update of x;
 perform 1 from public.maintenance_history where id=entry and "taskId"=t.id and "completedAt"=t."lastCompletedAt" for update;
 if not found then raise exception 'Undo unavailable'; end if;
 select * into a from maintenance_private.care_actions where history_id=entry and actor=auth.uid() and undoable for update;
 if not found or not maintenance_private.access_home(a.home_id) or a.recorded_at < clock_timestamp()-interval '10 minutes'
    or a.task_id<>t.id or not exists(select 1 from public.products where id=t."productId" and "homeId"=a.home_id)
    or exists(select 1 from public.maintenance_history h where h."taskId"=t.id and h."completedAt">t."lastCompletedAt")
 then raise exception 'Undo unavailable';end if;
 delete from public.maintenance_history where id=entry;
 update public.maintenance_tasks set "lastCompletedAt"=a.previous_last,"nextDueAt"=a.previous_due where id=t.id;
end;$$;
create function public.undo_maintenance_completion(history_id uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 -- Report a closed or unbound app session before RLS can turn it into
 -- a missing record. PostgREST returns 403 to authenticated clients.
 if maintenance_private.maintenance_account_is_open() is not true then
  raise insufficient_privilege using message='App account closed';
 end if;
 if not exists(select 1 from public.maintenance_history where id=history_id) then raise exception 'Undo unavailable';end if;
 perform maintenance_private.reverse_care(history_id);
end;$$;

-- Names come from current membership only. No user IDs or emails in the returned JSON.
create function maintenance_private.care_activity() returns table(entry uuid, activity jsonb)
language sql stable security definer set search_path='' as $$
 select a.history_id,jsonb_build_object(
   'person',case when a.actor=auth.uid() then '自分' when h.owner_id=a.actor then '管理者' else m.nickname end,
   'minute',to_char(a.recorded_at at time zone 'Asia/Tokyo','HH24:MI'),
   'canUndo',a.actor=auth.uid() and a.undoable and a.recorded_at>=statement_timestamp()-interval '10 minutes')
 from maintenance_private.care_actions a join public.homes h on h.id=a.home_id
 join public.maintenance_tasks t on t.id=a.task_id
 join public.products p on p.id=t."productId" and p."homeId"=h.id
 join public.maintenance_history hist on hist.id=a.history_id and hist."taskId"=t.id and hist."productId"=p.id
 left join public.home_members m on m."homeId"=h.id and m.user_id=a.actor
 where auth.uid() is not null and maintenance_private.access_home(h.id)
 and (h.owner_id=a.actor or m.user_id is not null)
$$;
revoke all on function public.complete_maintenance(uuid), public.undo_maintenance_completion(uuid),
 maintenance_private.record_care(uuid),maintenance_private.reverse_care(uuid),maintenance_private.care_activity()
 from public,anon,service_role;
grant execute on function public.complete_maintenance(uuid), public.undo_maintenance_completion(uuid),
 maintenance_private.record_care(uuid),maintenance_private.reverse_care(uuid),maintenance_private.care_activity() to authenticated;
-- Protect live rows against direct REST mutations. Cascading product removal
-- and authorized reversal run outside these client policies.
create policy guard_live_history_delete on public.maintenance_history as restrictive for delete to authenticated
 using (id not in (select entry from maintenance_private.care_activity()));
create policy guard_live_history_change on public.maintenance_history as restrictive for update to authenticated
 using (id not in (select entry from maintenance_private.care_activity()))
 with check (id not in (select entry from maintenance_private.care_activity()));
create or replace function public.load_household() returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
 -- Report a closed or unbound app session before RLS can turn it into
 -- a missing record. PostgREST returns 403 to authenticated clients.
 if maintenance_private.maintenance_account_is_open() is not true then
  raise insufficient_privilege using message='App account closed';
 end if;
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- Serializes first-load retries; owned home creation no longer relies on a unique owner.
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if not exists (select 1 from public.homes where owner_id = auth.uid()) then
    insert into public.homes(owner_id) values (auth.uid());
  end if;
  return jsonb_build_object(
    'homes', (select coalesce(jsonb_agg((to_jsonb(h) - 'owner_id') || jsonb_build_object('role', case when h.owner_id = auth.uid() then 'owner' else 'member' end) order by h.name, h.id), '[]'::jsonb) from public.homes h),
    'products', (select coalesce(jsonb_agg(to_jsonb(p) order by p.name), '[]'::jsonb) from public.products p),
    'tasks', (select coalesce(jsonb_agg(to_jsonb(t) order by t."nextDueAt"), '[]'::jsonb) from public.maintenance_tasks t),
    'history', (select coalesce(jsonb_agg(to_jsonb(h) || case when a.entry is null then '{}'::jsonb else jsonb_build_object('activity',a.activity) end
      order by h."completedAt" desc,a.activity->>'minute' desc nulls last), '[]'::jsonb) from public.maintenance_history h left join maintenance_private.care_activity() a on a.entry=h.id)
  );
end; $$;
commit;
