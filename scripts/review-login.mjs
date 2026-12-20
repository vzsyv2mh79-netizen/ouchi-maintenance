// Local operator utility. stdin is an object from a private credential store.
// Only the public app key and the ordinary review user's own session are used.
// Neither account creation nor credential distribution is supported here.
import {prepareReviewHousehold} from './review-household.mjs';

const origin='https://hphifiqyypwyxkzfanod.supabase.co';
async function run(){
  if(process.argv.length!==3 || !['--check','--prepare'].includes(process.argv[2]) || process.stdin.isTTY) throw Error();
  let input='';
  for await(const chunk of process.stdin){ input+=chunk; if(input.length>8192) throw Error(); }
  const {email,password,publishableKey}=JSON.parse(input);
  if(!/^ouchi-review-[a-f0-9]{16}@example\.com$/.test(email) || typeof password!=='string' ||
      password.length<20 || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) throw Error();
  const request=async(path,body,token)=>{
    const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',redirect:'error',
      signal:AbortSignal.timeout(20000),headers:{apikey:publishableKey,'Content-Type':'application/json',
        ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
    if(!response.ok) throw Error();
    const value=await response.text();
    return value?JSON.parse(value):null;
  };
  const verify=async(allowWrite)=>{
    const session=await request('/auth/v1/token?grant_type=password',{email,password});
    const token=session?.access_token;
    if(!token) throw Error();
    try {
      const user=await request('/auth/v1/user',undefined,token);
      if(user?.email!==email || !user.id || user.id!==session.user?.id ||
        user.role!=='authenticated' || !user.email_confirmed_at || user.factors?.length) throw Error();
      const rpc=(name,body)=>request('/rest/v1/rpc/'+name,body,token);
      const hasSharing=async home=>{
        for(const table of ['home_members','home_invites']){
          const rows=await request('/rest/v1/'+table+'?homeId=eq.'+home+'&select=homeId&limit=1',undefined,token);
          if(!Array.isArray(rows)||rows.length) return true;
        }
        return false;
      };
      const refuse=()=>{throw Error();};
      // load_household creates the default owned home on a user's first load.
      if(!allowWrite){
        const owned=await request('/rest/v1/homes?select=id&limit=2',undefined,token);
        if(!Array.isArray(owned)||owned.length!==1) throw Error();
      }
      await prepareReviewHousehold({load:()=>rpc('load_household',{}),hasSharing,
        add:allowWrite?(product_data,task_data)=>rpc('add_product_with_tasks',{product_data,task_data}):refuse,
        complete:allowWrite?task_id=>rpc('complete_maintenance',{task_id}):refuse},
        {id:user.id,role:user.role,email,confirmed:true});
    } finally {
      await request('/auth/v1/logout?scope=local',{},token);
    }
  };
  if(process.argv[2]==='--prepare') await verify(true);
  await verify(false);
}
run().then(()=>console.log('Review login and private sample verified. Local session signed out.'))
 .catch(()=>{console.error('Review check stopped. Check the dedicated account, access and sample state before retrying.');process.exitCode=1;});
