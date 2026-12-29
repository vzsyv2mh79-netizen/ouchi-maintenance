import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import pg from 'pg';
import {owner,recipient,os,rs,oe,re} from './home-handoff-identifiers.mjs';
import {randomUUID} from 'node:crypto';
import {createAccountContentReviewPorts} from '../../lib/closure-account-content-review.mjs';
import {createReviewedRetirement} from '../../lib/reviewed-retirement.mjs';

// Only for the disposable full migration set with synthetic accounts.
export async function prepareCareRetirement(db,user,session,epoch,{beforeRetirementCommit}={}){
  const local=db instanceof pg.Client && db.host===process.env.FREE_TEST_SOCKET
    && /^\/private\/tmp\/(?:free-care-[A-Za-z0-9_-]+|ouchi-scoped-pg-[A-Za-z0-9_-]+\/s)$/.test(db.host)
    && db.database==='postgres' && db.user==='ouchi_fixture' && db.port===5432;
  assert.ok(local || (db instanceof PGlite && (!db.dataDir || db.dataDir==='memory://')),
    'Expected a disposable care database');
  assert.ok((user===owner && session===os && epoch===oe) ||
    (user===recipient && session===rs && epoch===re),'Expected a synthetic care identity');
  const reset=()=>db.exec("reset role;reset request.jwt.claims");
  const rows=async(sql,args)=>(await db.query(sql,args)).rows;
  await reset();
  await db.exec(`update maintenance_private.account_closure_review_policy set enabled=true;
    insert into maintenance_private.closure_operator_principals values(session_user,true);
    update maintenance_private.reviewed_retirement_policy set enabled=true,writer_coverage_verified=true;
    set role service_role;`);
  const [{receipt}]=await rows('select public.request_maintenance_closure_review($1,$2,$3,$4) receipt',[user,session,epoch,randomUUID()]);
  assert.equal(receipt.state,'review_required');
  await reset();
  let retiring=false;
  const connect=async()=>({
    abort(){},async close(){},
    async query(sql,args) {
      if(retiring&&sql==='COMMIT'&&beforeRetirementCommit)await beforeRetirementCommit();
      const result=await db.query(sql,args);
      if(sql==='BEGIN'||sql==='BEGIN READ ONLY')await db.exec('set local role ouchi_closure_operator');
      return result;
    }
  });
  const signal=new AbortController().signal;
  const scope={planID:randomUUID(),reviewRequestID:receipt.reviewRequestID,userID:user,epochID:epoch};
  const {coverage}=createAccountContentReviewPorts({connect,readFileBytes:async()=>assert.fail("no attachments")});
  await coverage.capture({...scope,replacesPlanID:null,confirmation:'CAPTURE_COMPLETE_SCOPED_REVIEW'},signal);
  const page=await coverage.page({...scope,afterKey:null},signal);
  assert.equal(page.hasMore,false);
  // Only this fixture's static, fictional family text may be retained.
  for(const item of page.items)if(item.kind==='text'){
    await coverage.recordTextDecision({...scope,itemKey:item.item_key,eventID:randomUUID(),action:'retain_reviewed',
      evidenceDigest:'a'.repeat(64),confirmation:'RETAIN_REVIEWED_TEXT_WITHOUT_DEPARTING_ACCOUNT_CONTENT_OR_PERSONAL_INFORMATION'},signal);
  }
  const sealEventID=randomUUID();
  await coverage.seal({...scope,eventID:sealEventID,evidenceDigest:'b'.repeat(64),confirmation:'CONFIRM_COMPLETE_APP_SCOPED_REVIEW'},signal);
  const retirement=createReviewedRetirement({connect});
  const action={...scope,sealEventID,eventID:randomUUID(),confirmation:'EXECUTE_REVIEWED_APP_RETIREMENT_PRESERVING_FAMILY_RECORDS'};
  return {execute:async()=>{
    retiring=true;
    try{return await retirement.execute(action,signal)}
    finally{retiring=false}
  }};
}
