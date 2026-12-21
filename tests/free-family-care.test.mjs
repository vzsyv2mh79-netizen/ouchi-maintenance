import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {owner,recipient,other,os,rs,home,request} from './fixtures/home-handoff-identifiers.mjs';

test('completion receipts, consent boundaries and undo on the full disposable schema',async()=>{
 const db=await seedHomeHandoffFullSchemaFixture({completeCatalog:true});
 const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
 const act=async(id,session=id===owner?os:rs)=>{
  await db.exec('reset role');
  await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,session_id:session})]);
  await db.exec('set role authenticated');
 };
 const read=async()=> (await q('select public.load_household() as d'))[0].d;
 const finish=()=>q('select public.complete_maintenance($1)',[request]);
 const undo=id=>q('select public.undo_maintenance_completion($1)',[id]);
 try {
  await db.exec('reset role');
  await db.exec(readFileSync('supabase/candidates/free-family-care.sql','utf8'));
  await db.exec('update public.maintenance_history set "completedAt"=current_date-5');
  await db.exec("update public.maintenance_tasks set \"lastCompletedAt\"=current_date-5,\"nextDueAt\"=current_date-1");
  await db.exec('set role anon');
  await assert.rejects(finish);await assert.rejects(()=>undo(request));
  await act(other);await assert.rejects(finish);
  await act(recipient);
  await assert.rejects(()=>q('select * from maintenance_private.care_actions'));
  const before=await read();assert.equal(before.history[0].activity,undefined);
  await finish();await finish();
  const self=await read();assert.equal(self.history.length,2);
  const entry=self.history[0];assert.equal(entry.activity.person,'自分');assert.equal(entry.activity.canUndo,true);
  assert.match(entry.activity.minute,/^\d\d:\d\d$/);
  await act(owner);await finish();const family=await read();
  assert.equal(family.history[0].activity.person,'Synthetic member');assert.equal(family.history[0].activity.canUndo,false);
  assert.ok(!JSON.stringify(family.history).includes(recipient));
  assert.deepEqual(await q('delete from public.maintenance_history where id=$1 returning id',[entry.id]),[]);
  assert.deepEqual(await q('update public.maintenance_history set note=$1 where id=$2 returning id',['changed',entry.id]),[]);
  assert.deepEqual(await q('update public.maintenance_tasks set "nextDueAt"=$1 where id=$2 and "lastCompletedAt"=$3 and "nextDueAt"=$4 returning id',
   ['2030-01-01',request,before.tasks[0].lastCompletedAt,before.tasks[0].nextDueAt]),[]);
  assert.deepEqual((await read()).tasks,self.tasks);
  await assert.rejects(()=>undo(entry.id));await act(other);assert.deepEqual(await q('select * from maintenance_private.care_activity()'),[]);
  await act(recipient);await undo(entry.id);await assert.rejects(()=>undo(entry.id));
  const restored=await read();assert.deepEqual(restored.history,before.history);assert.deepEqual(restored.tasks,before.tasks);
  await finish();const changed=(await read()).history[0].id;
  await act(owner);await q('update public.maintenance_tasks set name=$1 where id=$2',['New',request]);
  await act(recipient);await assert.rejects(()=>undo(changed));assert.equal((await read()).history[0].activity.canUndo,false);
  await act(owner);await q('delete from public.home_members where "homeId"=$1 and user_id=$2',[home,recipient]);
  assert.equal((await read()).history[0].activity,undefined);
  await act(recipient);assert.equal((await read()).history.length,0);
  await act(owner);await q('delete from public.maintenance_history where id=$1',[changed]);await finish();
  const expired=(await read()).history[0].id;await db.exec("reset role;update maintenance_private.care_actions set recorded_at=now()-interval '11 minutes'");
  await act(owner);await assert.rejects(()=>undo(expired));assert.equal((await read()).history[0].activity.canUndo,false);
  await act(owner,rs);await assert.rejects(finish);assert.deepEqual(await q('select * from maintenance_private.care_activity()'),[]);
  await act(owner);await q('delete from public.maintenance_tasks where id=$1',[request]);
  assert.deepEqual((await read()).history,[]);
  await db.exec('reset role');
  assert.deepEqual(await q('select history_id from maintenance_private.care_actions'),[]);
 }finally{await db.close();}
});
