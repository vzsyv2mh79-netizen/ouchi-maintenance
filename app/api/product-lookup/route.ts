import { lookupBody, lookupReply } from "@/lib/lookup-json";
import { lookupModel, normalizeModel } from "@/lib/product-lookup";
import { parseSharpIndex, SHARP_INDEX_URL, panasonicSupportUrl, parsePanasonicSupport, daikinSupportUrl, parseDaikinSupport } from "@/lib/official-lookup";
// Keep installed builds working while the clients move to POST. Never retry a POST as GET.
export async function GET(request: Request) {
  return candidates(new URL(request.url).searchParams.get('model') ?? '');
}
export async function POST(request: Request) {
  let input: string;
  try {
    const body = await lookupBody(request, 512);
    if (typeof body.model !== 'string' || Object.keys(body).length !== 1) throw new Error();
    input = body.model;
  } catch {
    return lookupReply({error:'品番を確認してください。'}, {status:400});
  }
  return candidates(input);
}
async function candidates(input: string) {
  const model = normalizeModel(input);
  // A literal color suffix such as (W) participates in exact catalog matching.
  // Only the existing simple model grammar may reach manufacturer searches.
  if (model.length>80 || !/^[A-Z0-9][A-Z0-9-]+(?:\([A-Z0-9]\))?$/.test(model)) return lookupReply({error:'品番を確認してください。'}, {status:400});
  const curated = lookupModel(model);
  if (curated.length) return lookupReply({candidates:curated});
  if (model.includes("(")) return lookupReply({candidates:[]});
  const panasonicUrl=panasonicSupportUrl(model),daikinUrl=daikinSupportUrl(model);
  if (!panasonicUrl&&!daikinUrl&&!/^(KI|KC|FU|FP)-/.test(model)) return lookupReply({candidates:[]});
  try {
    // Fixed official endpoint: user-supplied URLs cannot reach internal services.
    const result = await fetch(panasonicUrl??daikinUrl??SHARP_INDEX_URL, {redirect:'error',signal:AbortSignal.timeout(8000),...(panasonicUrl || daikinUrl ? {cache:'no-store' as const} : {next:{revalidate:86400}})});
    if(result.status===404)return lookupReply({candidates:[]});
    if (!result.ok) throw new Error('Official source unavailable');
    const reader = result.body?.getReader();
    if (!reader) throw new Error('Missing source');
    let bytes=0;const chunks:Uint8Array[]=[];
    try { while (true) { const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>2_000_000)throw new Error('Source too large');chunks.push(value); } } finally { await reader.cancel(); }
    const source=new TextDecoder().decode(Buffer.concat(chunks));
    return lookupReply({candidates:panasonicUrl?parsePanasonicSupport(source,model):daikinUrl?parseDaikinSupport(source,model):parseSharpIndex(source,model)});
  } catch { return lookupReply({error:'メーカー公式の一覧を取得できませんでした。時間を置いて再度お試しください。'}, {status:502}); }
}
