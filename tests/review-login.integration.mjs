// Offline App Review rehearsal. The CLI runs in this process with a synthetic
// Auth transport and the real migration catalog. No network or customer account.
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {other} from './fixtures/home-handoff-identifiers.mjs';
import {runReviewLogin} from '../scripts/review-login.mjs';

const input={expectedUserID:other,email:'ouchi-review-0123456789abcdef@example.com',password:'synthetic-only-do-not-use',publishableKey:'sb_publishable_test'};
const user={id:other,email:input.email,role:'authenticated',email_confirmed_at:'2026-01-01T00:00:00Z'};
const answer=data=>new Response(data===undefined?null:JSON.stringify(data));
const counts={homes:1,products:1,maintenance_tasks:2,maintenance_history:1};

test('prepare, sign out, independently verify and exercise native review steps with ordinary RLS',async t=>{
 const db=await seedHomeHandoffFullSchemaFixture({completeCatalog:true,explicitEnrollment:false});
 t.after(()=>db.close());
 const sessions=new Set();
 let logins=0,mutations=0,deny=false;
 const rpc=async(sql,params=[])=>{const result=await db.query('select public.'+sql+' as body',params);return result.rows[0].body;};
 const transport=async (url,options)=>{
  const u=new URL(url);
  assert.equal(u.origin,'https://hphifiqyypwyxkzfanod.supabase.co');
  assert.equal(options.redirect,'error');
  assert.equal(options.headers.apikey,input.publishableKey);
  const token=options.headers.Authorization?.slice(7);
  const body=options.body?JSON.parse(options.body):null;
  if(u.pathname==='/auth/v1/token'){
   assert.equal(u.search,'?grant_type=password');
   assert.equal(token,undefined);
   assert.deepEqual(body,{email:input.email,password:input.password});
   assert.equal(sessions.size,0);
   const id=randomUUID();
   await db.exec('reset role');
   await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[id,other]);
   await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:other,session_id:id,role:'authenticated'})]);
   await db.exec('set role authenticated');
   logins++;
   sessions.add(id);
   return answer({access_token:id,user});
  }
  assert.ok(sessions.has(token));
  if(u.pathname==='/auth/v1/user')return answer(deny?{...user,factors:[{}]}:user);
  if(u.pathname==='/auth/v1/logout'){
   assert.equal(u.search,'?scope=local');
   sessions.delete(token);
   return answer();
  }
  if(u.pathname.startsWith('/rest/v1/rpc/')){
   assert.equal(options.method,'POST');
   mutations++;
   switch(u.pathname.split('/').pop()){
    case 'load_household': return answer(await rpc('load_household()'));
    case 'add_product_with_tasks':
     await rpc('add_product_with_tasks($1::jsonb,$2::jsonb)',[JSON.stringify(body.product_data),JSON.stringify(body.task_data)]);
     return answer();
    case 'complete_maintenance': await rpc('complete_maintenance($1)',[body.task_id]); return answer();
    default: assert.fail('unexpected review RPC');
   }
  }
  assert.equal(options.method,'GET');
  const table=u.pathname.split('/').pop();
  if(['home_members','home_invites'].includes(table)){
   const filter=u.searchParams.get('homeId');
   assert.match(filter,/^eq\.[0-9a-f-]{36}$/);
   return answer((await db.query(`select "homeId" from public.${table} where "homeId"=$1 limit 1`,[filter.slice(3)])).rows);
  }
  assert.ok(Object.hasOwn(counts,table));
  assert.equal(u.searchParams.get('limit'),String(counts[table]+1));
  const columns=table==='homes'?'id,owner_id,name,kind':'*';
  assert.equal(u.searchParams.get('select'),columns);
  return answer((await db.query(`select ${columns} from public.${table} limit ${counts[table]+1}`)).rows);
 };
 await runReviewLogin('--prepare',input,transport);
 assert.equal(logins,2);
 assert.equal(sessions.size,0);
 assert.equal(mutations,5);
 await runReviewLogin('--check',input,transport);
 assert.equal(logins,3);
 assert.equal(mutations,5);
 assert.equal(sessions.size,0);
 const before=await rpc('load_household()');
 const task=before.tasks.find(t=>t.name==='フィルターの確認');
 assert.ok(task && !task.lastCompletedAt);
 for(let tap=0;tap<2;tap++)await rpc('complete_maintenance($1)',[task.id]);
 const after=await rpc('load_household()');
 assert.equal(after.history.length,2);
 await assert.rejects(runReviewLogin('--prepare',input,transport),/Unexpected review state/);
 assert.deepEqual(await rpc('load_household()'),after);
 assert.equal(sessions.size,0);
 deny=true;
 await assert.rejects(runReviewLogin('--check',input,transport));
 assert.equal(sessions.size,0);
 assert.equal(mutations,6);
 if(process.platform==='darwin'){
  const folder=mkdtempSync(join(tmpdir(),'ouchi-review-swift-'));
  try{
   const executable=join(folder,'check');
   execFileSync('xcrun',['swiftc','-module-cache-path',join(folder,'modules'),'ios/OuchiCore/Household.swift','tests/ReviewSampleCheck.swift','-o',executable],{timeout:90000});
   execFileSync(executable,[],{input:JSON.stringify([before,after]),timeout:10000});
  }finally{rmSync(folder,{recursive:true,force:true});}
 }else t.diagnostic('Swift decode/export requires macOS. Only the database flow was exercised.');
});

test('unexpected identities, modes and keys stop before transport',async()=>{
 let sent=0;
 for(const [mode,values] of [['--check',{email:'ordinary@example.com'}],['--other',{}],['--prepare',{publishableKey:'private'}],['--check',{password:'short'}],
  ['--prepare',{expectedUserID:undefined}],['--check',{expectedUserID:'not-a-uuid'}],
  ['--prepare',{email:[input.email]}],['--check',{serviceKey:'unexpected'}]]){
  await assert.rejects(runReviewLogin(mode,{...input,...values},async()=>{sent++;}));
 }
 assert.equal(sent,0);
});

test('a replacement user or pending email change never reaches household APIs, and the local session is ended',async()=>{
 const replacement={...user,id:randomUUID()};
 for(const [sessionUser,currentUser] of [[replacement,replacement],[replacement,user],[user,replacement],
    [user,{...user,new_email:'waiting@example.com'}],[user,{...user,is_anonymous:true}],[user,{...user,factors:{}}]]){
  const paths=[];
  await assert.rejects(runReviewLogin('--prepare',input,async(url,options)=>{
   const path=new URL(url).pathname+new URL(url).search;
   paths.push(path);
   if(path==='/auth/v1/token?grant_type=password')return answer({access_token:'local-test',user:sessionUser});
   assert.equal(options.headers.Authorization,'Bearer local-test');
   if(path==='/auth/v1/user')return answer(currentUser);
   if(path==='/auth/v1/logout?scope=local')return answer();
   assert.fail('Unexpected API');
  }));
  assert.deepEqual(paths,['/auth/v1/token?grant_type=password','/auth/v1/user','/auth/v1/logout?scope=local']);
 }
});
