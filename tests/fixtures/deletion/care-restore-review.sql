-- Read-only rehearsal for an isolated, offline restore with the care candidate.
-- Bind a previously confirmed (user, app epoch, deletion request) tuple from
-- independent evidence. Never derive that list from the restored DB itself.
-- No user values are returned. Never interpret a result as release approval.
with expected as (
 select $1::uuid as actor, $2::uuid as epoch, $3::uuid as request
), findings as (
 select
   exists(select 1 from maintenance_private.account_deletion_requests r
          where r.id=e.request and r.user_id=e.actor and r.app_epoch_id=e.epoch) as receipt_present,
   exists(select 1 from maintenance_private.account_deletion_requests r
          where r.id=e.request and r.user_id=e.actor and r.app_epoch_id=e.epoch
            and r.state='complete' and r.records_erased and r.identity_erased) as erasure_recorded,
   exists(select 1 from maintenance_private.app_epochs a where a.user_id=e.actor
          and a.epoch_id<>e.epoch)
     or exists(select 1 from maintenance_private.app_session_epochs a
          where a.user_id=e.actor and a.epoch_id<>e.epoch) as different_epoch,
   exists(select 1 from maintenance_private.account_access a where a.user_id=e.actor)
     or exists(select 1 from maintenance_private.app_epochs a where a.user_id=e.actor) as registration_remains,
   exists(select 1 from maintenance_private.account_access a where a.user_id=e.actor and a.enabled)
     or exists(select 1 from maintenance_private.app_epochs a where a.user_id=e.actor and a.enabled) as access_active,
   exists(select 1 from maintenance_private.app_session_epochs a
          where a.user_id=e.actor and a.epoch_id=e.epoch) as session_bound,
   exists(select 1 from public.home_members m where m.user_id=e.actor)
     or exists(select 1 from public.homes h where h.owner_id=e.actor) as family_link,
   exists(select 1 from maintenance_private.care_actions c where c.actor=e.actor) as actor_link,
   exists(select 1 from public.maintenance_backup_restores b where b.owner_id=e.actor) as backup_link
 from expected e
)
select case
 when different_epoch then 'review_other_registration'
 when not receipt_present then 'missing_receipt'
 when access_active or family_link or actor_link or backup_link then 'links_remain'
 when not erasure_recorded or session_bound or registration_remains then 'pending_cleanup'
 else 'no_care_link_found'
end as finding, receipt_present, erasure_recorded, different_epoch, registration_remains, access_active, session_bound,
 family_link, actor_link, backup_link
from findings;
