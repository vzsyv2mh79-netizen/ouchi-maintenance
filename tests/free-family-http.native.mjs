// Disposable GoTrue, Supabase JS, Swift HouseholdAPI, PostgREST and PostgreSQL.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {createHmac,randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {createClient} from '@supabase/supabase-js';
import pg from 'pg';
import ts from 'typescript';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {startEnrollmentUIGateway} from './fixtures/enrollment-ui-gateway.mjs';
import {startFixtureGoTrue} from './fixtures/scoped-native-gotrue.mjs';
import {owner,recipient,rs,re,request,bindRealAuthSessions} from './fixtures/home-handoff-identifiers.mjs';
import {prepareCareRetirement} from './fixtures/free-care-retirement.mjs';

const host=process.env.FREE_TEST_SOCKET;
assert.match(host,/^\/private\/tmp\/ouchi-scoped-pg-[A-Za-z0-9_-]+\/s$/);
function swift(port,credential,scenario,email=''){
  const child=spawnSync(process.env.FREE_SWIFT_CLIENT,[],{
    input:[port,credential,scenario,email,''].join('\n'),timeout:15000,encoding:'utf8',env:{PATH:'/usr/bin:/bin'}
  });
  assert.equal(child.status,0,'Swift scenario '+scenario+' failed');
  if(scenario==='login')return child.stdout.trim();
  assert.equal(child.stdout.trim(),'PASS native '+scenario);
}

