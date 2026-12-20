import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const policy=JSON.parse(readFileSync('app/_policies/ja.json','utf8'));
test('two complete policy documents use the verified public support identity',()=>{
  const support=readFileSync('app/support/page.tsx','utf8');
  for(const value of [policy.operator,policy.contact]) assert.ok(value && support.includes(value));
  for(const key of ['terms','privacy']){
    const doc=policy[key];
    assert.equal(new Set(doc.sections.map(s=>s[0])).size,doc.sections.length);
    assert.ok(doc.sections.every(s=>s.length>=2 && s.every(v=>v.trim())));
    assert.ok(readFileSync('app/'+key+'/page.tsx','utf8').includes('kind="'+key+'"'));
    for(const item of ['100MB','100件','5MB','書き出し','家族','退会','Apple']) assert.ok(JSON.stringify(doc).includes(item),item);
  }
});
test('no sale promise or implicit release date in the draft',()=>{
  assert.equal(policy.effective,null);
  const terms=JSON.stringify(policy.terms);
  for(const phrase of ['一回払い','自動更新','解約','復元','無料','消費型']) assert.ok(terms.includes(phrase));
  assert.doesNotMatch(terms,/\d円/);
  for(const phrase of ['品番','Supabase','Vercel','Resend','同意の撤回','バックアップ','共通ログイン','問い合わせ','米国']) assert.ok(JSON.stringify(policy.privacy).includes(phrase));
});
