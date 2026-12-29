import test from 'node:test';
import {availability} from '../app/_policies/availability.mjs';
import { verifyPublished } from '../scripts/verify-public-policies.mjs';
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
    for(const item of ['無料','品番','書き出し','家族','退会','Apple','表示名','通知']) assert.ok(JSON.stringify(doc).includes(item),item);
  }
});
test('no sale promise or implicit release date in the draft',()=>{
  assert.equal(policy.effective,null);
  const terms=JSON.stringify(policy.terms);
  for(const phrase of ['無料','10分以内','本人','期限','製品','取り消せます']) assert.ok(terms.includes(phrase));
  assert.doesNotMatch(terms,/\d円/);
  for(const phrase of ['品番','Supabase','Vercel','Resend','同意の撤回','バックアップ','共通ログイン','問い合わせ','米国']) assert.ok(JSON.stringify(policy.privacy).includes(phrase));
});


test('anonymous release check compares all policy paragraphs and navigation without following redirects',async()=>{
  const candidate={...policy,effective:policy.revision};
  const time=new Date(policy.revision+'T00:00:00Z');
  const yesterday=new Date(time.getTime()-10*3600000);
  const urls=[];
  function reader(transform=x=>x){
    return async (url,options)=>{
      const name=url.split('/').pop();
      urls.push(url);
      assert.equal(options.redirect,'error');
      assert.equal(options.credentials,'omit');
      const doc=candidate[name];
      const help=['使い方・問い合わせ','登録状態を確認','退会の依頼・状況確認','保存した退会依頼の状況','未完了の取引を再確認'];
      const words=doc?[doc.title,'施行日　'+candidate.effective,doc.lead,...doc.sections.flat()]:help;
      const ids=doc?[]:['registration','withdrawal','purchases','contact'];
      const sections=ids.map(id=>'<section id="'+id+'"></section>').join('');
      const links=['/terms','/privacy','/support','mailto:'+candidate.contact,...ids.map(id=>'#'+id),
        'https://reportaproblem.apple.com/','https://www.apple.com/legal/internet-services/itunes/dev/stdeula/'].map(v=>'<a href="'+v+'">link</a>').join('');
      const html='<main id="top"><a href="#top">top</a>'+words.map(w=>'<p>'+w+'</p>').join('')+links+sections+candidate.operator+' '+candidate.contact+'</main>';
      return new Response(transform(html),{headers:{'content-type':'text/html; charset=utf-8'}});
    };
  }
  assert.deepEqual(await verifyPublished(candidate,reader(),time),[]);
  assert.deepEqual(urls,['terms','privacy','support'].map(x=>'https://ouchi-maintenance.vercel.app/'+x));
  for(const mutate of [s=>s.replace(candidate.terms.sections[0][1],'<script>'+candidate.terms.sections[0][1]+'</script>'),
    s=>s.replace('/privacy','/login'),s=>s.replace('>top</a>','>下書き</a>'),s=>s.replace('id="top"','id="old"'),s=>s.replace(candidate.operator,''),
    s=>s.replace('施行日','準備中'),s=>s.replace('id="withdrawal"','id="old"'),
    s=>s.replace('未完了の取引を再確認','再購入'),s=>s.replace('https://reportaproblem.apple.com/','/'),
    s=>s.replace('stdeula/','other/')]) assert.ok((await verifyPublished(candidate,reader(mutate),time)).length);
  assert.ok((await verifyPublished(candidate,reader(),yesterday)).length);
  for(const effective of [null,'2026-02-31','unapproved']) assert.ok((await verifyPublished({...candidate,effective},reader(),time)).length);
  for(const read of [async()=>new Response('',{status:404}),async()=>new Response('Sign in'),async()=>{throw Error();}])
    assert.equal((await verifyPublished(candidate,read,time)).length,3);
});

test('free launch avoids inactive offers and distinguishes local images from submitted models',()=>{
  assert.doesNotMatch(JSON.stringify(policy),/月額|年額|[0-9]円|100MB|100件|5MB|有料アカウント|アップロード/);
  const text = JSON.stringify(policy.privacy);
  for(const phrase of ['カメラ','端末内で文字','映像を保存・送信しません','オンライン検索を使う場合は、品番をおうちメンテのサーバーに送ります','利用者ID','表示名と時刻は含めません','本人の退出','通知の再開日']) {
    assert.ok(text.includes(phrase),phrase);
  }
});

test('privacy distinguishes local matches, online lookups, previous builds and optional external search',()=>{
  const text=policy.privacy.sections.find(([title])=>title==='品番検索と公式サイト').join('');
  for(const phrase of ['端末内の一覧','オンライン検索','旧版','公式PDF','利用条件への同意','リンクを開いた場合','Googleに送られます']) assert.ok(text.includes(phrase));
});

test('closing registration and device-local proof of progress are distinct',()=>{
  const terms=policy.terms.sections.find(([title])=>title==='退会と記録の取り扱い').join('');
  const local=policy.privacy.sections.find(([title])=>title==='端末に残るもの').join('');
  for (const phrase of ['申請前','処理期間','受付と削除の完了は別','保存した依頼','完了したとは限りません']) assert.ok(terms.includes(phrase),phrase);
  for (const phrase of ['依頼番号','処理の開始','ログアウト後も','完了したことを示すものではありません']) assert.ok(local.includes(phrase),phrase);
});

