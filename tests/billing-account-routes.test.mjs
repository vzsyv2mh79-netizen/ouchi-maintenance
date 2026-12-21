import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const moduleURL=code=>`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const compile=path=>ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const user='11111111-1111-4111-8111-111111111111',epoch='22222222-2222-4222-8222-222222222222';
const stub=moduleURL(`
export function reviewTipConfiguration(){return globalThis.billingRouteHarness.review ? {storage:'verified-ledger',environment:'Sandbox'} : null;}
export function tipSalesEnabled(){return globalThis.billingRouteHarness.tips===true;}
export function billingConfiguration(){return {storage:globalThis.billingRouteHarness.ledger?'verified-ledger':'sandbox-legacy'};}
export async function persistBillingTransaction(db,config,signed,transaction){const h=globalThis.billingRouteHarness;h.persistedSigned=signed;h.persistedStorage=config.storage;const result=await db.rpc('synthetic',{payload:transaction});if(result.error)throw Error('database');}
export async function ledgerEntitlementAfterAuth(db,token,user,epoch){const h=globalThis.billingRouteHarness;h.readScope=[token,user,epoch];if(h.ledgerReadError)throw Error('read');return h.ledgerState;}
export function billingDatabase(){
 const h=globalThis.billingRouteHarness;
 const query={eq(key,value){h.filters.push([key,value]);return query;},then(resolve){resolve({data:h.rows,error:null});}};
 return {auth:{getUser:async()=>({data:{user:{id:h.user}},error:h.authError})},rpc:async()=>{h.writes++;if(h.writeThrows)throw Error('network');return {error:h.writeError?Error('database'):null}},from:()=>({select:()=>query})};
}
export async function verifiedPurchaseAccount(){const h=globalThis.billingRouteHarness;h.bindings++;if(h.bindingError)throw Error('unavailable');return h.account;}
export async function readBillingBody(request){return request.json();}
export async function verifyBillingTransaction(signed,config){
 const h=globalThis.billingRouteHarness;h.verifications++;h.verifiedIn=config.environment;
 if(h.signatureError)throw Error('invalid');return h.transaction;
}
`);
const load=async path=>import(moduleURL(compile(path).replaceAll("'@/lib/billing-server'",JSON.stringify(stub)).replaceAll("'@/lib/billing'",JSON.stringify(moduleURL(compile('lib/billing.ts'))))));
const {POST}=await load('app/api/billing/transactions/route.ts');
const {GET}=await load('app/api/billing/entitlement/route.ts');
test('billing routes gate writes and rights on verified current enrollment',async()=>{
 const now=Date.now(),transaction={transactionId:'1',originalTransactionId:'1',productId:'ouchi.premium.monthly',environment:'Sandbox',accountToken:epoch,signedAt:now,purchasedAt:now,expiresAt:now+60000};
 const h=globalThis.billingRouteHarness={user,account:epoch,authError:null,bindingError:false,bindings:0,writes:0,verifications:0,filters:[],rows:[],transaction};
 const request=()=>new Request('https://example.invalid/api/billing/transactions',{method:'POST',headers:{authorization:'Bearer synthetic'},body:JSON.stringify({signedTransaction:'synthetic'})});
 const get=()=>GET(new Request('https://example.invalid/api/billing/entitlement',{headers:{authorization:'Bearer synthetic'}}));
 try{
  h.authError=Error('invalid');assert.equal((await POST(request())).status,401);assert.equal((await get()).status,401);assert.equal(h.bindings,0);h.authError=null;
  h.account=null;assert.equal((await POST(request())).status,403);assert.equal((await get()).status,403);assert.equal(h.verifications,0);assert.equal(h.writes,0);
  h.bindingError=true;assert.equal((await POST(request())).status,503);assert.equal((await get()).status,503);h.bindingError=false;h.account=epoch;
  h.transaction={...transaction,accountToken:user};assert.equal((await POST(request())).status,403);assert.equal(h.writes,0);
  h.transaction=transaction;assert.equal((await POST(request())).status,200);assert.equal(h.writes,1);
  h.writeThrows=true;let retry=await POST(request());assert.equal(retry.status,503);assert.equal((await retry.json()).saved,undefined);h.writeThrows=false;
  h.writeError=true;retry=await POST(request());assert.equal(retry.status,503);assert.equal((await retry.json()).saved,undefined);h.writeError=false;
  assert.equal((await POST(request())).status,200);
  const priorWrites=h.writes;assert.equal((await POST(new Request('https://example.invalid/api/billing/transactions',{method:'POST',headers:{authorization:'Bearer synthetic extra'},body:'{}'}))).status,401);assert.equal(h.writes,priorWrites);

  h.rows=[{payload:{...transaction,accountToken:user}}];let response=await get();assert.equal((await response.json()).plan,'free');
  h.rows=[{payload:transaction}];response=await get();const body=await response.json();assert.equal(body.plan,'premium');assert.equal(body.purchaseAccountToken,epoch);assert.equal(body.salesEnabled,false);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(h.filters.slice(-2),[['user_id',user],['app_epoch_id',epoch]]);
  h.ledger=true;assert.equal((await POST(request())).status,200);assert.equal(h.persistedSigned,'synthetic');assert.equal(h.persistedStorage,'verified-ledger');
  h.ledgerState={plan:'premium',environment:'Sandbox',productId:transaction.productId,expiresAt:transaction.expiresAt};
  response=await get();assert.equal((await response.json()).plan,'premium');assert.deepEqual(h.readScope,['synthetic',user,epoch]);
  h.ledgerState={plan:'free',environment:'Production'};
  assert.equal((await (await get()).json()).tipSalesEnabled,undefined);
  h.tips=true;
  assert.deepEqual(await (await get()).json(),{plan:'free',environment:'Production',tipSalesEnabled:true,salesEnabled:false,purchaseAccountToken:epoch});
  h.ledgerReadError=true;response=await get();assert.equal(response.status,503);assert.equal((await response.json()).plan,undefined);
 }finally{delete globalThis.billingRouteHarness;}
});

test('review endpoint verifies only test tips from the current enrollment, with no plan or fallback',async()=>{
 const review=await load('app/api/billing/review-tips/route.ts');
 const tip={environment:'Sandbox',productId:'ouchi.tip.small',accountToken:epoch};
 const h=globalThis.billingRouteHarness={user,account:epoch,writes:0,bindings:0,verifications:0,transaction:tip,
  ledgerState:{environment:'Sandbox',plan:'premium',productId:'ouchi.premium.annual'}};
 const url='https://example.invalid/api/billing/review-tips',headers={authorization:'Bearer synthetic'};
 const read=()=>review.GET(new Request(url,{headers}));
 const send=(body={signedTransaction:'proof'})=>review.POST(new Request(url,{headers,method:'POST',body:JSON.stringify(body)}));
 try{
  assert.equal((await read()).status,503);assert.equal((await send()).status,503);
  assert.equal(h.bindings,0);
  h.review=true;
  assert.equal((await review.GET(new Request(url))).status,401);
  h.authError=true;assert.equal((await send()).status,401);h.authError=false;
  h.account=null;assert.equal((await send()).status,403);h.account=epoch;
  assert.equal(h.verifications,0);
  h.ledgerReadError=true;assert.equal((await read()).status,503);h.ledgerReadError=false;
  const response=await read();
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{environment:'Sandbox',plan:'free',salesEnabled:false,reviewTipsEnabled:true,purchaseAccountToken:epoch});
  assert.equal((await send({environment:'Production',signedTransaction:'proof'})).status,400);
  assert.equal(h.verifications,0);
  h.signatureError=true;assert.equal((await send()).status,400);h.signatureError=false;
  for(const patch of [{environment:'Production'},{environment:'Xcode'},{productId:'ouchi.premium.monthly'},
    {productId:'other'},{expiresAt:12345},{isUpgraded:true}]){
   h.transaction={...tip,...patch};assert.equal((await send()).status,400);
  }
  h.transaction={...tip,accountToken:user};assert.equal((await send()).status,403);
  assert.equal(h.writes,0);
  h.transaction=tip;h.writeError=true;assert.equal((await send()).status,503);h.writeError=false;
  for(const productId of ['ouchi.tip.small','ouchi.tip.medium','ouchi.tip.large']){
   h.transaction={...tip,productId};
   assert.deepEqual(await (await send()).json(),{environment:'Sandbox',saved:true,reviewTip:true});
   assert.equal(h.verifiedIn,'Sandbox');assert.equal(h.persistedStorage,'verified-ledger');
   assert.equal(h.persistedSigned,'proof');
  }
 }finally{delete globalThis.billingRouteHarness;}
});
