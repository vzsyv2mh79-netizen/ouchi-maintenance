// Local operator utility. stdin is an object from a private credential store.
// Only the public app key and the ordinary review user's own session are used.
// Neither account creation nor credential distribution is supported here.
import {pathToFileURL} from 'node:url';
import {checkReviewAccess,prepareReviewHousehold} from './review-household.mjs';

const origin='https://hphifiqyypwyxkzfanod.supabase.co';
async function run(){
  if(process.argv.length!==3 || !['--check','--prepare'].includes(process.argv[2]) || process.stdin.isTTY) throw Error();
  let input='';
  for await(const chunk of process.stdin){ input+=chunk; if(input.length>8192) throw Error(); }
  await runReviewLogin(process.argv[2],JSON.parse(input),fetch);
}
export async function runReviewLogin(mode,credentials,transport){
  if(!['--check','--prepare'].includes(mode) || !credentials ||
     Object.keys(credentials).sort().join(',')!=='email,expectedUserID,password,publishableKey') throw Error();
  const {email,password,publishableKey,expectedUserID}=credentials;
  // Pin both sign-ins to the new Auth user ID recorded when provisioning.
  // Reusing a display address cannot implicitly transfer approval to another user.
  if(typeof expectedUserID!=='string' ||
     !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(expectedUserID) ||
     typeof email!=='string' || typeof publishableKey!=='string') throw Error();
  if(!/^ouchi-review-[a-f0-9]{16}@example\.com$/.test(email) || typeof password!=='string' ||
      password.length<20 || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) throw Error();
  const request=async(path,body,token)=>{
    const response=await transport(origin+path,{method:body===undefined?'GET':'POST',redirect:'error',
      signal:AbortSignal.timeout(20000),headers:{apikey:publishableKey,'Content-Type':'application/json',
        ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
    if(!response.ok) throw Error();
    const value=await response.text();
    return value?JSON.parse(value):null;
  };
  const verify=async(allowWrite)=>{
    const session=await request('/auth/v1/token?grant_type=password',{email,password});
    const token=session?.access_token;
    if(typeof token!=='string' || !token) throw Error();
    try {
      const user=await request('/auth/v1/user',undefined,token);
      if(session.user?.id!==expectedUserID || session.user?.email!==email ||
        user?.email!==email || user.id!==expectedUserID || user.is_anonymous || user.new_email ||
        (user.factors!=null && !Array.isArray(user.factors)) ||
        user.role!=='authenticated' || !user.email_confirmed_at || user.factors?.length) throw Error();
      const rpc=(name,body)=>request('/rest/v1/rpc/'+name,body,token);
      const hasSharing=async home=>{
        for(const table of ['home_members','home_invites']){
          const rows=await request('/rest/v1/'+table+'?homeId=eq.'+home+'&select=homeId&limit=1',undefined,token);
          if(!Array.isArray(rows)||rows.length) return true;
        }
        return false;
      };
      const identity={id:user.id,role:user.role,email,confirmed:true};
      const read=path=>request('/rest/v1/'+path,undefined,token);
      if(!allowWrite) {
        await checkReviewAccess({read,hasSharing},identity);
        return;
      }
      // load_household can create a default home. Only call it when provisioning
      // a fresh user or resuming that user's sole, private, default home.
      await checkReviewAccess({read,hasSharing},identity,{preflight:true});
      await prepareReviewHousehold({load:()=>rpc('load_household',{}),hasSharing,
        add:(product_data,task_data)=>rpc('add_product_with_tasks',{product_data,task_data}),
        complete:task_id=>rpc('complete_maintenance',{task_id})},identity);
    } finally {
      await request('/auth/v1/logout?scope=local',{},token);
    }
  };
  if(mode==='--prepare') await verify(true);
  await verify(false);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) run().then(()=>console.log('Review login and private sample verified. Local session signed out.'))
 .catch(()=>{console.error('Review check stopped. Check the dedicated account, access and sample state before retrying.');process.exitCode=1;});
