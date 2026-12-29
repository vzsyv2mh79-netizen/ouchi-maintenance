import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {owner,recipient,os,rs,home,request,oe,re} from './fixtures/home-handoff-identifiers.mjs';
for(const actor of [owner,recipient]){
 test('preserve shared schedule and clear attribution on management transfer ('+(actor===owner?'owner':'member')+')',async()=>{
 const db=await seedHomeHandoffFullSchemaFixture({completeCatalog:true});
 try {
  const run=async(sql,args=[]) => (await db.query(sql,args)).rows;
  await db.exec('reset role');
  await db.exec(readFileSync('supabase/candidates/free-family-care.sql','utf8'));
  await db.exec(readFileSync('supabase/candidates/free-family-edit-cutover.sql','utf8'));
  await db.exec('update public.maintenance_history set "completedAt"=current_date-5');
  await run("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor,session_id:actor===owner?os:rs})]);
  await db.exec('set role authenticated');
  await run('select public.complete_maintenance($1)',[request]);
  const before=(await run('select public.load_household() as d'))[0].d;
  assert.equal(before.history[0].activity.person,'自分');
  await db.exec('reset role;set role service_role');
  await run('select public.request_maintenance_home_handoff($1,$2,$3,$4,$5,$6)',[request,home,owner,os,oe,recipient]);
  const accept=await run('select public.decide_maintenance_home_handoff($1,$2,$3,$4,true) as value',[request,recipient,rs,re]);
  assert.equal(accept[0].value.state,'completed');
  await db.exec('reset role');
  assert.deepEqual(await run('select actor from maintenance_private.care_actions'),[]);
  await run("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:recipient,session_id:rs})]);
  await db.exec('set role authenticated');
  const after=(await run('select public.load_household() as d'))[0].d;
  assert.deepEqual(after.tasks,before.tasks);
  assert.equal(after.history[0].activity,undefined);
  delete before.history[0].activity;
  assert.deepEqual(after.history,before.history);
 }finally{await db.close()}
 });
}
