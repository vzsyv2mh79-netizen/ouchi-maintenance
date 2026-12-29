// Read-only confirmation after publication. No input URL, credentials or redirects.
import {effectiveOnBuild} from '../app/_policies/availability.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const origin='https://ouchi-maintenance.vercel.app';
const pages=['terms','privacy','support'];
const normalize=s=>s.replace(/\s+/gu,' ').trim();
const strip=s=>normalize(s.replace(/<[^>]*>/gu,' ').replace(/&amp;/gu,'&').replace(/&quot;/gu,'"').replace(/&#x27;/gu,"'"));
export async function verifyPublished(policy,read=fetch,now=new Date()){
  const date=policy.effective;
  const valid=effectiveOnBuild(policy,now);
  const issues=valid?[]:['effective date missing, invalid, future or before revision'];
  for(const page of pages){
    try{
      const res=await read(origin+'/'+page,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(res.status!==200 || res.redirected || !/^text\/html(?:;|$)/i.test(res.headers.get('content-type')||'')){
        issues.push(page+': expected direct HTML 200, got '+res.status);
        continue;
      }
      const html=(await res.text()).replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<!--[\s\S]*?-->/gu,'');
      const main=html.match(/<main\b[^>]*>[\s\S]*?<\/main>/iu)?.[0]||'';
      const body=strip(main);
      const required=[policy.operator,policy.contact];
      const links=['mailto:'+policy.contact];
      if(page==='support'){
        required.push('使い方・問い合わせ','登録状態を確認','退会の依頼・状況確認','保存した退会依頼の状況','未完了の取引を再確認');
        links.push('/terms','/privacy','#registration','#withdrawal','#purchases','#contact');
      }else{
        const doc=policy[page];
        required.push(doc.title,doc.lead,...doc.sections.flat());
        if(valid) required.push('施行日 '+date);
        links.push(page==='terms'?'/privacy':'/terms','/support');
      }
      if(!body || /下書き|未施行|公開準備中/u.test(body) || required.some(x=>!body.includes(normalize(x))))
        issues.push(page+': public copy or contact does not match');
      const anchors=new Set(Array.from(main.matchAll(/<a\b[^>]*?\shref="([^"]+)"/giu),m=>m[1]));
      links.push('https://reportaproblem.apple.com/');
      if(page==='terms') links.push('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/');
      const targets=new Set(Array.from(main.matchAll(/<[a-z][^>]*?\sid="([^"]+)"/giu),m=>m[1]));
      if([...anchors].some(href=>href.startsWith('#')&&!targets.has(href.slice(1))))
        issues.push(page+': broken section link');
      if(links.some(href=>!anchors.has(href))) issues.push(page+': missing links');
    }catch{issues.push(page+': request failed, redirected or timed out');}
  }
  return issues;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const policy=JSON.parse(readFileSync(new URL('../app/_policies/ja.json',import.meta.url),'utf8'));
  const issues=await verifyPublished(policy);
  console.log(JSON.stringify({publicTextAndLinksMatch:issues.length===0,issues,scope:'anonymous HTML only'}));
  if(issues.length) process.exitCode=1;
}
