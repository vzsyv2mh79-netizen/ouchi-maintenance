// This module receives only the review account's ordinary, authenticated RPCs.
// Never use admin credentials, team accounts, invites or real household data.
import {randomUUID} from 'node:crypto';

const productName='空気清浄機（サンプル）';
const names=['フィルターの確認','本体の拭き取り'];
const stop=()=>{ throw Error('Unexpected review state. Stop without overwriting or deleting any records.'); };
const uuid=v=>typeof v==='string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

export async function prepareReviewHousehold({load,hasSharing,add,complete},identity) {
  if (!uuid(identity?.id) || identity.role!=='authenticated' || !identity.confirmed ||
      !/^ouchi-review-[0-9a-f]{16}@example\.com$/.test(identity.email)) stop();
  const first=await load();
  const home=first.homes?.[0]?.id;
  const check=async view=>{
    if(!uuid(home) || view.homes?.length!==1 || view.homes[0].id!==home ||
      view.homes[0].role!=='owner' || await hasSharing(home) ||
      ![view.products,view.tasks,view.history].every(Array.isArray)) stop();
  };
  await check(first);
  let data=first;
  if (!data.products.length && !data.tasks.length && !data.history.length) {
    const product={id:randomUUID(),homeId:home,categoryId:'air-purifier',name:productName,
      maker:'',modelNumber:'',memo:'動作確認用の架空の製品です。周期はサンプルです。'};
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date());
    const tasks=names.map((name,i)=>({id:randomUUID(),productId:product.id,name,kind:i?'掃除':'点検',
      intervalDays:i?30:14,nextDueAt:today,sourceKind:'ユーザー設定'}));
    await add(product,tasks);
    data=await load();
    await check(data);
  }
  function validate(view) {
    const [product]=view.products;
    if(view.products.length!==1 || !uuid(product?.id) || product.homeId!==home ||
       product.name!==productName || product.categoryId!=='air-purifier' || product.maker!=='' ||
       product.modelNumber!=='' || product.memo!=='動作確認用の架空の製品です。周期はサンプルです。' ||
       product.purchaseDate || product.installedDate || view.tasks.length!==2) stop();
    const tasks=names.map(name=>view.tasks.find(t=>t.name===name));
    if(tasks.some((t,i)=>!uuid(t?.id) || t.productId!==product.id || t.sourceKind!=='ユーザー設定' ||
       t.kind!==(i?'掃除':'点検') || t.intervalDays!==(i?30:14) || t.sourceNote || t.sourceUrl || t.sourceFrequency) ||
       tasks[0].id===tasks[1].id || view.history.length>1 ||
       view.history.some(h=>h.productId!==product.id || h.taskId!==tasks[1].id || h.note)) stop();
    return tasks[1];
  }
  const target=validate(data);
  if(!data.history.length) {
    if(data.tasks.some(t=>t.lastCompletedAt)) stop();
    await complete(target.id);
    data=await load();
    await check(data);
  }
  const task=validate(data);
  if(data.history.length!==1 || task.id!==target.id || task.lastCompletedAt!==data.history[0].completedAt ||
     Date.parse(task.nextDueAt)-Date.parse(task.lastCompletedAt)!==30*86400000) stop();
  return {homes:1,products:1,tasks:2,history:1,shared:false};
}
