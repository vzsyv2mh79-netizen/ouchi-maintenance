import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash,generateKeyPairSync} from 'node:crypto';import ts from 'typescript';
const moduleURL=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const cache=new Map();
function compile(name){
 if(cache.has(name))return cache.get(name);
 let code=ts.transpileModule(readFileSync('lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 code=code.replace("import 'server-only';",'').replace(/from '(\.\/[a-z-]+)'/g,(_,path)=>'from '+JSON.stringify(compile(path.slice(2))));
 for(const dependency of ['@apple/app-store-server-library','@supabase/supabase-js'])code=code.replaceAll(JSON.stringify(dependency),JSON.stringify(import.meta.resolve(dependency))).replaceAll("'"+dependency+"'",JSON.stringify(import.meta.resolve(dependency)));
 const url=moduleURL(code);cache.set(name,url);return url;
}
const server=await import(compile('billing-server'));
test('actual Apple verifier factory binds Production scope and rejects unsigned proof',async()=>{
 const verifier=server.billingVerifier({certificates:[],environment:'Production',bundleId:'test.ouchi',appAppleId:123456789});
 assert.equal(verifier.environment,'Production');assert.equal(verifier.bundleId,'test.ouchi');assert.equal(verifier.appAppleId,123456789);assert.equal(verifier.enableOnlineChecks,true);
 await assert.rejects(()=>verifier.verifyAndDecodeTransaction('e30.e30.c2ln'));
 await assert.rejects(()=>verifier.verifyAndDecodeRenewalInfo('e30.e30.c2ln'));
 await assert.rejects(()=>server.verifyBillingRenewal('e30.e30.c2ln',{}, {certificates:[],environment:'Production',bundleId:'test.ouchi',appAppleId:123456789}));
 assert.throws(()=>server.billingVerifier({certificates:[],environment:'Production',bundleId:'test.ouchi'}));
});
test('billing configuration keeps production disabled and rejects unknown storage mode',()=>{
 const keys=['VERCEL_ENV','BILLING_MODE','BILLING_ACCOUNT_BINDING_MODE','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','APPLE_BUNDLE_ID','APPLE_ROOT_CERTIFICATES_BASE64','BILLING_STORAGE_MODE','APPLE_APP_ID','BILLING_PRODUCTION_VERIFICATION_ENABLED'];const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
 delete process.env.VERCEL_ENV;
 Object.assign(process.env,{BILLING_MODE:'sandbox',BILLING_ACCOUNT_BINDING_MODE:'epoch',NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',APPLE_BUNDLE_ID:'test.ouchi',APPLE_ROOT_CERTIFICATES_BASE64:Buffer.from('synthetic-not-a-real-certificate').toString('base64')});
 delete process.env.BILLING_STORAGE_MODE;assert.equal(server.billingConfiguration().storage,'sandbox-legacy');
 delete process.env.BILLING_PRODUCTION_VERIFICATION_ENABLED;delete process.env.APPLE_APP_ID;
 process.env.BILLING_STORAGE_MODE='verified-ledger';assert.equal(server.billingConfiguration().storage,'verified-ledger');
 process.env.BILLING_STORAGE_MODE='typo';assert.equal(server.billingConfiguration(),null);
 process.env.BILLING_STORAGE_MODE='verified-ledger';process.env.BILLING_MODE='production';assert.equal(server.billingConfiguration(),null);
 process.env.BILLING_PRODUCTION_VERIFICATION_ENABLED='true';assert.equal(server.billingConfiguration(),null);
 for(const identifier of ['0','1.5','-1','9007199254740992',' 123']){process.env.APPLE_APP_ID=identifier;assert.equal(server.billingConfiguration(),null);}
 process.env.APPLE_APP_ID='123456789';let config=server.billingConfiguration();assert.equal(config.environment,'Production');assert.equal(config.appAppleId,123456789);
 process.env.BILLING_STORAGE_MODE='sandbox-legacy';assert.equal(server.billingConfiguration(),null);
 }finally{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}}
});
test('hosted billing refuses crossed store environments and legacy storage without network access',()=>{
 const keys=['VERCEL_ENV','BILLING_MODE','BILLING_ACCOUNT_BINDING_MODE','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','APPLE_BUNDLE_ID','APPLE_ROOT_CERTIFICATES_BASE64','BILLING_STORAGE_MODE','APPLE_APP_ID','BILLING_PRODUCTION_VERIFICATION_ENABLED'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  Object.assign(process.env,{BILLING_ACCOUNT_BINDING_MODE:'epoch',NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',APPLE_BUNDLE_ID:'test.ouchi',APPLE_ROOT_CERTIFICATES_BASE64:Buffer.from('synthetic').toString('base64'),BILLING_STORAGE_MODE:'verified-ledger',APPLE_APP_ID:'123456789',BILLING_PRODUCTION_VERIFICATION_ENABLED:'true'});
  for(const deployment of ['production','preview','development']){
   process.env.VERCEL_ENV=deployment;
   for(const mode of ['sandbox','production']){
    process.env.BILLING_MODE=mode;
    const expected=deployment==='production'?'production':'sandbox';
    assert.equal(server.billingConfiguration()?.environment??null,mode===expected?(mode==='sandbox'?'Sandbox':'Production'):null,`${deployment}/${mode}`);
   }
   process.env.BILLING_MODE=deployment==='production'?'production':'sandbox';
   for(const storage of [undefined,'sandbox-legacy','typo']){
    if(storage===undefined)delete process.env.BILLING_STORAGE_MODE;else process.env.BILLING_STORAGE_MODE=storage;
    assert.equal(server.billingConfiguration(),null,`${deployment}/${storage}`);
   }
   process.env.BILLING_STORAGE_MODE='verified-ledger';
  }
  for(const deployment of ['','Production','staging']){
   process.env.VERCEL_ENV=deployment;process.env.BILLING_MODE='sandbox';assert.equal(server.billingConfiguration(),null);
  }
  process.env.VERCEL_ENV='preview';delete process.env.BILLING_MODE;assert.equal(server.billingConfiguration(),null);
  process.env.VERCEL_ENV='production';process.env.BILLING_MODE='production';delete process.env.BILLING_PRODUCTION_VERIFICATION_ENABLED;assert.equal(server.billingConfiguration(),null);
 }finally{for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}}
});
test('actual persistence helper selects ledger RPC and rejects missing acknowledgement',async()=>{
 const transaction={accountToken:'synthetic',environment:'Sandbox'},signed='exact-synthetic-jws';let calls=[];
 const db={rpc:async(name,args)=>{calls.push({name,args});return {data:'inserted',error:null};}};
 await server.persistBillingTransaction(db,{storage:'verified-ledger'},signed,transaction);
 assert.equal(calls[0].name,'apply_maintenance_verified_transaction');assert.equal(calls[0].args.payload,transaction);assert.equal(calls[0].args.proof_sha256,createHash('sha256').update(signed).digest('hex'));
 await assert.rejects(()=>server.persistBillingTransaction({rpc:async()=>({data:null,error:null})},{storage:'verified-ledger'},signed,transaction));
 calls=[];await server.persistBillingTransaction(db,{storage:'sandbox-legacy'},signed,transaction);assert.equal(calls[0].name,'apply_ouchi_sandbox_transaction');
});
test('actual entitlement helper scopes read to verified bearer session and current epoch',async()=>{
 const user='11111111-1111-4111-8111-111111111111',session='22222222-2222-4222-8222-222222222222',epoch='33333333-3333-4333-8333-333333333333';
 const token='e30.'+Buffer.from(JSON.stringify({sub:user,session_id:session,exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.c2ln';let calls=0;
 const db={rpc:async(name,args)=>{calls++;assert.equal(name,'read_maintenance_verified_entitlement');assert.deepEqual(args,{target_user:user,verified_session:session,target_epoch:epoch,target_environment:'Sandbox'});return {data:{plan:'free',environment:'Sandbox'},error:null};}};
 assert.equal((await server.ledgerEntitlementAfterAuth(db,token,user,epoch)).plan,'free');assert.equal(calls,1);
 await assert.rejects(()=>server.ledgerEntitlementAfterAuth(db,token,epoch,epoch));assert.equal(calls,1);
});

test('actual renewal helper requires verified-ledger scope, exact proof hash and durable acknowledgement',async()=>{
 const renewal={environment:'Sandbox'},config={storage:'verified-ledger',environment:'Sandbox'};let args;
 await server.persistBillingRenewal({rpc:async(name,value)=>{assert.equal(name,'apply_maintenance_verified_renewal');args=value;return {data:'inserted',error:null};}},config,'synthetic-renewal',renewal);
 assert.equal(args.payload,renewal);assert.equal(args.proof_sha256,createHash('sha256').update('synthetic-renewal').digest('hex'));
 for(const data of [null,[],['updated'],'saved'])await assert.rejects(()=>server.persistBillingRenewal({rpc:async()=>({data,error:null})},config,'synthetic-renewal',renewal));
 await assert.rejects(()=>server.persistBillingRenewal({rpc:async()=>({data:'updated',error:Error('outage')})},config,'synthetic-renewal',renewal));
 let called=false;const never={rpc:async()=>{called=true;return {};}};
 await assert.rejects(()=>server.persistBillingRenewal(never,{...config,environment:'Production'},'synthetic-renewal',renewal));
 await assert.rejects(()=>server.persistBillingRenewal(never,{...config,storage:'sandbox-legacy'},'synthetic-renewal',renewal));assert.equal(called,false);
});

test('actual Server API recovery factory stays disabled without explicit opt-in and valid signing setup',()=>{
 const keys=['BILLING_RECONCILIATION_ENABLED','APPLE_IAP_PRIVATE_KEY_BASE64','APPLE_IAP_KEY_ID','APPLE_IAP_ISSUER_ID'];const old=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 const config={storage:'verified-ledger',environment:'Sandbox',bundleId:'test.ouchi'};
 try{
  for(const key of keys)delete process.env[key];assert.equal(server.billingReconciliationClient(config),null);
  process.env.BILLING_RECONCILIATION_ENABLED='true';assert.equal(server.billingReconciliationClient(config),null);
  process.env.APPLE_IAP_KEY_ID='ABCDEFGHIJ';process.env.APPLE_IAP_ISSUER_ID='11111111-1111-4111-8111-111111111111';process.env.APPLE_IAP_PRIVATE_KEY_BASE64=Buffer.from('synthetic-not-a-private-key').toString('base64');assert.equal(server.billingReconciliationClient(config),null);
  assert.equal(server.billingReconciliationClient({...config,storage:'sandbox-legacy'}),null);
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});process.env.APPLE_IAP_PRIVATE_KEY_BASE64=Buffer.from(privateKey.export({type:'pkcs8',format:'pem'})).toString('base64');
  assert.equal(server.billingReconciliationClient(config).urlBase,'https://api.storekit-sandbox.apple.com');
  assert.equal(server.billingReconciliationClient({...config,environment:'Production'}).urlBase,'https://api.storekit.apple.com');
  assert.equal(server.billingReconciliationClient({...config,environment:'Xcode'}),null);
  process.env.BILLING_RECONCILIATION_ENABLED='false';assert.equal(server.billingReconciliationClient(config),null);
 }finally{for(const key of keys){if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];}}
});
test('actual recovery adapter uses exact job lease RPC and refuses malformed seed before Apple requests',async()=>{
 const keys=['BILLING_RECONCILIATION_ENABLED','APPLE_IAP_PRIVATE_KEY_BASE64','APPLE_IAP_KEY_ID','APPLE_IAP_ISSUER_ID'],old=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 const epoch='11111111-1111-4111-8111-111111111111',job={id:'22222222-2222-4222-8222-222222222222',userId:'33333333-3333-4333-8333-333333333333',accountToken:epoch,environment:'Sandbox',transactionId:'1',revision:null,leaseToken:'44444444-4444-4444-8444-444444444444',leaseUntil:new Date(Date.now()+120000).toISOString()},config={storage:'verified-ledger',environment:'Sandbox',bundleId:'test.ouchi'};
 try{
  process.env.BILLING_RECONCILIATION_ENABLED='true';process.env.APPLE_IAP_KEY_ID='ABCDEFGHIJ';process.env.APPLE_IAP_ISSUER_ID=epoch;const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});process.env.APPLE_IAP_PRIVATE_KEY_BASE64=Buffer.from(privateKey.export({type:'pkcs8',format:'pem'})).toString('base64');
  for(const validLease of [false,true]){const calls=[];const db={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='maintenance_reconciliation_lease_is_current'?validLease:name==='finish_maintenance_reconciliation'?true:null,error:null};}};
   assert.equal((await server.runBillingRecoveryJob(db,config,job)).retryRequested,true);assert.deepEqual(calls[0],{name:'maintenance_reconciliation_lease_is_current',args:{target_job:job.id,target_lease:job.leaseToken}});
   assert.equal(calls.some(c=>c.name==='read_maintenance_reconciliation_job_seed'),validLease);assert.equal(calls.at(-1).args.error_code,'read_unavailable');assert.equal(calls.at(-1).args.next_revision,null);
  }
  await assert.rejects(()=>server.runBillingRecoveryJob({}, {...config,environment:'Production'},job),/unavailable/);
  // Synthetic claim decoding only; this helper is invoked only after Auth.getUser in the actual route.
  const session='55555555-5555-4555-8555-555555555555',bearer='e30.'+Buffer.from(JSON.stringify({sub:job.userId,session_id:session,exp:Math.floor(Date.now()/1000)+300})).toString('base64url')+'.c2ln';
  for(const [data,expected] of [[null,false],[job.id,true]]){let observed;const db={rpc:async(name,args)=>{observed={name,args};return {data,error:null};}};assert.equal(await server.enqueueBillingRecoveryAfterAuth(db,config,bearer,job.userId,epoch),expected);assert.deepEqual(observed,{name:'enqueue_maintenance_reconciliation',args:{target_user:job.userId,verified_session:session,target_epoch:epoch,target_environment:'Sandbox'}});}
  for(const data of [undefined,{},'invalid','00000000-0000-0000-0000-000000000000'])await assert.rejects(()=>server.enqueueBillingRecoveryAfterAuth({rpc:async()=>({data,error:null})},config,bearer,job.userId,epoch));
  await assert.rejects(()=>server.enqueueBillingRecoveryAfterAuth({},config,bearer,epoch,epoch),/session/);
  let statusArgs;const progress=await server.billingRecoveryStatusAfterAuth({rpc:async(name,args)=>{statusArgs={name,args};return {data:{state:'complete',environment:'Sandbox',plan:'premium'},error:null};}},config,bearer,job.userId,epoch);assert.deepEqual(progress,{state:'complete',environment:'Sandbox'});assert.equal(statusArgs.name,'read_maintenance_reconciliation_status');assert.equal(statusArgs.args.verified_session,session);
  await assert.rejects(()=>server.billingRecoveryStatusAfterAuth({rpc:async()=>({data:null,error:null})},config,bearer,job.userId,epoch));

 }finally{for(const key of keys){if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];}}
});

