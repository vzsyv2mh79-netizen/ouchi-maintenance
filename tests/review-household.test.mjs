import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {other,owner,os} from './fixtures/home-handoff-identifiers.mjs';
import {prepareReviewHousehold} from '../scripts/review-household.mjs';

const identity={email:'ouchi-review-0123456789abcdef@example.com',id:other,role:'authenticated',confirmed:true};
test('rejects an ordinary customer, privileged or unconfirmed identity before any RPC',async()=>{
  for(const override of [{email:'ordinary@example.com'},{role:'service_role'},{confirmed:false}]){
    await assert.rejects(prepareReviewHousehold({}, {...identity,...override}),/Unexpected review state/);
  }
});
test('rejects memberships, invites or preexisting products without writing',async()=>{
  const home={id:randomUUID(),role:'owner'};
  for(const extra of [{homes:[home,home]},{homes:[{...home,role:'member'}]},{products:[{name:'Existing'}]},{shared:true}]){
    const load=async()=>({homes:[home],products:[],tasks:[],history:[],...extra});
    await assert.rejects(prepareReviewHousehold({load,hasSharing:async()=>!!extra.shared},identity),/Unexpected review state/);
  }
});
test('ordinary RLS, lost response, reload and isolation using the full migration catalog',async()=>{
  const db=await seedHomeHandoffFullSchemaFixture({completeCatalog:true,explicitEnrollment:false});
  try {
    const session=randomUUID();
    await db.exec('reset role');
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,other]);
    const login=async(sub,session_id)=>{
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub,session_id,role:'authenticated'})]);
      await db.exec('set role authenticated');
    };
    await login(other,session);
    const api={
      load:async()=> (await db.query('select public.load_household() as payload')).rows[0].payload,
      hasSharing:async id=>(await db.query('select exists(select 1 from public.home_members where "homeId"=$1) or exists(select 1 from public.home_invites where "homeId"=$1) as shared',[id])).rows[0].shared,
      add:async(p,t)=>db.query('select public.add_product_with_tasks($1::jsonb,$2::jsonb)',[JSON.stringify(p),JSON.stringify(t)]),
      complete:async id=>db.query('select public.complete_maintenance($1::uuid)',[id])
    };
    for(const step of ['add','complete']){
      await assert.rejects(prepareReviewHousehold({...api,[step]:async(...args)=>{await api[step](...args);throw Error('lost response');}},identity),/lost response/);
    }
    const expected={homes:1,products:1,tasks:2,history:1,shared:false};
    assert.deepEqual(await prepareReviewHousehold(api,identity),expected);
    const sample=await api.load();
    assert.deepEqual(await prepareReviewHousehold(api,identity),expected);
    assert.deepEqual(await api.load(),sample);
    await login(owner,os);
    const otherData=await api.load();
    assert.equal(otherData.products.length,1);
    assert.notEqual(otherData.products[0].id,sample.products[0].id);
    assert.equal(otherData.products[0].name,'Synthetic product');
    await login(other,session);
    assert.deepEqual(await api.load(),sample);
  } finally {await db.close();}
});
