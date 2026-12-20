// Read-only confirmation after publication. No input URL, credentials or redirects.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const origin='https://ouchi-maintenance.vercel.app';
const pages=['terms','privacy','support'];
const normalize=s=>s.replace(/\s+/gu,' ').trim();
const strip=s=>normalize(s.replace(/<[^>]*>/gu,' ').replace(/&amp;/gu,'&').replace(/&quot;/gu,'"').replace(/&#x27;/gu,"'"));
export async function verifyPublished(policy,read=fetch,now=new Date()){
  const date=policy.effective;
  const day=new Date(date+'T00:00:00.000Z');
  const today=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
  const valid=typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(+day) && day.toISOString().slice(0,10)===date && date>=policy.revision && date<=today;
  const issues=valid?[]:['effective date missing, invalid, future or before revision'];
  for(const page of pages){
    try{
      const res=await read(origin+'/'+page,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(res.status!==200 || res.redirected || !/^text\/html(?:;|$)/i.test(res.headers.get('content-type')||'')){
        issues.push(page+': expected direct HTML 200, got '+res.status);
        continue;
      }
      const html=(await res.text()).replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<!--[\s\S]*?-->/gu,'');
      const main=html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/iu)?.[1]||'';
      const body=strip(main);
      const required=[policy.operator,policy.contact];
      const links=['mailto:'+policy.contact];
      if(page==='support'){
        required.push('使い方・問い合わせ');
        links.push('/terms','/privacy');
      }else{
        const doc=policy[page];
        required.push(doc.title,doc.lead,...doc.sections.flat());
        if(valid) required.push('施行日 '+date);
        links.push(page==='terms'?'/privacy':'/terms','/support');
      }
      if(!body || /下書き|未施行|公開準備中/u.test(body) || required.some(x=>!body.includes(normalize(x))))
        issues.push(page+': public copy or contact does not match');
      const anchors=new Set(Array.from(main.matchAll(/<a\b[^>]*?\shref="([^"]+)"/giu),m=>m[1]));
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
