import test from 'node:test';import assert from 'node:assert/strict';import ts from 'typescript';import {readFileSync} from 'node:fs';
const moduleURL=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const stub=moduleURL(`
export function billingConfiguration(){return globalThis.notificationHarness.enabled?{storage:'verified-ledger',environment:'Sandbox'}:null;}
export async function persistBillingTransaction(db,config,signed,transaction,context){const h=globalThis.notificationHarness;h.persistedSigned=signed;const result=await db.rpc('synthetic',{payload:transaction});if(result.error)throw Error('database');h.context=context;return h.retired?'retired':'persisted';}
export function readBillingBody(request){return request.json();}
export function billingVerifier(){return {verifyAndDecodeNotification:async()=>{const h=globalThis.notificationHarness;if(h.outerInvalid)throw Error('invalid');return h.notification;}};}
export async function verifyBillingTransaction(){const h=globalThis.notificationHarness;if(h.innerInvalid)throw Error('invalid');return h.transaction;}
export async function verifyBillingRenewal(signed,transaction){const h=globalThis.notificationHarness;h.verifiedRenewal=signed;if(h.renewalInvalid)throw Error('invalid renewal');return {accountToken:"22222222-2222-4222-8222-222222222222",originalTransactionId:"10"}; }
export async function persistBillingRenewal(db,config,signed,renewal){const h=globalThis.notificationHarness;h.persistedRenewal=signed;if(h.renewalPersistenceFailure)throw Error('renewal outage');await db.rpc('renewal',{payload:renewal});return h.retiredOnRenewalWrite?'retired':'persisted';}
export async function verifyBillingRenewalOnly(){const h=globalThis.notificationHarness;if(h.renewalInvalid)throw Error('invalid');return {accountToken:"22222222-2222-4222-8222-222222222222",originalTransactionId:"10"}; }
export async function renewalRetiredAfterVerification(){const h=globalThis.notificationHarness;if(h.retirementLookupFailure)throw Error('outage');return Boolean(h.renewalRetired);}
export async function pairBillingRenewalOnly(){const h=globalThis.notificationHarness;if(h.pairFailure)throw Error('missing period');return {accountToken:"22222222-2222-4222-8222-222222222222",originalTransactionId:"10"}; }
export function billingDatabase(){return {rpc:async(name,args)=>{const h=globalThis.notificationHarness;h.writes++;if(name==='record_maintenance_verified_notification'){h.inbox=args;return {data:'inserted',error:h.inboxFailure?Error('inbox'):null};}h.payload=args.payload;if(h.networkFailure)throw Error('network');return {error:h.databaseFailure?Error('database'):null};}};}
`);
const compiled=ts.transpileModule(readFileSync('app/api/billing/notifications/route.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const inbox=moduleURL(ts.transpileModule(readFileSync('lib/billing-notification-inbox.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText);
const {POST}=await import(moduleURL(compiled.replaceAll("'@/lib/billing-server'",JSON.stringify(stub)).replaceAll("'@/lib/billing-notification-inbox'",JSON.stringify(inbox))));
test('actual notification handler distinguishes invalid proof from retryable persistence failure',async()=>{
 const h=globalThis.notificationHarness={enabled:true,outerInvalid:false,innerInvalid:false,networkFailure:false,databaseFailure:false,writes:0,notification:{notificationUUID:'11111111-1111-4111-8111-111111111111',notificationType:'SUBSCRIBED',signedDate:100,data:{environment:'Sandbox',signedTransactionInfo:'synthetic'}},transaction:{transactionId:'100',originalTransactionId:'10',accountToken:'22222222-2222-4222-8222-222222222222'}};
 const send=()=>POST(new Request('https://example.invalid/api/billing/notifications',{method:'POST',body:JSON.stringify({signedPayload:'synthetic'})}));
 try{
  h.enabled=false;assert.equal((await send()).status,503);assert.equal(h.writes,0);h.enabled=true;
  h.outerInvalid=true;assert.equal((await send()).status,400);assert.equal(h.writes,0);h.outerInvalid=false;
  h.innerInvalid=true;assert.equal((await send()).status,400);assert.equal(h.writes,0);h.innerInvalid=false;
  h.networkFailure=true;let response=await send();assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'Retry notification'});h.networkFailure=false;
  h.databaseFailure=true;assert.equal((await send()).status,503);h.databaseFailure=false;
  response=await send();assert.equal(response.status,200);assert.deepEqual(await response.json(),{received:true});assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(h.payload,h.transaction);
  assert.equal(h.persistedSigned,'synthetic');
  assert.equal(h.inbox.payload.disposition,'transaction_applied');assert.match(h.inbox.proof_sha256,/^[0-9a-f]{64}$/);
  h.inboxFailure=true;assert.equal((await send()).status,503);h.inboxFailure=false;
  h.notification.data.signedRenewalInfo='synthetic-renewal';h.renewalInvalid=true;const beforeInvalidRenewal=h.writes;assert.equal((await send()).status,400);assert.equal(h.writes,beforeInvalidRenewal);h.renewalInvalid=false;assert.equal((await send()).status,200);assert.equal(h.verifiedRenewal,'synthetic-renewal');assert.equal(h.inbox.payload.disposition,'needs_reconciliation');assert.equal(h.persistedRenewal,'synthetic-renewal');h.renewalPersistenceFailure=true;assert.equal((await send()).status,503);h.renewalPersistenceFailure=false;
  h.notification={...h.notification,notificationType:'DID_CHANGE_RENEWAL_STATUS',data:{environment:'Sandbox',signedRenewalInfo:'synthetic-renewal'}};
  const writes=h.writes;assert.equal((await send()).status,200);assert.equal(h.writes,writes+2);assert.equal(h.persistedRenewal,'synthetic-renewal');
  h.pairFailure=true;const beforePairFailure=h.writes;assert.equal((await send()).status,503);assert.equal(h.writes,beforePairFailure);h.pairFailure=false;
  h.renewalInvalid=true;assert.equal((await send()).status,400);assert.equal(h.writes,beforePairFailure);h.renewalInvalid=false;
  h.renewalPersistenceFailure=true;assert.equal((await send()).status,503);assert.equal(h.writes,beforePairFailure);h.renewalPersistenceFailure=false;assert.equal(h.inbox.payload.disposition,'needs_reconciliation');
  h.renewalRetired=true;h.inbox=undefined;let beforeRetiredRenewal=h.writes;assert.equal((await send()).status,200);assert.equal(h.writes,beforeRetiredRenewal);assert.equal(h.inbox,undefined);
  h.retirementLookupFailure=true;assert.equal((await send()).status,503);assert.equal(h.writes,beforeRetiredRenewal);h.retirementLookupFailure=false;h.renewalRetired=false;
  h.retiredOnRenewalWrite=true;h.inbox=undefined;beforeRetiredRenewal=h.writes;assert.equal((await send()).status,200);assert.equal(h.writes,beforeRetiredRenewal+1);assert.equal(h.inbox,undefined);h.retiredOnRenewalWrite=false;
  h.notification={...h.notification,notificationType:'TEST',data:{environment:'Sandbox'}};assert.equal((await send()).status,200);assert.equal(h.inbox.payload.disposition,'test');
  h.notification={notificationUUID:'11111111-1111-4111-8111-111111111111',notificationType:'DID_RENEW',signedDate:200,data:{environment:'Sandbox',signedTransactionInfo:'synthetic',signedRenewalInfo:'synthetic-renewal'}};h.retired=true;h.inbox=undefined;h.persistedRenewal=undefined;
  const beforeRetired=h.writes;assert.equal((await send()).status,200);assert.equal(h.writes,beforeRetired+1);assert.equal(h.inbox,undefined);assert.equal(h.persistedRenewal,undefined);assert.equal(h.context,'notification');
  h.databaseFailure=true;assert.equal((await send()).status,503);h.databaseFailure=false;h.renewalInvalid=true;const beforeRetiredInvalid=h.writes;assert.equal((await send()).status,400);assert.equal(h.writes,beforeRetiredInvalid);h.renewalInvalid=false;h.retired=false;
  const invalidWrites=h.writes;h.notification={};assert.equal((await send()).status,400);assert.equal(h.writes,invalidWrites);
 }finally{delete globalThis.notificationHarness;}
});

