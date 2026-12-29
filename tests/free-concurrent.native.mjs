import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {prepareCareRetirement} from './fixtures/free-care-retirement.mjs';
import {owner,recipient,os,rs,re,request} from './fixtures/home-handoff-identifiers.mjs';
const host=process.env.FREE_TEST_SOCKET;
assert.match(host,/^\/private\/tmp\/free-care-[A-Za-z0-9_-]+$/);
async function connection(){
 const db=new pg.Client({host,port:5432,user:'ouchi_fixture',database:'postgres',ssl:false,statement_timeout:12000});
 await db.connect();db.exec=sql=>db.query(sql);return db;
}
const db=await connection(), a=await connection(), b=await connection();
async function waitForLock(client){
 for(let n=0;n<100;n++){
  const result=await db.query('select cardinality(pg_blocking_pids($1)) as n',[client.processID]);
  if(result.rows[0].n>0)return;
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 assert.fail("expected concurrent operation to wait on a row lock");
}
async function login(client,sub,session_id) {
 await client.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub,session_id})]);
 await client.exec("set role authenticated");
}
try {
 await seedHomeHandoffFullSchemaFixture({completeCatalog:true,databaseFactory:async()=>db});
 await db.exec('reset role');
 // Snapshot the functions from this disposable database, not from a stale migration.
 const original=async()=> (await db.query(
  "select pg_get_functiondef('public.load_household()'::regprocedure) as read, pg_get_functiondef('public.complete_maintenance(uuid)'::regprocedure) as finish"
 )).rows[0];
 const previous=await original();
 await db.exec(readFileSync('supabase/candidates/free-family-care.sql','utf8'));
 await db.exec(readFileSync('supabase/candidates/free-family-edit-cutover.sql','utf8'));
 await db.exec('update public.maintenance_history set "completedAt"=current_date-5');
 await login(a,owner,os);await login(b,recipient,rs);
 const read=async c=>(await c.query('select public.load_household() as d')).rows[0].d;
 const edit=(c,original,proposed)=>c.query('select public.edit_maintenance_task($1,$2) id',
   [JSON.stringify(original),JSON.stringify(proposed)]);
 const finish=c=>c.query('select public.complete_maintenance($1)',[request]);
 const undo=(c,id)=>c.query('select public.undo_maintenance_completion($1)',[id]);
 if(process.argv[2]==='retirement'){
  const remaining=a, leaving=b, late=await connection(), staleEditor=await connection();
  try{
   await login(late,recipient,rs);await login(staleEditor,recipient,rs);
   await finish(leaving);
   const previousFamily=await read(remaining);
   const liveEntry=previousFamily.history[0];
   assert.equal(liveEntry.activity.person,'Synthetic member');
   let pending;
   const retirement=await prepareCareRetirement(db,recipient,rs,re,{beforeRetirementCommit:async()=>{
    // Attach handlers immediately. Both statements must be behind the
    // operator's actual transaction rather than an artificial sleep.
    const task=previousFamily.tasks[0];
    pending=Promise.allSettled([undo(leaving,liveEntry.id),finish(late),edit(staleEditor,task,{...task,name:'Late edit'})]);
    await Promise.all([waitForLock(leaving),waitForLock(late),waitForLock(staleEditor)]);
   }});
   const result=await retirement.execute();
   assert.equal(result.state,'retirement_queued');
   assert.equal(result.accountErasureConfirmed,false);
   const outcomes=await pending;
   assert.equal(outcomes.length,3);
   for(const outcome of outcomes){
    assert.equal(outcome.status,'rejected');
    assert.match(outcome.reason.message,/Undo unavailable|Task unavailable|App account closed/);
   }
   assert.deepEqual((await db.query('select actor from maintenance_private.care_actions')).rows,[]);
   delete liveEntry.activity;
   assert.deepEqual(await read(remaining),previousFamily);
   console.log('PASS reviewed retirement fences waiting edit, completion and undo, removes only attribution, retains schedule');
  }finally{await Promise.all([late.end(),staleEditor.end()])}
 }else{
 const before=await read(a);
 await a.exec('begin');await finish(a);
 await assert.rejects(b.query('update public.maintenance_tasks set "nextDueAt"=$1 where id=$2',
   [before.tasks[0].nextDueAt,request]),{code:'42501'});
 const competing=finish(b);
 await waitForLock(b);
 await a.exec('commit');await competing;
 const current=await read(a);
 assert.equal(current.history.length,2);assert.equal(current.history[0].activity.canUndo,true);
 assert.equal((await read(b)).history[0].activity.canUndo,false);
 console.log('PASS simultaneous family completion is serialized and attributed once');
 const id=current.history[0].id;
 await b.exec('begin');
 const baseline=current.tasks[0];
 const savedEdit=await edit(b,baseline,{...baseline,name:'Family edit'});
 assert.equal(savedEdit.rows[0].id,request);
 const editor=await connection();
 try{
  await login(editor,owner,os);
  const stale=assert.rejects(edit(editor,baseline,{...baseline,nextDueAt:'2031-01-02'}),/Task changed/);
  await waitForLock(editor);
  const losing=assert.rejects(undo(a,id),/Undo unavailable/);
  await waitForLock(a);
 await b.exec('commit');await Promise.all([losing,stale]);
 }finally{await editor.end()}
 assert.equal((await read(a)).tasks[0].nextDueAt,baseline.nextDueAt);
 console.log('PASS direct legacy edit denied and competing conditional edit sees committed changes');
 assert.equal((await read(a)).history.length,2);
 assert.equal((await read(a)).tasks[0].name,'Family edit');
 console.log('PASS concurrent edit prevents a waiting undo, preserving both edit and history');
 await db.exec('update public.maintenance_history set "completedAt"=current_date-1 where "completedAt">=current_date');
 await finish(a);
 const next=(await read(a)).history[0].id;
 const retry=await connection();
 try {
  await login(retry,owner,os);
  const outcomes=await Promise.allSettled([undo(a,next),undo(retry,next)]);
  assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
  assert.match(outcomes.find(x=>x.status==='rejected').reason.message,/Undo unavailable/);
  assert.equal((await read(a)).history.length,2);
  assert.equal((await read(a)).tasks[0].nextDueAt,current.tasks[0].nextDueAt);
  console.log('PASS concurrent retries reverse exactly one receipt');
 }finally{await retry.end()}
 assert.equal(before.history.length,1);

 // Roll the public API back with a live receipt. Keep the protective triggers,
 // policies and private records, and close both the wrapper and helper paths.
 await finish(b);
 const live=await read(b);
 const entry=live.history[0].id;
 assert.equal(live.history[0].activity.canUndo,true);
 const receipts=()=>db.query('select * from maintenance_private.care_actions order by history_id').then(r=>r.rows);
 const saved=await receipts();
 assert.ok(saved.some(x=>x.history_id===entry));
 await db.exec('begin');
 await db.exec(previous.read);
 // Original invoker completion requires UPDATE. Test the exact ACL
 // restoration only inside the isolated legacy rollback exercise.
 await db.exec('grant update on public.maintenance_tasks to authenticated');
 await db.exec(previous.finish);
 await db.exec('revoke execute on function public.edit_maintenance_task(jsonb,jsonb), maintenance_private.edit_care_task(jsonb,jsonb) from authenticated');
 await db.exec('revoke execute on function public.undo_maintenance_completion(uuid), maintenance_private.record_care(uuid), maintenance_private.reverse_care(uuid) from authenticated');
 await db.exec('commit');
 assert.deepEqual(await original(),previous);
 const older=await read(b);
 assert.deepEqual(older.tasks,live.tasks);
 const stripped=live.history.map(h=>{const copy={...h};delete copy.activity;return copy});
 assert.deepEqual(older.history,stripped);
 await assert.rejects(edit(b,live.tasks[0],live.tasks[0]),{code:'42501'});
 await assert.rejects(undo(b,entry),{code:'42501'});
 await assert.rejects(b.query('select maintenance_private.reverse_care($1)',[entry]),{code:'42501'});
 await assert.rejects(b.query('select maintenance_private.record_care($1)',[request]),{code:'42501'});
 assert.equal((await a.query('delete from public.maintenance_history where id=$1',[entry])).rowCount,0);
 await finish(a); // old client retries the same completion
 assert.deepEqual(await receipts(),saved);
 assert.deepEqual((await read(b)).tasks,older.tasks);
 assert.deepEqual((await read(b)).history,older.history);
 console.log('PASS legacy API rollback retains history, task state, receipts and direct-write protection');
 }
}finally{await Promise.all([a.end(),b.end(),db.end()])}
