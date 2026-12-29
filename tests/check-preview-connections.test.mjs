import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPreview} from '../scripts/check-preview-connections.mjs';

function fixture({excess=false, throwError=false, version='v2.197.0', tls=true}={}) {
  const id='hphifiqyypwyxkzfanod', url='https://'+id+'.supabase.co';
  const env={VERCEL:'1',VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'prep/japan-tips-integration-20261224',
    NEXT_PUBLIC_SUPABASE_URL:url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'};
  const names=['closure_review','closure_progress','closure_receipt_register','closure_receipt_read','home_management'];
  const keys=['ACCOUNT_REVIEW','CLOSURE_PROGRESS','CLOSURE_READ_CUSTODY_REGISTER','CLOSURE_READ_CUSTODY_READ','HOME_MANAGEMENT'];
  for(const [i,key] of keys.entries()){
    env['OUCHI_'+key+'_DATABASE_URL']='postgres://ouchi_'+names[i]+'_runtime.'+id+':fixture-only@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres';
    env['OUCHI_'+key.replace(/_CUSTODY_.+$/,'_CUSTODY')+'_DATABASE_CA']='-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----';
  }
  const log=[],sql=[],requests=[],connected=[],closed=[];
  class Client {
    constructor(config){this.config=config;this.connection={stream:{authorized:tls}};}
    on(){}
    async connect(){connected.push(this.config);if(throwError)throw Error('fixture-only');}
    async query(query){
      sql.push(query);
      if(query.startsWith('SET LOCAL ROLE '))this.active=query.slice(15);
      return {rows:[{principal:this.config.user.split('.')[0],db:'postgres',active:this.active,ro:'on',excess}]};
    }
    async end(){closed.push(this.config.user);}
  }
  async function fetcher(endpoint,options){
    requests.push([endpoint,options]);
    if(endpoint===url+'/auth/v1/health')return Response.json({name:'GoTrue',version});
    return Response.json({sessions_timebox:0,sessions_inactivity_timeout:null,sessions_single_per_user:false,
      mfa_totp_verify_enabled:true,mfa_phone_verify_enabled:false,mfa_web_authn_verify_enabled:false});
  }
  function tokens(){env.OUCHI_ACCOUNT_REVIEW_AUTH_CONFIG_READ_TOKEN=env.OUCHI_HOME_MANAGEMENT_AUTH_CONFIG_READ_TOKEN='sbp_fixture-only';}
  const run=mode=>checkPreview(env,mode,{Client,fetcher,report:item=>log.push(item)});
  return {env,run,log,sql,requests,connected,closed,tokens};
}

test('checks all five identities sequentially in read-only transactions, no policy read',async()=>{
  const f=fixture();
  assert.equal(await f.run('--database'),true);
  assert.equal(f.connected.length,5);
  assert.equal(f.closed.length,5);
  assert.ok(f.connected.every(c=>c.ssl.rejectUnauthorized && c.port===5432));
  assert.deepEqual(f.sql.filter(q=>q.startsWith('SET LOCAL ROLE ')).map(q=>q.slice(15)),
    ['ouchi_closure_review_executor','ouchi_closure_progress_reader','ouchi_closure_receipt_registrar','ouchi_closure_receipt_reader','ouchi_home_management_executor']);
  assert.equal(f.sql.filter(q=>q==='BEGIN READ ONLY').length,5);
  assert.equal(f.sql.filter(q=>q==='ROLLBACK').length,5);
  assert.doesNotMatch(f.sql.join(' '),/auth\.users|\b(?:commit|update|delete|insert)\b/i);
  assert.equal(f.requests.length,1);
  assert.ok(f.log.includes('preflight: policy not tested'));
});

test('invalid environment, branch, destination, CA or missing credentials cannot start any connection', async()=>{
  for(const change of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'other'},{NEXT_PUBLIC_SUPABASE_URL:'https://example.org'},
    {OUCHI_HOME_MANAGEMENT_DATABASE_CA:''},{OUCHI_ACCOUNT_REVIEW_DATABASE_URL:undefined},
    {OUCHI_CLOSURE_PROGRESS_DATABASE_URL:'postgres://unknown:fixture-only@example.org/postgres'}]){
    const f=fixture();Object.assign(f.env,change);
    assert.equal(await f.run('--database'),false);
    assert.equal(f.connected.length+f.requests.length,0);
  }
});

test('both matching credentials are required before testing policy',async()=>{
  const f=fixture();
  assert.equal(await f.run('--with-policy'),false);
  f.tokens();f.env.OUCHI_HOME_MANAGEMENT_AUTH_CONFIG_READ_TOKEN='sbp_different';
  assert.equal(await f.run('--with-policy'),false);
  assert.equal(f.connected.length+f.requests.length,0);
});

test('TLS, role or connection failure never discloses errors or sends a bearer token',async()=>{
  for(const options of [{tls:false},{excess:true},{excess:null},{throwError:true},{version:'v2.200.1'},{version:'v9.999.9'}]){
    const f=fixture(options);f.tokens();
    assert.equal(await f.run('--with-policy'),false);
    assert.equal(f.closed.length,5);
    assert.doesNotMatch(f.log.join(' '),/fixture-only/);
    assert.ok(f.requests.every(([,o])=>!o.headers.authorization));
  }
});

test('only the pinned read-only management endpoint receives the token',async()=>{
  const f=fixture({version:'v2.200.0'});f.tokens();
  assert.equal(await f.run('--with-policy'),true);
  assert.ok(f.requests.every(([,o])=>o.method==='GET' && o.redirect==='error'));
  assert.deepEqual(f.requests.filter(([,o])=>o.headers.authorization).map(([url])=>url),
    ['https://api.supabase.com/v1/projects/hphifiqyypwyxkzfanod/config/auth']);
  assert.doesNotMatch(f.log.join(' '),/fixture-only/);
});
