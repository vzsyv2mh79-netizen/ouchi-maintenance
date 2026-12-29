-- Stage 2 rehearsal only. Requires the stage 1 APIs and upgraded clients.
-- Keep inserts, reads, completion, undo and removal working. Direct PATCH
-- from old clients must fail even while a newer completion is uncommitted.
begin;
do $$
begin
 if not has_function_privilege('authenticated','public.edit_maintenance_task(jsonb,jsonb)','EXECUTE')
 or not has_function_privilege('authenticated','maintenance_private.record_care(uuid)','EXECUTE')
 then raise exception 'Family care APIs required';end if;
end;$$;
revoke update on public.maintenance_tasks from authenticated;
do $$
begin
 if has_any_column_privilege('authenticated','public.maintenance_tasks','UPDATE')
 then raise exception 'Unexpected direct task update privilege';end if;
end;$$;
commit;
