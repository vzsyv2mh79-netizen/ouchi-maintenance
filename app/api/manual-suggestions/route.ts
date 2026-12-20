import { lookupBody, lookupReply } from "@/lib/lookup-json";
import {normalizeModel} from "@/lib/product-lookup";
import {officialManualUrl} from "@/lib/manual-evidence";
import {inspectManual} from "@/lib/manual-pdf";
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(request:Request) {
  let model:string,url:string;
  try {
    const body=await lookupBody(request, 4096);
    if(typeof body.model!=='string'||typeof body.url!=='string'||Object.keys(body).some(k=>!['model','url','manualConsentConfirmed'].includes(k)))throw new Error();
    model=normalizeModel(body.model);url=officialManualUrl(body.url);
    if(!/^[A-Z0-9][A-Z0-9-]{1,79}$/.test(model))throw new Error();
    if(body.manualConsentConfirmed!==true)return lookupReply({error:'メーカーの説明書利用条件を確認し、同意したことを確認してから読み取ってください。'},{status:400});
  } catch { return lookupReply({error:'品番と対応するメーカー公式PDFのURLを確認してください。'},{status:400}); }
  try {
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),cache:"no-store"});
    if(!response.ok)throw new Error();const reader=response.body?.getReader();if(!reader)throw new Error();
    const chunks:Uint8Array[]=[];let size=0;
    try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>10_000_000)throw new Error();chunks.push(value);}}finally{await reader.cancel();}
    const bytes=new Uint8Array(Buffer.concat(chunks));if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw new Error();
    const result=await inspectManual(bytes,model,url);
    return lookupReply({...result,manualUrl:url});
  } catch (error) {
    // Upstream/parser errors may include request URLs or extracted PDF text.
    // Keep operational logs independent of the submitted document and error body.
    console.error("Manual inspection failed");
    if(error instanceof Error && (error.name==='TimeoutError'||error.name==='AbortError')) {
      return lookupReply({error:'メーカー公式サイトから説明書を取得するのに時間がかかっています。しばらくしてから、もう一度お試しください。'},{status:504});
    }
    return lookupReply({error:'説明書を確認できませんでした。品番が一致する文字付きPDF（10MB・100ページ以内）か確認してください。'},{status:422});
  }
}