async function login(auth,user){
  const password=randomBytes(32).toString('base64url'),email=user+'@fixture.invalid';
  await auth.createFixtureUser(user,email,password);
  const token=user===recipient
    ?swift(new URL(auth.origin).port,password,'login',email)
    :(await auth.request('/token?grant_type=password',{email,password})).access_token;
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  assert.equal(claims.sub,user);
  assert.equal(claims.role,'authenticated');
  return {token,session:claims.session_id,password,email};
}
const repoSource=ts.transpileModule(readFileSync('lib/cloud-repository.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function localDatabase(base,access,onResponse=response=>response){
  return createClient(base,'sb_publishable_synthetic_only',{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    accessToken:async()=>access,
    global:{fetch:(address,init)=>{
      const url=new URL(address);
      assert.equal(url.origin,base);
      assert.ok(url.pathname.startsWith('/rest/v1/'));
      url.pathname=url.pathname.slice('/rest/v1'.length);
      return fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(5000)})
        .then(response=>onResponse(response,url.pathname));
    }}
  });
}
function web(base,access,onResponse){
  const client=localDatabase(base,access,onResponse);
  const api={};
  new Function('require','exports',repoSource)(name=>{
    if(name==='./supabase')return {getSupabase:()=>client};
    assert.ok(['./cloud-backup','./cloud-import'].includes(name));return {};
  },api);
  return {api,client};
}
// Exercise a second login on an existing family account. It must not inherit
// access from the seeded device or create a second enrollment epoch.
function moduleURL(name){
  const code=ts.transpileModule(readFileSync('lib/'+name+'.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
  }).outputText.replace(/from ['"]\.\/([^'"]+)['"]/g,(_,n)=>'from '+JSON.stringify(moduleURL(n)));
  return 'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
}
async function enroll(base,db,auth,device,{retired=false}={}){
  const {accountEnrollmentResponse}=await import(moduleURL('account-enrollment-service'));
  // This role exists only in the ephemeral DB. Never pass it to either client.
  const part=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const now=Math.floor(Date.now()/1000);
  const payload=part({alg:'HS256',typ:'JWT'})+'.'+part({role:'service_role',iat:now,exp:now+90});
  const service=payload+'.'+createHmac('sha256',auth.fixtureJWTSecret).update(payload).digest('base64url');
  const database=localDatabase(base,service);
  const api=web(base,device.token).api;
  await assert.rejects(api.loadCloud(),{code:'42501',message:'App account closed'});
  await assert.rejects(api.finishTask(request),{code:'42501',message:'App account closed'});
  const factories={
    database:()=>({
      auth:{getUser:async bearer=>({data:{user:await auth.request('/user',undefined,bearer)},error:null})},
      rpc:(...args)=>database.rpc(...args)
    }),
    temporaryAuth:()=>createClient(auth.origin,'synthetic-publishable',{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
      global:{fetch:(address,init)=>{
        const url=new URL(address instanceof Request?address.url:address);
        assert.equal(url.origin,auth.origin);
        assert.ok(url.pathname.startsWith('/auth/v1/'));
        url.pathname=url.pathname.slice('/auth/v1'.length);
        return fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(5000)});
      }}
    })
  };
  const gateway=await startEnrollmentUIGateway({authOrigin:auth.origin,authPort:0,enrollmentPort:0,
    handleEnrollment:req=>accountEnrollmentResponse(req,{url:'https://fixture.supabase.co',key:'fixture',publishableKey:'fixture'},factories)});
  try{
    if(retired){
      const req=(method)=>fetch(gateway.enrollmentURL,{
        method,headers:{authorization:'Bearer '+device.token,'content-type':'application/json'},
        body:method==='POST'?JSON.stringify({password:device.password,confirmation:'ENROLL_OUCHI_MAINTENANCE',
          requestID:crypto.randomUUID()}):undefined,redirect:'error',signal:AbortSignal.timeout(10000)
      });
      assert.equal((await req('POST')).status,503);
      assert.equal(gateway.evidence.lostAcknowledgements,0);
      const result=await req('GET');
      assert.equal(result.status,200);
      assert.equal((await result.json()).enrolled,false);
      await assert.rejects(api.loadCloud(),{code:'42501',message:'App account closed'});
      const consent=await db.query('select count(*)::int n from maintenance_private.app_session_epochs where session_id=$1',[device.session]);
      assert.equal(consent.rows[0].n,0);
      console.log('PASS fresh GoTrue login after retirement cannot reopen an account pending erasure');
      return;
    }
    // The Node process serves the actual enrollment handler, so run Swift asynchronously.
    const child=spawn(process.env.FREE_SWIFT_CLIENT,[],{env:{PATH:'/usr/bin:/bin'},timeout:18000,stdio:['pipe','pipe','ignore']});
    const exited=once(child,'close');
    let result='';
    child.stdout.on('data',data=>{result+=data.toString()});
    child.stdin.on('error',()=>{});
    child.stdin.end([new URL(gateway.enrollmentURL).port,device.token,'enroll',recipient,device.password,re,''].join('\n'));
    assert.equal((await exited)[0],0,'Native consent and lost acknowledgement recovery failed');
    assert.equal(result.trim(),'PASS native enroll');
    assert.equal(gateway.evidence.enrollmentPosts,1);
    assert.equal(gateway.evidence.enrollmentReads,2);
    assert.equal(gateway.evidence.lostAcknowledgements,1);
    const sessions=await db.query('select id from auth.sessions where user_id=$1',[recipient]);
    assert.deepEqual(sessions.rows.map(r=>r.id).sort(),[rs,device.session].sort());
    const consents=await db.query('select epoch_id from maintenance_private.enrollment_consents where user_id=$1',[recipient]);
    assert.deepEqual(consents.rows,[{epoch_id:re}]);
    assert.equal((await api.loadCloud()).tasks[0].id,request);
    console.log('PASS Swift explicit consent: new login denied until enrolled, lost HTTP 503 recovered by GET, original sessions preserved');
  }finally{await gateway.stop()}
}
async function run(base,port,db,ownerToken,familyToken){
  const {api,client}=web(base,ownerToken);
  const native=scenario=>swift(port,familyToken,scenario);
  const initial=await api.loadCloud();
  assert.equal(initial.tasks.length,1);
  const original=initial.tasks[0];
  await api.updateTask({...original,name:'Web更新',sourceNote:'片面ずつ'},original);
  const webCopy=(await api.loadCloud()).tasks[0];
  native('edit');
  const completed=await api.loadCloud();
  assert.equal(completed.tasks[0].name,'iPhone更新');
  assert.equal(completed.history[0].activity.person,'Synthetic member');
  assert.equal(completed.history[0].activity.canUndo,false);
  assert.equal(completed.history[0].completedAt,completed.tasks[0].lastCompletedAt);
  await assert.rejects(api.updateTask({...webCopy,name:'Old copy'},webCopy),api.TaskChangedError);
  const legacy=await client.from('maintenance_tasks').update({lastCompletedAt:null}).eq('id',request);
  assert.equal(legacy.error?.code,'42501');
  await assert.rejects(api.undoCompletion(completed.history[0].id),{code:'P0001'});
  assert.deepEqual(await api.loadCloud(),completed);
  console.log('PASS shared edit, native completion, both stale clients, direct PATCH rejection and cross-member undo denial');
  native('undo');
  const undone=await api.loadCloud();
  assert.equal(undone.history.length,1);
  assert.equal(undone.tasks.length,1);
  assert.deepEqual(undone.tasks[0],{...webCopy,name:'iPhone更新'});
  await api.finishTask(request);
  await api.finishTask(request);
  native('other');
  const next=await api.loadCloud();
  assert.equal(next.history.length,2);
  assert.equal(next.history[0].activity.canUndo,true);
  await api.undoCompletion(next.history[0].id);
  assert.deepEqual(await api.loadCloud(),undone);
  console.log('PASS Swift undo, task creation and removal, Web completion retry, native export and Web undo');
  native('lost');
  const recovered=await api.loadCloud();
  assert.deepEqual(recovered.tasks,[{...undone.tasks[0],name:'応答前に保存'}]);
  let lostPath,attempts=0;
  const dropping=web(base,ownerToken,async(response,path)=>{
    if(path!==lostPath)return response;
    assert.ok(response.ok);
    await response.arrayBuffer();
    attempts++;
    throw new TypeError('Simulated loss after commit');
  }).api;
  lostPath='/rpc/complete_maintenance';
  await assert.rejects(dropping.finishTask(request));
  assert.equal(attempts,1);
  const committed=await api.loadCloud();
  assert.equal(committed.history.length,2);
  assert.equal(committed.history[0].activity.canUndo,true);
  await api.finishTask(request);
  assert.deepEqual(await api.loadCloud(),committed);
  lostPath='/rpc/undo_maintenance_completion';
  await assert.rejects(dropping.undoCompletion(committed.history[0].id));
  assert.equal(attempts,2);
  assert.deepEqual(await api.loadCloud(),recovered);
  await assert.rejects(api.undoCompletion(committed.history[0].id),{code:'P0001'});
  assert.deepEqual(await api.loadCloud(),recovered);
  console.log('PASS lost Swift edit and Web completion/undo acknowledgements recover without duplicate writes');
  const family=web(base,familyToken);
  await family.api.finishTask(request);
  const before=await api.loadCloud();
  assert.equal(before.history[0].activity.person,'Synthetic member');
  const review=await prepareCareRetirement(db,recipient,rs,re);
  const retired=await review.execute();
  assert.equal(retired.state,'retirement_queued');
  assert.equal(retired.accountErasureConfirmed,false);
  await assert.rejects(family.api.updateTask({...before.tasks[0],name:'Left'},before.tasks[0]),{code:'42501',message:'App account closed'});
  await assert.rejects(family.api.finishTask(request),{code:'42501',message:'App account closed'});
  await assert.rejects(family.api.undoCompletion(before.history[0].id),{code:'42501',message:'App account closed'});
  delete before.history[0].activity;
  assert.deepEqual(await api.loadCloud(),before);
  console.log('PASS retired member denied over HTTP, survivor retains unmodified records without attribution');
}
const db=new pg.Client({host,user:'ouchi_fixture',database:'postgres',port:5432,ssl:false,statement_timeout:12000});
await db.connect();
db.exec=sql=>db.query(sql);
let rest,auth,restoreSessions;
try{
  await db.exec('create role postgres;create schema auth');
  await db.exec(readFileSync('tests/fixtures/auth/rest-bootstrap.sql','utf8'));
  // The project-shaped issuer is only a token claim. All HTTP goes to loopback.
  auth=await startFixtureGoTrue(host,'https://hphifiqyypwyxkzfanod.supabase.co/auth/v1');
  const parent=await login(auth,owner), member=await login(auth,recipient);
  restoreSessions=bindRealAuthSessions(parent.session,member.session);
  await seedHomeHandoffFullSchemaFixture({realAuth:true,completeCatalog:true,databaseFactory:async()=>db});
  console.log('PASS real local GoTrue sign-in, Swift login and two distinct fixture sessions');
  await db.exec('reset role');
  for(const file of ['free-family-care','free-family-edit-cutover']){
    await db.exec(readFileSync('supabase/candidates/'+file+'.sql','utf8'));
  }
  await db.exec('update public.maintenance_history set "completedAt"=current_date-7');
  const socket=createServer();
  socket.listen(0,'127.0.0.1');await once(socket,'listening');
  const port=socket.address().port,base='http://127.0.0.1:'+port;
  await new Promise(resolve=>socket.close(resolve));
  const env={PATH:'/usr/bin:/bin',
    PGRST_DB_URI:'postgres://authenticator@/postgres?host='+encodeURIComponent(host),
    PGRST_DB_ANON_ROLE:'anon',PGRST_DB_SCHEMAS:'public',PGRST_JWT_SECRET:auth.fixtureJWTSecret,
    PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(port),PGRST_DB_POOL:'3'};
  if(process.env.FREE_REST_LIBS)env.DYLD_LIBRARY_PATH=process.env.FREE_REST_LIBS;
  rest=spawn(process.env.FREE_REST_BINARY,[],{env,stdio:'ignore'});
  await once(rest,'spawn');
  const deadline=Date.now()+10000;
  while(true){
    assert.equal(rest.exitCode,null,'PostgREST stopped');
    assert.ok(Date.now()<deadline,'PostgREST readiness timeout');
    try{if((await fetch(base+'/',{redirect:'error',signal:AbortSignal.timeout(500)})).ok)break}catch{}
    await sleep(100);
  }
  const token=swift(new URL(auth.origin).port,member.password,'login',member.email);
  const session=JSON.parse(Buffer.from(token.split('.')[1],'base64url')).session_id;
  assert.notEqual(session,rs);
  await enroll(base,db,auth,{token,session,password:member.password});
  await run(base,port,db,parent.token,token);
  for(const access of [member.token,token]){
    swift(port,access,'denied');
    const denied=web(base,access);
    await assert.rejects(denied.api.loadCloud(),{code:'42501',message:'App account closed'});
    for(const table of ['homes','products','maintenance_tasks','maintenance_history']){
      const result=await denied.client.from(table).select('id');
      assert.equal(result.error,null);
      assert.deepEqual(result.data,[]);
    }
  }
  const fresh=swift(new URL(auth.origin).port,member.password,'login',member.email);
  const newSession=JSON.parse(Buffer.from(fresh.split('.')[1],'base64url')).session_id;
  assert.ok(newSession!==rs&&newSession!==session);
  await enroll(base,db,auth,{token:fresh,session:newSession,password:member.password},{retired:true});
  const profile=await auth.request('/user',undefined,member.token);
  assert.equal(profile.id,recipient);
  console.log('PASS inactive app registration preserves the shared Auth identity');
}finally{
  restoreSessions?.();
  async function stopRest(){
    if(!rest?.pid||rest.exitCode!==null||rest.signalCode!==null)return;
    const stopped=once(rest,'exit');
    rest.kill('SIGTERM');
    const timer=setTimeout(()=>rest.kill('SIGKILL'),3000);
    try{await stopped}finally{clearTimeout(timer)}
  }
  const cleanup=await Promise.allSettled([stopRest(),auth?.stop(),db.end()]);
  assert.ok(cleanup.every(result=>result.status==='fulfilled'),'Local service shutdown failed');
}