test('review server notifications accept only verified Sandbox tips or TEST, preserving retirement and retries', async()=>{
 const compile=path=>ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
 const reviewStub=moduleURL(`
 export * from ${JSON.stringify(stub)};
 export function reviewTipConfiguration(){return globalThis.notificationHarness.enabled?
   {environment:'Sandbox',storage:'verified-ledger',bundleId:'jp.ouchi.maintenance'}:null}
 `);
 const review=await import(moduleURL(compile('app/api/billing/review-tips/notifications/route.ts')
  .replaceAll("'@/lib/billing-server'",JSON.stringify(reviewStub))
  .replaceAll("'@/lib/billing-notification-inbox'",JSON.stringify(inbox))
  .replaceAll("'@/lib/billing'",JSON.stringify(moduleURL(compile('lib/billing.ts'))))));
 const tip={transactionId:'123',originalTransactionId:'123',accountToken:'22222222-2222-4222-8222-222222222222',
  environment:'Sandbox',productId:'ouchi.tip.small',revokedAt:99};
 const data={bundleId:'jp.ouchi.maintenance',environment:'Sandbox'};
 const event={notificationUUID:'11111111-1111-4111-8111-111111111111',notificationType:'REFUND',
  signedDate:100,data:{...data,signedTransactionInfo:'signed-tip'}};
 const h=globalThis.notificationHarness={enabled:false,writes:0,notification:event,transaction:tip};
 const send=()=>review.POST(new Request('https://example.invalid/api/billing/review-tips/notifications',
  {method:'POST',body:JSON.stringify({signedPayload:'synthetic'})})).then(r=>r.status);
 try{
  assert.equal(await send(),503);
  h.enabled=true;
  for(const invalid of [{outerInvalid:true},{innerInvalid:true},{transaction:{...tip,environment:'Production'}},
   {transaction:{...tip,productId:'ouchi.premium.monthly'}},{transaction:{...tip,expiresAt:999}},
   {notification:{...event,data}},{notification:{...event,notificationType:'TEST'}},
   ...[{signedRenewalInfo:'renewal'},{bundleId:'other'},{environment:'Production'}]
    .map(fields=>({notification:{...event,data:{...event.data,...fields}}}))]){
   Object.assign(h,{outerInvalid:false,innerInvalid:false,transaction:tip,notification:event},invalid);
   assert.equal(await send(),400);
   assert.equal(h.writes,0);
  }
  h.notification={...event,notificationType:'TEST',data};
  assert.equal(await send(),200);assert.equal(h.inbox.payload.disposition,'test');assert.equal(h.writes,1);
  h.notification=event;h.inbox=undefined;h.retired=true;
  assert.equal(await send(),200);assert.equal(h.context,'notification');assert.equal(h.inbox,undefined);
  h.retired=false;h.databaseFailure=true;assert.equal(await send(),503);assert.equal(h.inbox,undefined);
  h.databaseFailure=false;h.inboxFailure=true;assert.equal(await send(),503);
  h.inboxFailure=false;assert.equal(await send(),200);
  assert.equal(h.payload.revokedAt,99);assert.equal(h.persistedSigned,'signed-tip');
  assert.equal(h.inbox.payload.accountToken,tip.accountToken);
  assert.equal(h.inbox.payload.environment,'Sandbox');assert.equal(h.inbox.payload.notificationType,'REFUND');
 }finally{delete globalThis.notificationHarness}
});
