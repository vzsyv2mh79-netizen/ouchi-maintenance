import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {owner,os,recipient,rs,request} from './fixtures/home-handoff-identifiers.mjs';

const js=ts.transpileModule(readFileSync('lib/cloud-repository.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function repository(rpc){
  const exported={};
  const inject=name=>{
    if(name==='./supabase')return {getSupabase:()=>({rpc,from:()=>assert.fail('No direct update fallback')})};
    if(['./cloud-backup','./cloud-import'].includes(name))return {};
    assert.fail('Unexpected import');
  };
  new Function('require','exports',js)(inject,exported);
  return exported;
}

test('a rejected household cannot be presented as a temporary network failure',()=>{
  const {householdAccessDenied}=repository(()=>assert.fail());
  for(const error of [{code:'42501'},{code:'P0001',message:'App account closed'},{code:'PGRST301'},{code:'PGRST303'}])
    assert.equal(householdAccessDenied(error),true);
  for(const error of [undefined,new TypeError('Offline'),{code:'P0001',message:'Task changed'},{code:'503'}])
    assert.equal(householdAccessDenied(error),false);
});

test('web edit requires the exact task receipt, with no unsafe fallback on an old or unreachable server',async()=>{
  const original={id:request,productId:owner,name:'Original'};
  const proposed={...original,name:'New'};
  let calls=0;
  const replies=[{data:owner},{error:{code:'PGRST202'}},{data:null},{data:request}];
  const {updateTask}=repository(async(name,args)=>{
    assert.equal(name,'edit_maintenance_task');
    assert.deepEqual(args,{original,proposed});
    return replies[calls++];
  });
  await assert.rejects(updateTask({...proposed,lastCompletedAt:'2026-10-09'},original));
  assert.equal(calls,0);
  for(let i=0;i<3;i++)await assert.rejects(updateTask(proposed,original));
  await updateTask(proposed,original);
  assert.equal(calls,4);
});

test('web edit and family completion use the same guarded task across the two-stage cutover',async()=>{
  const db=await seedHomeHandoffFullSchemaFixture({completeCatalog:true});
  try{
    const act=async(sub,session_id)=>{
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub,session_id})]);
      await db.exec('set role authenticated');
    };
    const current=async()=>(await db.query('select public.load_household() as data')).rows[0].data.tasks[0];
    const {updateTask,TaskChangedError}=repository(async(name,{original,proposed})=>{
      assert.equal(name,'edit_maintenance_task');
      try{
        const response=await db.query('select public.edit_maintenance_task(original => $1,proposed => $2) as id',
          [JSON.stringify(original),JSON.stringify(proposed)]);
        return {data:response.rows[0].id};
      }catch({code,message}){return {error:{code,message}}}
    });
    await db.exec('reset role');
    await db.exec(readFileSync('supabase/candidates/free-family-care.sql','utf8'));
    await db.exec('update public.maintenance_history set "completedAt"=current_date-7');
    await act(owner,os);
    const first=await current();
    assert.equal(first.lastCompletedAt,null);
    await updateTask({...first,sourceNote:'家族のメモ'},first);
    const baseline=await current();
    assert.equal(baseline.sourceNote,'家族のメモ');
    await db.exec('reset role');
    await db.exec(readFileSync('supabase/candidates/free-family-edit-cutover.sql','utf8'));
    await act(recipient,rs);
    await db.query('select public.complete_maintenance($1)',[request]);
    const completed=await current();
    assert.ok(completed.lastCompletedAt);
    await act(owner,os);
    await assert.rejects(updateTask({...baseline,name:'古い入力'},baseline),TaskChangedError);
    assert.deepEqual(await current(),completed);
    const revised={...completed,intervalDays:12,sourceNote:undefined};
    await updateTask(revised,completed);
    assert.deepEqual(await current(),{...revised,sourceNote:null});
    await assert.rejects(updateTask({...completed,intervalDays:5},completed),TaskChangedError);
    const created=await db.query(`insert into public.maintenance_tasks
      (id,"productId",name,kind,"intervalDays","nextDueAt","sourceKind")
      values(gen_random_uuid(),$1,'New','掃除',10,current_date,'ユーザー設定') returning id`,[completed.productId]);
    assert.equal(created.rows.length,1);
    const removed=await db.query('delete from public.maintenance_tasks where id=$1 returning id',[created.rows[0].id]);
    assert.deepEqual(removed.rows,created.rows);
    await db.exec('reset role;set role anon');
    await assert.rejects(db.query('select public.edit_maintenance_task($1,$2)',['{}','{}']),{code:'42501'});
  }finally{await db.close()}
});
