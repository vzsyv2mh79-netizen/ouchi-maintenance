import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {owner,recipient,product,os,rs,oe,re} from './fixtures/home-handoff-identifiers.mjs';

test('ordinary uploads share one physical budget with family copies and keep exact retry scope',async t=>{
 const db=await seedHomeHandoffFullSchemaFixture({completeCatalog:true});
 t.after(()=>db.close());
 const id=randomUUID(),next=randomUUID(),attempt=randomUUID();
 const scalar=async(sql,args=[])=>(await db.query('select '+sql+' as result',args)).rows[0].result;
 const reserve=(overrides={},rpc='reserve_maintenance_upload_capacity')=>scalar(
  'public.'+rpc+'($1,$2,$3,$4,$5,$6,$7,$8)',
  Object.values({owner,os,oe,product,id,size:8,mime:'image/png',hash:'a'.repeat(64),...overrides}));
 const begin=(file=id,key=attempt)=>scalar('public.begin_maintenance_attachment_write($1,$2,$3,$4,$5)',[owner,os,oe,file,key]);
 const policy=async changes=>db.exec('reset role;update maintenance_private.attachment_app_budget_policy set '+changes+' where id=1;set role service_role');
 const rows=async table=>scalar('(select count(*)::int from maintenance_private.'+table+')');
 const copy=()=>scalar("maintenance_private.reserve_attachment_capacity($1,$2,1,'household-copy')",[randomUUID(),`households/${randomUUID()}/${randomUUID()}.pdf`]);

 for(const role of ['anon','authenticated']){
  await db.exec('reset role;set role '+role);
  await assert.rejects(reserve(),/permission denied/);
  await assert.rejects(begin(),/permission denied/);
 }
 await db.exec('reset role;set role service_role');
 await assert.rejects(reserve(),/budget unavailable/i);
 await policy('budget_bytes=9,writer_coverage_verified=true,enabled=false');
 await assert.rejects(reserve(),/budget unavailable/i);
 assert.equal(await rows('product_attachments'),0);
 assert.equal(await rows('attachment_capacity_claims'),0);
 await policy('enabled=true');
 await db.exec('begin isolation level repeatable read');
 await assert.rejects(reserve(),/snapshot required/);
 await db.exec('rollback');
 await assert.rejects(reserve({oe:re}),/Inactive enrollment/);
 await assert.rejects(reserve({size:5242881}),/Invalid attachment/);
 // Metadata-only callers cannot bypass physical admission.
 assert.equal(await reserve({},'reserve_maintenance_attachment'),id);
 await assert.rejects(begin(),/capacity unavailable/i);
 await copy();
 assert.equal(await reserve(),id);
 assert.equal(await reserve(),id);
 for(const changes of [{size:7},{hash:'b'.repeat(64)},{mime:'application/pdf'}]){
  await assert.rejects(reserve(changes),/Reservation conflict/);
 }
 const member={owner:recipient,os:rs,oe:re,id:next,size:1};
 await assert.rejects(reserve(member),/budget exceeded/i);
 await assert.rejects(copy(),/budget exceeded/i);
 assert.equal(await rows('product_attachments'),1);
 assert.equal(await rows('attachment_capacity_claims'),2);
 assert.equal(await scalar('(select object_path from maintenance_private.attachment_capacity_claims where claim_id=$1 and purpose=\'upload\' and size_bytes=8)',[id]),`${owner}/${oe}/${id}.png`);
 await policy('enabled=false');
 await assert.rejects(begin(),/capacity unavailable/i);
 assert.equal(await rows('attachment_write_attempts'),0);
 await policy('enabled=true');
 assert.deepEqual(await begin(),{attemptID:attempt,started:true,settled:false});
 assert.equal((await begin()).started,false);
 await assert.rejects(begin(id,randomUUID()),/Write attempt conflict/);
 assert.equal(await reserve(),id);
 await assert.rejects(reserve(member),/budget exceeded/i);
 await policy('budget_bytes=10');
 assert.equal(await reserve(member),next);
 assert.equal(await rows('attachment_capacity_claims'),3);
});