test('actual renewal-only adapter pairs only the exact verified ledger period',async()=>{
 const epoch='11111111-1111-4111-8111-111111111111',config={storage:'verified-ledger',environment:'Sandbox',bundleId:'test.ouchi'};
 const row={environment:'Sandbox',transactionId:'2',originalTransactionId:'1',productId:'ouchi.premium.monthly',accountToken:epoch,signedAt:200,purchasedAt:100,expiresAt:300,isUpgraded:false};
 const renewal={environment:'Sandbox',originalTransactionId:'1',productId:'ouchi.premium.monthly',appAccountToken:epoch,signedDate:250,renewalDate:300,autoRenewStatus:1};
 let observed;const db={rpc:async(name,args)=>{observed={name,args};return {data:row,error:null};}};
 assert.equal((await server.pairBillingRenewalOnly(db,config,renewal)).accountToken,epoch);
 assert.deepEqual(observed,{name:'read_maintenance_original_transaction',args:{target_environment:'Sandbox',target_original:'1'}});
 for(const patch of [{environment:'Production'},{originalTransactionId:'3'},{expiresAt:400},{productId:'ouchi.premium.annual'},{accountToken:'22222222-2222-4222-8222-222222222222'}])await assert.rejects(()=>server.pairBillingRenewalOnly({rpc:async()=>({data:{...row,...patch},error:null})},config,renewal));
 for(const result of [{data:null,error:null},{data:row,error:Error('outage')}])await assert.rejects(()=>server.pairBillingRenewalOnly({rpc:async()=>result},config,renewal));
 await assert.rejects(()=>server.verifyBillingRenewalOnly('e30.e30.c2ln',{...config,certificates:[]}));
});

