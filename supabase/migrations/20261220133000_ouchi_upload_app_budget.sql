-- No change to the disabled-by-default policy. Lock in budget, account,
-- attachment order, as for family transfers. Both reservations commit together.
begin;
create function public.reserve_maintenance_upload_capacity(target_user uuid,verified_session uuid,expected_epoch uuid,target_product uuid,attachment_id uuid,byte_count bigint,media_type text,measured_sha256 text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare item maintenance_private.product_attachments;
begin
 if current_setting('transaction_isolation') <> 'read committed' then
  raise exception 'Fresh attachment budget snapshot required';
 end if;
 perform maintenance_private.lock_attachment_app_budget();
 if public.reserve_maintenance_attachment(target_user,verified_session,expected_epoch,
    target_product,attachment_id,byte_count,media_type,measured_sha256) is distinct from attachment_id
 then raise exception 'Upload reservation unavailable'; end if;

 select * into item from maintenance_private.product_attachments a where a.id=attachment_id for update;
 if not found or item.removal_pending or not item.write_tracking or item.state not in ('reserved','stored')
 then raise exception 'Attachment unavailable'; end if;
 -- The path and byte count come from validated metadata, never a caller-supplied path.
 if maintenance_private.reserve_attachment_capacity(item.id,item.object_path,item.size_bytes,'upload')
     is distinct from item.id then raise exception 'Upload capacity unavailable'; end if;
 return item.id;
end;$$;
revoke all on function public.reserve_maintenance_upload_capacity(uuid,uuid,uuid,uuid,uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.reserve_maintenance_upload_capacity(uuid,uuid,uuid,uuid,uuid,bigint,text,text) to service_role;

-- Preserve the previous one-shot attempt and removal fences, including replay semantics.
create or replace function public.begin_maintenance_attachment_write(target_user uuid,verified_session uuid,expected_epoch uuid,target_attachment uuid,target_attempt uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare owner_uuid uuid; item maintenance_private.product_attachments; prior maintenance_private.attachment_write_attempts;
begin
 if current_setting('transaction_isolation') <> 'read committed' then
  raise exception 'Fresh attachment budget snapshot required';
 end if;
 perform maintenance_private.lock_attachment_app_budget();
 if target_user is null or expected_epoch is null or target_attachment is null or target_attempt is null then raise exception 'Invalid write attempt'; end if;
 select h.owner_id into owner_uuid from maintenance_private.product_attachments f join public.products p on p.id=f.product_id join public.homes h on h.id=p."homeId" where f.id=target_attachment and f.user_id=target_user and f.app_epoch_id=expected_epoch;
 if owner_uuid is null then raise exception 'Attachment unavailable'; end if;
 perform pg_advisory_xact_lock(hashtext(least(target_user::text,owner_uuid::text)));
 if owner_uuid<>target_user then perform pg_advisory_xact_lock(hashtext(greatest(target_user::text,owner_uuid::text))); end if;
 if exists(select 1 from maintenance_private.account_access where user_id=owner_uuid and not enabled)
 or exists(select 1 from maintenance_private.app_epochs where user_id=owner_uuid and not enabled) then raise exception 'Owner unavailable'; end if;
 if public.current_maintenance_purchase_account(target_user,verified_session) is distinct from expected_epoch then raise exception 'Inactive enrollment'; end if;
 select * into item from maintenance_private.product_attachments where id=target_attachment for update;
 if not found or item.removal_pending or item.user_id<>target_user or item.app_epoch_id<>expected_epoch or not item.write_tracking or item.state<>'reserved' then raise exception 'Attachment unavailable'; end if;
 if not exists(select 1 from public.products p join public.homes h on h.id=p."homeId" where p.id=item.product_id and h.owner_id=owner_uuid and (h.owner_id=target_user or exists(select 1 from public.home_members m where m."homeId"=h.id and m.user_id=target_user))) then raise exception 'Product unavailable'; end if;
 select * into prior from maintenance_private.attachment_write_attempts where attachment_id=target_attachment;
 if found then
  if prior.attempt_id<>target_attempt then raise exception 'Write attempt conflict'; end if;
  -- A repeated begin NEVER grants permission to send another remote write.
  return jsonb_build_object('attemptID',prior.attempt_id,'started',false,'settled',prior.state='settled');
 end if;
 -- Never admit a legacy metadata-only reservation or a paused writer.
 if item.captured_owner_id is distinct from owner_uuid or not exists(
  select 1 from maintenance_private.attachment_capacity_claims c
  join maintenance_private.attachment_app_budget_policy b on b.id=1
  where b.enabled and b.writer_coverage_verified and b.budget_bytes>0
   and c.claim_id=item.id and c.purpose='upload'
   and c.object_path=item.object_path and c.size_bytes=item.size_bytes
 ) then raise exception 'Upload capacity unavailable'; end if;
 insert into maintenance_private.attachment_write_attempts(attachment_id,attempt_id,uploader_id,owner_id,app_epoch_id) values(target_attachment,target_attempt,target_user,owner_uuid,expected_epoch);
 return jsonb_build_object('attemptID',target_attempt,'started',true,'settled',false);
end;$$;
commit;
