import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {home,owner,recipient,request,os,rs,oe,re} from './fixtures/home-handoff-identifiers.mjs';
import {prepareCareRetirement} from './fixtures/free-care-retirement.mjs';
import {PGlite} from '@electric-sql/pglite';

// Exercise the shipping serializers, including the one that remaps imported IDs.
function moduleURL(name, imports={}) {
  let code=ts.transpileModule(readFileSync('lib/'+name+'.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
  }).outputText;
  for(const [path,url] of Object.entries(imports))code=code.replace('"./'+path+'"',JSON.stringify(url));
  return 'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
}
const backup=moduleURL('backup');
const {encodeBackup,decodeBackup}=await import(backup);
const {prepareCloudBackup}=await import(moduleURL('cloud-backup',{backup,'cloud-import':moduleURL('cloud-import',{backup})}));

function household(db){
  const rows=async(sql,args=[])=> (await db.query(sql,args)).rows;
  async function act(user,session){
    await db.exec('reset role');
    await rows("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user,session_id:session})]);
    await db.exec('set role authenticated');
  }
  return {rows,act,
    reset:()=>db.exec("reset role;reset request.jwt.claims"),
    load:async()=> (await rows('select public.load_household() value'))[0].value,
    complete:()=>rows('select public.complete_maintenance($1)',[request]),
    undo:id=>rows('select public.undo_maintenance_completion($1)',[id]),
    restore:async p=>(await rows('select public.restore_maintenance_backup($1,$2) restored',[p.hash,JSON.stringify(p.payload)]))[0].restored,
  };
}

const restoreReview=readFileSync('tests/fixtures/deletion/care-restore-review.sql','utf8');
async function checkRestored(db,identity){
  await db.exec('begin read only; set local row_security = off');
  try{
    const result=await db.query(restoreReview,identity);
    assert.equal(result.rows.length,1);
    return result.rows[0];
  }finally{await db.exec('rollback')}
}

async function seed(){
  const db=await seedHomeHandoffFullSchemaFixture({completeCatalog:true});
  await db.exec('reset role');
  await db.exec(readFileSync('supabase/candidates/free-family-care.sql','utf8'));
  await db.exec(readFileSync('supabase/candidates/free-family-edit-cutover.sql','utf8'));
  await db.exec(`update public.maintenance_history set "completedAt"=current_date-5;
    update public.maintenance_tasks set "lastCompletedAt"=current_date-5,"nextDueAt"=current_date-1;`);
  return db;
}

test('retirement rehearsal rejects foreign clients and mixed fixture identities before any writes',async()=>{
  await assert.rejects(prepareCareRetirement({exec:()=>assert.fail()},owner,os,oe),/disposable care database/);
  const db=new PGlite();
  try{
    await assert.rejects(prepareCareRetirement(db,owner,rs,oe),/synthetic care identity/);
  }finally{await db.close()}
});

test('a family export restores only the schedule and plain history, even after the member leaves',async()=>{
  const db=await seed();
  try{
    const {act,load,complete,restore,undo,rows,reset}=household(db);
    await act(recipient,rs);
    await complete();
    await act(owner,os);
    const current=await load();
    assert.equal(current.history[0].activity.person,'Synthetic member');
    const raw=encodeBackup(current);
    assert.doesNotMatch(raw,/activity|Synthetic member|canUndo/);
    assert.ok(!raw.includes(recipient));
    const original=decodeBackup(raw);
    const copy=await prepareCloudBackup(original);
    assert.notEqual(copy.payload.homes[0].id,home);
    // A file saved before departure is independent of the live membership.
    await rows('delete from public.home_members where "homeId"=$1 and user_id=$2',[home,recipient]);
    assert.equal((await load()).history[0].activity,undefined);
    assert.equal(await restore(copy),true);
    assert.equal(await restore(await prepareCloudBackup(original)),false);
    const after=await load();
    assert.equal(after.history.length,4);
    assert.equal(after.tasks.length,2);
    assert.ok(after.history.every(h=>!('activity' in h)));
    assert.equal(after.tasks.find(t=>t.id===copy.payload.tasks[0].id).nextDueAt,original.tasks[0].nextDueAt);
    for(const h of copy.payload.history){
      assert.ok(after.history.some(v=>v.id===h.id&&v.taskId===h.taskId&&v.completedAt===h.completedAt));
      await assert.rejects(undo(h.id),/Undo unavailable/);
    }
    await reset();
    assert.deepEqual(await rows('select actor from maintenance_private.care_actions'),[]);
    assert.equal((await rows('select owner_id from public.maintenance_backup_restores')).length,1);
    await act(recipient,rs);
    assert.equal((await load()).history.length,0);
    await assert.rejects(undo(current.history[0].id),/Undo unavailable/);
  }finally{await db.close()}
});

for(const isOwner of [false,true]){
  test('reviewed '+(isOwner?'owner':'member')+' retirement detaches attribution and preserves the family schedule',async()=>{
    const db=await seed();
    try{
      const [leaving,session,epoch,staying,active]=isOwner?[owner,os,oe,recipient,rs]:[recipient,rs,re,owner,os];
      const {act,load,complete,reset,rows,undo}=household(db);
      await act(leaving,session);
      await complete();
      const before=await load();
      const entry=before.history[0];
      assert.equal(entry.activity.canUndo,true);
      const plan=await prepareCareRetirement(db,leaving,session,epoch);
      const result=await plan.execute();
      assert.equal(result.state,'retirement_queued');
      assert.equal(result.accountErasureConfirmed,false);
      assert.deepEqual(await plan.execute(),result);
      assert.equal(result.detachedHomeCount,isOwner?1:0);
      assert.deepEqual(await rows('select actor from maintenance_private.care_actions'),[]);
      assert.equal((await rows('select enabled from maintenance_private.account_access where user_id=$1',[leaving]))[0].enabled,false);
      assert.equal((await rows('select id from auth.users where id=$1',[leaving])).length,1);
      await act(leaving,session);
      await assert.rejects(complete,/Task unavailable|App account closed/);
      const oldTask=JSON.stringify(before.tasks[0]);
      await assert.rejects(rows('select public.edit_maintenance_task($1,$1)',[oldTask]),/Task unavailable|App account closed/);
      await assert.rejects(rows('select maintenance_private.edit_care_task($1,$1)',[oldTask]),/Task unavailable|App account closed/);
      await assert.rejects(undo(entry.id),/Undo unavailable|App account closed/);
      await act(staying,active);
      delete entry.activity;
      const check=async()=>{
        const current=await load();
        assert.deepEqual(current.tasks,before.tasks);
        assert.deepEqual(current.history,before.history);
        await assert.rejects(undo(entry.id),/Undo unavailable/);
      };
      await check();
      if(isOwner){
        await reset();
        await db.exec('update maintenance_private.ownerless_home_policy set enabled=true');
        const [{generation}]=await rows('select generation from maintenance_private.ownerless_home_generations where home_id=$1',[home]);
        await db.exec('set role service_role');
        const [{claim}]=await rows('select maintenance_private.claim_ownerless_home($1,$2,$3,$4,$5,$6) claim',[randomUUID(),home,generation,recipient,rs,re]);
        assert.equal(claim.state,'claimed');
        await act(staying,active);
        await check();
        assert.equal((await load()).homes.find(h=>h.id===home).role,'owner');
      }
    }finally{await db.close()}
  });
}

// A database snapshot and a user's JSON export have very different contents.
// Keep both instances in memory, never connect the restored copy to a client.
test('an isolated DB snapshot restores past access and must be reconciled against independent evidence',async()=>{
  const db=await seed();
  let snapshot,entry,expected,external;
  try{
    const {act,complete,load,reset}=household(db);
    await act(recipient,rs);
    await complete();
    await act(owner,os);
    expected=await load();
    entry=expected.history[0];
    assert.equal(entry.activity.person,'Synthetic member');
    await reset();
    snapshot=await db.dumpDataDir('none');
    const plan=await prepareCareRetirement(db,recipient,rs,re);
    const queued=await plan.execute();
    assert.equal(queued.state,'retirement_queued');
    external=[recipient,re,queued.deletionRequestID];
    const pending=await checkRestored(db,external);
    assert.equal(pending.finding,'pending_cleanup');
    assert.equal(pending.actor_link,false);
    assert.equal(pending.access_active,false);
    assert.equal(pending.family_link,false);
    await act(owner,os);
    delete entry.activity;
    assert.deepEqual(await load(),expected);
  }finally{await db.close()}

  const restored=new PGlite({loadDataDir:snapshot});
  try{
    const {act,rows,reset,load,undo}=household(restored);
    const findings=await checkRestored(restored,external);
    assert.equal(findings.finding,'missing_receipt');
    assert.ok(findings.actor_link&&findings.access_active&&findings.session_bound&&findings.family_link);
    assert.equal(findings.erasure_recorded,false);
    assert.equal((await checkRestored(restored,[recipient,randomUUID(),external[2]])).finding,'review_other_registration');
    // Restoring old pages also restores the former membership, access and
    // completion receipt. A gate based only on the restored state cannot know.
    assert.deepEqual(await rows('select history_id,actor from maintenance_private.care_actions'),
      [{history_id:entry.id,actor:recipient}]);
    assert.equal((await rows('select enabled from maintenance_private.account_access where user_id=$1',[recipient]))[0].enabled,true);
    await act(owner,os);
    await assert.rejects(rows('select * from maintenance_private.care_actions'),{code:'42501'});
    await assert.rejects(undo(entry.id),/Undo unavailable/);
    await reset();
    // A fresh review of this synthetic account, not automatic replay of a
    // previously signed decision. Old decisions must never authorize new data.
    const review=await prepareCareRetirement(restored,recipient,rs,re);
    const queued=await review.execute();
    assert.equal(queued.state,'retirement_queued');
    assert.equal(queued.accountErasureConfirmed,false);
    assert.deepEqual(await rows('select actor from maintenance_private.care_actions'),[]);
    // A fresh queue event cannot silently substitute for the missing original.
    assert.equal((await checkRestored(restored,external)).finding,'missing_receipt');
    assert.equal((await checkRestored(restored,[recipient,re,queued.deletionRequestID])).finding,'pending_cleanup');
    await act(owner,os);
    assert.deepEqual(await load(),expected);
    await act(recipient,rs);
    await assert.rejects(undo(entry.id),/Undo unavailable|App account closed/);
  }finally{await restored.close()}
});

test('private household deletion clears live and restored receipts without touching a second family',async()=>{
  const db=await seed();
  try{
    const {act,load,complete,restore,rows,reset}=household(db);
    await act(owner,os);
    await rows('delete from public.home_members where "homeId"=$1 and user_id=$2',[home,recipient]);
    await complete();
    const saved=decodeBackup(encodeBackup(await load()));
    assert.equal(await restore(await prepareCloudBackup(saved)),true);
    await act(recipient,rs);
    assert.equal(await restore(await prepareCloudBackup(saved)),true);
    const otherCopy=await load();
    const task=otherCopy.tasks[0];
    await rows('update public.maintenance_history set "completedAt"=current_date-2 where "taskId"=$1 and "completedAt"=$2',[task.id,task.lastCompletedAt]);
    await rows('select public.complete_maintenance($1)',[task.id]);
    const before=await load();
    assert.equal(before.history[0].activity.person,'自分');
    await reset();
    await db.exec('set role service_role');
    const [{id}]=await rows('select public.request_maintenance_account_deletion($1,$2,$3) id',[owner,os,oe]);
    const [{job}]=await rows('select public.claim_maintenance_account_deletion() job');
    assert.equal(job.requestID,id);
    const scope=[id,owner,oe,job.leaseToken];
    const capture='select public.capture_maintenance_deletion_objects($1,$2,$3,$4) ok';
    const erase='select public.erase_maintenance_deletion_records($1,$2,$3,$4) ok';
    assert.equal((await rows(capture,scope))[0].ok,true);
    assert.equal((await rows(erase,[id,owner,oe,randomUUID()]))[0].ok,false);
    await reset();
    const blocked=await checkRestored(db,[owner,oe,id]);
    assert.equal(blocked.finding,'links_remain');
    assert.ok(blocked.family_link&&blocked.actor_link&&blocked.backup_link);
    await db.exec('set role service_role');
    assert.equal((await rows(erase,scope))[0].ok,true);
    assert.equal((await rows(erase,scope))[0].ok,true);
    await reset();
    const after=await checkRestored(db,[owner,oe,id]);
    assert.equal(after.finding,'pending_cleanup');
    assert.equal(after.actor_link||after.family_link||after.backup_link,false);
    assert.deepEqual(await rows('select actor from maintenance_private.care_actions'),[{actor:recipient}]);
    assert.deepEqual(await rows('select owner_id from public.maintenance_backup_restores'),[{owner_id:recipient}]);
    await act(recipient,rs);
    assert.deepEqual(await load(),before);
  }finally{await db.close()}
});

test('a stray restored attribution prevents both erasure acknowledgement and final completion',async()=>{
  const db=await seed();
  try{
    const {act,complete,reset,rows}=household(db);
    await act(recipient,rs);
    await complete();
    await reset();
    const [{receipt}]=await rows('select to_jsonb(c) receipt from maintenance_private.care_actions c');
    const plan=await prepareCareRetirement(db,recipient,rs,re);
    const result=await plan.execute();
    const id=result.deletionRequestID;
    assert.deepEqual(await rows('select actor from maintenance_private.care_actions'),[]);
    // Simulate a stale private row copied back into this disposable DB after
    // the membership was detached. No trigger or policy is disabled.
    await rows('insert into maintenance_private.care_actions select * from jsonb_populate_record(null::maintenance_private.care_actions,$1)',[JSON.stringify(receipt)]);
    await db.exec('set role service_role');
    const [{job}]=await rows('select public.claim_maintenance_account_deletion() job');
    assert.equal(job.requestID,id);
    const erase=()=>rows('select public.erase_maintenance_deletion_records($1,$2,$3,$4) ok',[id,recipient,re,job.leaseToken]);
    await assert.rejects(erase,/Care attribution remains/);
    await reset();
    assert.equal((await rows('select records_erased from maintenance_private.account_deletion_requests where id=$1',[id]))[0].records_erased,false);
    await assert.rejects(rows("update maintenance_private.account_deletion_requests set state='complete' where id=$1",[id]),/Care attribution remains/);
    assert.deepEqual(await rows('select actor from maintenance_private.care_actions'),[{actor:recipient}]);
    assert.equal((await rows('select count(*)::int n from public.maintenance_history'))[0].n,2);
  }finally{await db.close()}
});

test('the care candidate has a private, inventoried receipt table and no public trigger entry point',async()=>{
  const db=await seed();
  try{
    const {rows}=household(db);
    const [inventory]=await rows(readFileSync('tests/fixtures/deletion/schema-inventory.sql','utf8'));
    const receipt=Object.values(inventory)[0].find(r=>r.relation==='maintenance_private.care_actions');
    assert.ok(receipt.rls);
    assert.deepEqual(receipt.columns.map(c=>c.name),
      ['history_id','task_id','home_id','actor','recorded_at','previous_last','previous_due','undoable']);
    assert.equal(receipt.foreign_keys.length,4);
    assert.ok(receipt.foreign_keys.every(f=>f.definition.includes('ON DELETE CASCADE')));
    const privileges=await rows(`select rolname from pg_roles where not rolsuper and (
      has_table_privilege(oid,'maintenance_private.care_actions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
      or has_any_column_privilege(oid,'maintenance_private.care_actions','SELECT,INSERT,UPDATE,REFERENCES')
      or has_function_privilege(oid,'maintenance_private.guard_care_erasure()','EXECUTE')
    )`);
    // PostgreSQL's two built-in all-data roles have cluster-wide ACL
    // privileges. No application role may acquire the same access.
    assert.deepEqual(privileges.map(p=>p.rolname).sort(),['pg_read_all_data','pg_write_all_data']);
    const guards=await rows(`select tgname from pg_trigger where not tgisinternal
      and tgname like 'care_%' and tgenabled in ('O','A') order by tgname`);
    assert.deepEqual(guards.map(g=>g.tgname),
      ['care_changed','care_departed','care_erasure_check','care_handed_off','care_history_changed','care_moved']);
  }finally{await db.close()}
});