test('retired SQL result cannot complete a client purchase and is distinct from notification persistence',async()=>{const db={rpc:async()=>({data:'retired',error:null})},config={storage:'verified-ledger'},transaction={accountToken:'synthetic',environment:'Sandbox'};await assert.rejects(()=>server.persistBillingTransaction(db,config,'synthetic',transaction));assert.equal(await server.persistBillingTransaction(db,config,'synthetic',transaction,'notification'),'retired');await assert.rejects(()=>server.persistBillingTransaction({rpc:async()=>({data:'retired',error:Error('outage')})},config,'synthetic',transaction,'notification'));});

test('renewal retirement requires verified scoped locator and explicit notification context',async()=>{const epoch='11111111-1111-4111-8111-111111111111',config={storage:'verified-ledger',environment:'Sandbox'},value={environment:'Sandbox',originalTransactionId:'1',productId:'ouchi.premium.monthly',appAccountToken:epoch,signedDate:100,renewalDate:200,autoRenewStatus:0};let args;for(const result of [true,false]){const db={rpc:async(name,input)=>{args={name,input};return {data:result,error:null};}};assert.equal(await server.renewalRetiredAfterVerification(db,config,value),result);assert.deepEqual(args,{name:'read_maintenance_renewal_retirement',input:{target_environment:'Sandbox',target_original:'1',target_epoch:epoch}});}for(const result of [{data:null,error:null},{data:'true',error:null},{data:true,error:Error('outage')}])await assert.rejects(()=>server.renewalRetiredAfterVerification({rpc:async()=>result},config,value));let called=false;await assert.rejects(()=>server.renewalRetiredAfterVerification({rpc:async()=>{called=true;}},config,{...value,environment:'Production'}));assert.equal(called,false);const renewal={environment:'Sandbox'},db={rpc:async()=>({data:'retired',error:null})};await assert.rejects(()=>server.persistBillingRenewal(db,config,'synthetic',renewal));assert.equal(await server.persistBillingRenewal(db,config,'synthetic',renewal,'notification'),'retired');});

