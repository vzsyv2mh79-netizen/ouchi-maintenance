import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const uri=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const compile=file=>ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const catalog=uri(compile('lib/product-lookup.ts'));
const official=uri(compile('lib/official-lookup.ts').replace('"./product-lookup"',JSON.stringify(catalog)));
const replies=uri(compile('lib/lookup-json.ts').replace('"next/server"',JSON.stringify(uri('export const NextResponse=Response;'))));
const {catalog:products,normalizeModel}=await import(catalog);
const {GET,POST}=await import(uri(compile('app/api/product-lookup/route.ts')
 .replace('"@/lib/product-lookup"',JSON.stringify(catalog))
 .replace('"@/lib/official-lookup"',JSON.stringify(official))
 .replace('"@/lib/lookup-json"',JSON.stringify(replies))));
const {lookupRequest,manualRequest}=await import(uri(compile('lib/lookup-request.ts')
 .replace('"./product-lookup"',JSON.stringify(catalog))
 .replace('"./manual-evidence"',JSON.stringify(uri(compile('lib/manual-evidence.ts'))))));
const origin='https://example.invalid/api/product-lookup';
const post=(body,headers={},path=origin)=>POST(new Request(path,{method:'POST',body,headers:{'content-type':'application/json',...headers}}));
const check=(r,status)=>{
 assert.equal(r.status,status);
 assert.equal(r.headers.get('cache-control'),'private, no-store');
};

test('web client sends only the selected lookup body, without cookies, referrers, redirect or query',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(path,opts)=>{calls.push([path,opts]);return new Response();});
 const url='https://jp.sharp/support/air_purifier/doc/kirx75.pdf';
 await lookupRequest(' ｋｉーｒｘ７５ ');
 await manualRequest('KI-RX75',url+'#page=2',true);
 assert.throws(()=>manualRequest('KI-RX75',url,false));
 assert.throws(()=>manualRequest('KI-RX75',url+'?unrelated=data',true));
 assert.throws(()=>lookupRequest('person@example.invalid'));
 assert.deepEqual(calls.map(([path])=>path),['/api/product-lookup','/api/manual-suggestions']);
 assert.deepEqual(calls.map(([,o])=>JSON.parse(o.body)),[{model:'KI-RX75'},{model:'KI-RX75',url,manualConsentConfirmed:true}]);
 for(const [,opts] of calls){
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.referrerPolicy,'no-referrer');
  assert.equal(opts.method,'POST');
  assert.equal(opts.cache,'no-store');
  assert.deepEqual(opts.headers,{'Content-Type':'application/json','Cache-Control':'no-store'});
 }
});

test('new POST and legacy GET return the same verified candidate without contacting another service',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>{throw Error();});
 const result=await post(JSON.stringify({model:' ｋｉーｒｘ７５ '}));
 const previous=await GET(new Request(origin+'?model=KI-RX75'));
 check(result,200);check(previous,200);
 const row=await result.json();
 assert.equal(row.candidates[0].modelNumber,'KI-RX75');
 assert.deepEqual(row,await previous.json());
 const missing=await post('{"model":"ZZ-TEST"}');
 check(missing,200);assert.deepEqual(await missing.json(),{candidates:[]});
 assert.equal(fetch.mock.callCount(),0);
});

test('invalid, oversized, mixed-scope and non-JSON requests are rejected before manufacturer lookup',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>{throw Error();});
 const valid='{"model":"AN901ZZZ-W"}';
 for(const body of [null,'','[]','{"model":1}','{"model":"ABC","email":"invalid"}','{','{"model":"a@b"}',valid+' '.repeat(512)]){
  check(await post(body),400);
 }
 check(await post(valid,{'content-type':'text/plain'}),400);
 check(await post(valid,{'content-length':'9000'}),400);
 check(await post(valid,{},origin+'?model=KI-RX75'),400);
 let cancelled=false;
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(300));c.enqueue(new Uint8Array(250));},cancel(){cancelled=true;}});
 check(await POST(new Request(origin,{method:'POST',headers:{'content-type':'application/json'},body:stream,duplex:'half'})),400);
 assert.ok(cancelled);
 assert.equal(fetch.mock.callCount(),0);
});

test('manufacturer requests containing model numbers are uncached and receive no account headers',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push([url,options]);return new Response(null,{status:404});});
 for(const model of ['AN901ZZZ-W','F-V999ZZZ','KI-Z9999']){
  const r=await post(JSON.stringify({model}),{'authorization':'synthetic','cookie':'sample=1'});
  check(r,200);
  assert.deepEqual(await r.json(),{candidates:[]});
 }
 assert.equal(calls.length,3);
 for(const [i,[url,options]] of calls.entries()){
  assert.equal(options.redirect,'error');
  assert.equal(options.headers,undefined);
  assert.equal(new URL(url).hostname,['www.free.dtnet.daikin.co.jp','panasonic.jp','jp.sharp'][i]);
  if(i===2){assert.ok(!url.includes('KI-Z9999'));assert.equal(options.next.revalidate,86400);}
  else{assert.equal(options.cache,'no-store');assert.equal(options.next,undefined);}
 }
});

test('every catalog row including full-width color suffixes survives web, POST and legacy GET without model substitution',async t=>{
 const requests=[];
 t.mock.method(globalThis,'fetch',async (path,options)=>{
  assert.equal(path,'/api/product-lookup');
  requests.push(JSON.parse(options.body).model);
  return POST(new Request(origin,options));
 });
 for(const model of new Set(products.map(x=>normalizeModel(x.modelNumber)))){
  const expected=products.filter(p=>normalizeModel(p.modelNumber)===model);
  const r=await lookupRequest(model.replace('(','（').replace(')','）'));
  assert.equal(requests.at(-1),model);
  check(r,200);
  assert.deepEqual((await r.json()).candidates,expected);
  const previous=await GET(new Request(origin+'?model='+encodeURIComponent(model)));
  assert.deepEqual((await previous.json()).candidates,expected);
 }
 const miss=await lookupRequest('KI-RX75(Z)');
 assert.deepEqual((await miss.json()).candidates,[]);
 for(const bad of ['ADW-L40B(','ADW-L40B(W)(H)','ADW-L40B( )','ADW-L40B(W)Z','ADW-L40B(ZZ)','A'.repeat(78)+'(W)']){
  assert.throws(()=>lookupRequest(bad));
  check(await post(JSON.stringify({model:bad})),400);
 }
});
