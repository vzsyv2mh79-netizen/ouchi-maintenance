// Run after the default Next.js build, without the local preview flag.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const file=path=>readFileSync('.next/server/app/'+path,'utf8');
const source=JSON.parse(readFileSync('app/_policies/ja.json','utf8'));
for (const name of ['privacy','terms']) {
  assert.equal(JSON.parse(file(name+'.meta')).status,404);
  for(const ext of ['.html','.rsc']){
    const rendered=file(name+ext);
    assert.ok(!rendered.includes('下書き'));
    for(const text of [source[name].lead,...source[name].sections.flatMap(section=>section.slice(1))])
      assert.ok(!rendered.includes(text),name+ext+' includes draft content');
  }
}
for(const ext of ['.html','.rsc']){
  const app=file('index'+ext);
  assert.ok(!app.includes('下書き'));
  assert.ok(app.replaceAll('\\"','"').includes('"showPolicies":false'));
  for(const name of ['terms','privacy']){
    for(const [,body] of source[name].sections) assert.ok(!app.includes(body));
  }
}
for(const name of ['support','about']) assert.doesNotMatch(file(name+'.html'), /href="\/(terms|privacy)"/);
assert.match(file('about.html'), /href="\/support"/);
console.log('Unreleased terms and privacy pages both return 404. No draft sections or public links.');