test('restore factory is independently disabled and pins actual SDK clients to Sandbox without external calls',async()=>{
 const {AppStoreServerAPIClient}=await import('@apple/app-store-server-library');
 const keys=['BILLING_SANDBOX_RESTORE_TRANSFER_ENABLED','BILLING_RECONCILIATION_ENABLED','APPLE_IAP_PRIVATE_KEY_BASE64','APPLE_IAP_KEY_ID','APPLE_IAP_ISSUER_ID'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const originalRead=AppStoreServerAPIClient.prototype.getAllSubscriptionStatuses,originalUpdate=AppStoreServerAPIClient.prototype.setAppAccountToken;
 const config={storage:'verified-ledger',environment:'Sandbox',bundleId:'test.ouchi',certificates:[]};
 const job={id:'11111111-1111-4111-8111-111111111111',lease:'22222222-2222-4222-8222-222222222222',userID:'33333333-3333-4333-8333-333333333333',sessionID:'44444444-4444-4444-8444-444444444444',epochID:'55555555-5555-4555-8555-555555555555',previousAccountToken:'66666666-6666-4666-8666-666666666666',originalTransactionID:'100001',appTransactionID:'200001',environment:'Sandbox',bundleID:'test.ouchi',authorizedAt:Date.now()-1000,phase:'update_started',mutationStartedAt:Date.now()};
 const calls=[];
 try{
  delete process.env.BILLING_SANDBOX_RESTORE_TRANSFER_ENABLED;assert.equal(server.sandboxRestoreAppleAdapter(config),null);
  process.env.BILLING_SANDBOX_RESTORE_TRANSFER_ENABLED='true';delete process.env.BILLING_RECONCILIATION_ENABLED;assert.equal(server.sandboxRestoreAppleAdapter(config),null);
  process.env.BILLING_RECONCILIATION_ENABLED='true';delete process.env.APPLE_IAP_PRIVATE_KEY_BASE64;assert.equal(server.sandboxRestoreAppleAdapter(config),null);
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  process.env.APPLE_IAP_PRIVATE_KEY_BASE64=Buffer.from(privateKey.export({type:'pkcs8',format:'pem'})).toString('base64');process.env.APPLE_IAP_KEY_ID='SYNTHETIC1';process.env.APPLE_IAP_ISSUER_ID=job.id;
  assert.equal(server.sandboxRestoreAppleAdapter({...config,environment:'Production'}),null);
  assert.equal(server.sandboxRestoreAppleAdapter({...config,storage:'sandbox-legacy'}),null);
  AppStoreServerAPIClient.prototype.getAllSubscriptionStatuses=async function(id){calls.push({kind:'read',url:this.urlBase,id});return {environment:'Sandbox',bundleId:config.bundleId,data:[]};};
  AppStoreServerAPIClient.prototype.setAppAccountToken=async function(id,body){calls.push({kind:'update',url:this.urlBase,id,body});};
  const adapter=server.sandboxRestoreAppleAdapter(config);assert.ok(adapter);
  await assert.rejects(adapter.readCurrent(job),/purchase unavailable/);
  await adapter.setToken(job);
  assert.equal(calls.length,2);assert.equal(typeof calls[0].url,'string');assert.match(calls[0].url,/storekit-sandbox/);assert.ok(calls.every(c=>c.url===AppStoreServerAPIClient.SANDBOX_URL&&c.id===job.originalTransactionID));
  assert.deepEqual(calls[1].body,{appAccountToken:job.epochID});
 }finally{
  AppStoreServerAPIClient.prototype.getAllSubscriptionStatuses=originalRead;AppStoreServerAPIClient.prototype.setAppAccountToken=originalUpdate;
  for(const key of keys){if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];}
 }
 // Synthetic in-memory signing key, patched SDK methods, no network or purchase.
});

