// Opt-in, isolated PostgreSQL only. Run with the directory containing initdb and pg_ctl.
// Creates a new cluster, never connects to a supplied URL or running database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {seedHomeHandoffFullSchemaFixture} from './fixtures/home-handoff-full-schema.mjs';
import {owner,recipient,product,os,rs,oe,re} from './fixtures/home-handoff-identifiers.mjs';

test('independent homes competing for the final bytes cannot both commit',{skip:!process.env.OUCHI_TEST_PG_BIN},async t=>{
 const bin=resolve(process.env.OUCHI_TEST_PG_BIN);
 const root=mkdtempSync('/tmp/ouchi-upload-');
 const launch=(name,args)=>execFileSync(join(bin,name),['-D',join(root,'data'),...args],{
  env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},timeout:30000,encoding:'utf8'});
 const clients=[];
 let started=false;
 t.after(async()=>{
  await Promise.allSettled(clients.map(c=>c.end()));
  if(started)launch('pg_ctl',['-m','fast','-w','stop']);
  rmSync(root,{recursive:true,force:true});
 });
 launch('initdb',['-U','postgres','--auth-local=trust','--auth-host=reject','--no-locale','-E','UTF8']);
 launch('pg_ctl',['-l',join(root,'server.log'),'-o',`-k ${root} -p 5432 -c listen_addresses=`,'-w','start']);
 started=true;
 async function connect(){
  const c=new pg.Client({host:root,port:5432,user:'postgres',database:'postgres',ssl:false,statement_timeout:10000});
  await c.connect();
  clients.push(c);
  return c;
 }
 const a=await connect(),b=await connect(),observer=await connect();
 await seedHomeHandoffFullSchemaFixture({completeCatalog:true,databaseFactory:async()=>({
  query:(...args)=>a.query(...args),exec:sql=>a.query(sql)
 })});
 const home2=randomUUID(),product2=randomUUID(),first=randomUUID(),second=randomUUID();
 await observer.query('insert into public.homes(id,owner_id) values ($1,$2)',[home2,recipient]);
 await observer.query('insert into public.products(id,"homeId","categoryId",name) values ($1,$2,$3,$4)',[product2,home2,'air','Synthetic']);
 await observer.query('update maintenance_private.attachment_app_budget_policy set budget_bytes=8,writer_coverage_verified=true,enabled=true where id=1');
 await b.query('set role service_role');
 const reserve="select public.reserve_maintenance_upload_capacity($1,$2,$3,$4,$5,8,'image/png',repeat('a',64)) as id";
 await a.query('begin');
 try{
  assert.equal((await a.query(reserve,[owner,os,oe,product,first])).rows[0].id,first);
  const pending=b.query(reserve,[recipient,rs,re,product2,second]).catch(error=>error);
  let blocked=false;
  for(let i=0;i<100&&!blocked;i++){
   blocked=(await observer.query('select $1::int=any(pg_blocking_pids($2)) as blocked',[a.processID,b.processID])).rows[0].blocked;
   if(!blocked)await delay(20);
  }
  assert.ok(blocked,'second home must wait for the first reservation');
  await a.query('commit');
  assert.match((await pending).message,/budget exceeded/i);
 }finally{await a.query('rollback');}
 for(const [table,col] of [['product_attachments','id'],['attachment_capacity_claims','claim_id']]){
  assert.deepEqual((await observer.query(`select ${col} as id from maintenance_private.${table}`)).rows,[{id:first}]);
 }
});