test('the same publication date controls the pages and account links at midnight in Japan',()=>{
  const at=new Date('2026-12-19T15:00:00.000Z');
  const draft={revision:'2026-12-20',effective:null};
  const local={OUCHI_LOCAL_POLICY_PREVIEW:'1'};
  for(const effective of [null, '', true, 'pending', '2026-02-31','2026-12-19','2026-12-21','2026-12-20 ']){
    const candidate={...draft,effective};
    for(const env of [{},{...local,VERCEL:'1'}])
      assert.deepEqual(availability(candidate,env,at),{published:false,visible:false});
  }
  assert.deepEqual(availability(draft,local,at),{published:false,visible:true});
  const ready={...draft,effective:'2026-12-20'};
  assert.deepEqual(availability(ready,{},new Date(+at-1)),{published:false,visible:false});
  assert.deepEqual(availability(ready,{VERCEL:'1'},at),{published:true,visible:true});
  assert.equal(availability({...ready,revision:'2026-02-31'}, {},at).visible,false);
});

test('current Web erasure, future retirement and optional features are not conflated',()=>{
  for(const doc of [policy.terms,policy.privacy]){
    const section=title=>doc.sections.find(s=>s[0]===title).join('');
    const limit=section('現在の提供範囲');
    for(const phrase of ['有料プラン','応援チップ','写真・保証書','退会申請','提供していません']) assert.ok(limit.includes(phrase));
    const erasure=section('Web版のクラウド記録の削除');
    for(const phrase of ['一括削除はできません','退出した住まい','退会ではありません','共通ログインと端末内の記録は残ります']) assert.ok(erasure.includes(phrase));
  }
});

test('free launch describes only optional consumable support and transaction processing',()=>{
  const support=readFileSync('app/support/page.tsx','utf8');
  const layout=readFileSync('app/_policies/policy.tsx','utf8');
  assert.doesNotMatch(support+layout,/定期購入|subscriptions/);
  assert.ok(layout.includes('https://reportaproblem.apple.com/'));
  assert.ok(support.includes('未完了の取引を再確認') && support.includes('https://reportaproblem.apple.com/'));
  const terms=JSON.stringify(policy.terms),privacy=JSON.stringify(policy.privacy);
  for(const phrase of ['任意の応援チップ','消費型の一回払い','自動更新はありません','使える機能は変わりません','再購入せず','Appleの購入画面','返金']) assert.ok(terms.includes(phrase));
  for(const phrase of ['署名付き取引情報','利用登録の識別子','重複処理','カード番号を取得しません','退会時']) assert.ok(privacy.includes(phrase));
  assert.doesNotMatch(JSON.stringify(policy),/応援チップ、写真|応援チップは提供していません/);
});

test('public help uses the actual iPhone settings labels and keeps Web erasure separate',()=>{
  const support=readFileSync('app/support/page.tsx','utf8');
  const ios=['NativeRootView','AccountClosureReviewView'].map(name=>
    readFileSync('ios/OuchiMaintenance/'+name+'.swift','utf8')).join('\n');
  for(const label of ['クラウド登録の確認へ','おうちメンテへの登録','登録状態を確認','記録を読み込み直す',
    '無料で登録する','退会の依頼・状況確認','保存した退会依頼の状況','この依頼を確認','未完了の取引を再確認']){
    assert.ok(ios.includes('"'+label+'"') && support.includes('「'+label+'」'),label);
  }
  assert.ok(support.includes('メールでの連絡や家族の承認は不要'));
  assert.ok(support.includes('一括削除は<a href="#withdrawal">退会</a>とは別'));
  const ids=[...support.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const [,id] of support.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id),id);
});

test('first iPhone release keeps label entry local and Web suggestions available',()=>{
  const native = ['ios/OuchiCore/ProductLookup.swift','ios/OuchiCore/ManualLookup.swift',
    'ios/OuchiMaintenance/NativeRootView.swift','ios/OuchiMaintenance/LabelScanner.swift']
    .map(file=>readFileSync(file,'utf8')).join('\n');
  assert.doesNotMatch(native,/api\/(?:product-lookup|manual-suggestions)|候補を探す|説明書から候補を読み取る/);
  for (const label of ['カメラで品番を読む','お手入れ項目を追加','ProductLookup.scannedModels','hasSavedReference']) assert.ok(native.includes(label));
  const privacy = policy.privacy.sections.find(([name])=>name==='品番検索と公式サイト').join('');
  assert.ok(privacy.includes('iPhone版は、品番の検索や説明書の取得のために外部へ問い合わせません'));
  assert.ok(privacy.includes('Web版でオンライン検索'));
  assert.ok(privacy.includes('クラウドに保存すると品番も登録'));
  for(const route of ['product-lookup','manual-suggestions']){
    assert.match(readFileSync('app/api/'+route+'/route.ts','utf8'),/\bPOST\b/);
  }
});