test('only the reviewed production ledger can opt in to tips, independently of plans',()=>{
 const previous={VERCEL_ENV:process.env.VERCEL_ENV,OUCHI_TIP_SALES_ENABLED:process.env.OUCHI_TIP_SALES_ENABLED};
 const config={bundleId:'jp.ouchi.maintenance',appAppleId:6823150600,environment:'Production',storage:'verified-ledger'};
 try{
  process.env.VERCEL_ENV='production';
  delete process.env.OUCHI_TIP_SALES_ENABLED;
  assert.equal(server.tipSalesEnabled(config),false);
  process.env.OUCHI_TIP_SALES_ENABLED='true';
  assert.equal(server.tipSalesEnabled(config),true);
  for(const change of [{appAppleId:1},{bundleId:'other'},{storage:'sandbox-legacy'},{environment:'Sandbox'}]){
   assert.equal(server.tipSalesEnabled({...config,...change}),false);
  }
  process.env.VERCEL_ENV='preview';
  assert.equal(server.tipSalesEnabled(config),false);
 }finally{
  for(const [key,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
});

test('review tip verifier is off by default, Sandbox only, and cannot authorize real purchases',async()=>{
 const settings={
  BILLING_MODE:'production',BILLING_ACCOUNT_BINDING_MODE:'epoch',BILLING_STORAGE_MODE:'verified-ledger',
  VERCEL_ENV:'production',BILLING_PRODUCTION_VERIFICATION_ENABLED:'true',APPLE_APP_ID:'6823150600',
  APPLE_BUNDLE_ID:'jp.ouchi.maintenance',APPLE_ROOT_CERTIFICATES_BASE64:'YWJj',
  NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',
  OUCHI_REVIEW_TIPS_ENABLED:'true',OUCHI_TIP_SALES_ENABLED:'false'
 };
 const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]));
 try{
  Object.assign(process.env,settings);
  const config=server.reviewTipConfiguration();
  assert.equal(config.environment,'Sandbox');
  const verifier=server.billingVerifier({...config,certificates:[]});
  assert.equal(verifier.environment,'Sandbox');
  assert.equal(verifier.enableOnlineChecks,true);
  assert.equal(server.billingConfiguration().environment,'Production');
  assert.equal(server.tipSalesEnabled(server.billingConfiguration()),false);
  await assert.rejects(()=>server.verifyBillingTransaction('e30.e30.c2ln',{...config,certificates:[]}));
  await assert.rejects(()=>verifier.verifyAndDecodeNotification('e30.e30.c2ln'));
  process.env.OUCHI_TIP_SALES_ENABLED='true';
  assert.equal(server.tipSalesEnabled(config),false);
  delete process.env.OUCHI_REVIEW_TIPS_ENABLED;
  assert.equal(server.reviewTipConfiguration(),null);
  for(const change of [{VERCEL_ENV:'preview'},{VERCEL_ENV:'development',BILLING_MODE:'sandbox'},
    {BILLING_PRODUCTION_VERIFICATION_ENABLED:'false'},{BILLING_STORAGE_MODE:'sandbox-legacy'},
    {APPLE_BUNDLE_ID:'another.app'},{APPLE_APP_ID:'999'},{OUCHI_REVIEW_TIPS_ENABLED:'1'}]){
   Object.assign(process.env,settings,change);
   assert.equal(server.reviewTipConfiguration(),null);
  }
 }finally{
  for(const [key,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
});
