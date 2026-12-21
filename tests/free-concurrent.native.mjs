import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {owner,recipient,os,rs,request} from './fixtures/home-handoff-identifiers.mjs';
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
 await db.exec(readFileSync('supabase/candidates/free-family-care.sql','utf8'));
 await db.exec('update public.maintenance_history set "completedAt"=current_date-5');
 await login(a,owner,os);await login(b,recipient,rs);
 const read=async c=>(await c.query('select public.load_household() as d')).rows[0].d;
 const finish=c=>c.query('select public.complete_maintenance($1)',[request]);
 const undo=(c,id)=>c.query('select public.undo_maintenance_completion($1)',[id]);
 const before=await read(a);
 await a.exec('begin');await finish(a);
 const competing=finish(b);
 await waitForLock(b);
 await a.exec('commit');await competing;
 const current=await read(a);
 assert.equal(current.history.length,2);assert.equal(current.history[0].activity.canUndo,true);
 assert.equal((await read(b)).history[0].activity.canUndo,false);
 console.log('PASS simultaneous family completion is serialized and attributed once');
 const id=current.history[0].id;
 await b.exec('begin');
 await b.query('update public.maintenance_tasks set name=$1 where id=$2',['Family edit',request]);
 const losing=assert.rejects(undo(a,id),/Undo unavailable/);
 await waitForLock(a);
 await b.exec('commit');await losing;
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
}finally{await Promise.all([a.end(),b.end(),db.end()])}
