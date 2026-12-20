// Save a portable, script-free reviewer copy of each locally rendered page.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const destination=process.argv[2];
assert.ok(destination);
mkdirSync(destination,{recursive:true});
for(const kind of ['terms','privacy']){
  const page=readFileSync('.next/server/app/'+kind+'.html','utf8');
  const main=page.match(/<main\b[^>]*>[\s\S]*?<\/main>/)?.[0];
  assert.ok(main?.includes('下書き · ') && !main.includes('<script'));
  const css=Array.from(page.matchAll(/href="\/_next\/(static\/css\/[a-z0-9]+\.css)"/g),m=>readFileSync('.next/'+m[1],'utf8')).join('\n');
  assert.ok(css.includes('scroll-margin-top'));
  const body=main.replaceAll(/href="\/(terms|privacy)"/g,'href="$1.html"')
    .replaceAll(/href="\/(support)?"/g,'href="https://ouchi-maintenance.vercel.app/$1"');
  for (const [,id] of body.matchAll(/href="#([^"]+)"/g)) assert.ok(body.includes('id="'+id+'"'));
  const title=page.match(/<title>([^<]+)<\/title>/)[1];
  writeFileSync(join(destination,kind+'.html'),'<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+'</title><style>'+css+'\nhtml{background:#f5f6f8;color-scheme:light}@media(prefers-color-scheme:dark){html:root{--bg:#14171b;--surface:#22272e;--ink:#f2f5f8;--line:#424952;background:var(--bg);color-scheme:dark}}</style></head><body>'+body+'</body></html>');
}
