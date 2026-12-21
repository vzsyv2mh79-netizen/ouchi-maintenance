import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const run=body=>execFileSync('python3',['-c',`import importlib.util\ns=importlib.util.spec_from_file_location('artifact','ios/scripts/verify-store-artifact.py')\nm=importlib.util.module_from_spec(s);s.loader.exec_module(m)\nvalid={'SUPABASE_PUBLISHABLE_KEY':'sb_publishable_synthetic_config_test','SUPABASE_URL':'https://abcdefghijklmnopqrst.supabase.co','ITSAppUsesNonExemptEncryption':False}\n${body}`],{encoding:'utf8'});
test('encryption declaration requires resolved boolean and unexpected packaged dependencies require review',()=>{
 assert.equal(run(`import pathlib,tempfile,types
for value in [None,True,0,'NO','false','$(UNRESOLVED)']:
 assert any('encryption declaration' in e for e in m.configuration_checks({**valid,'ITSAppUsesNonExemptEncryption':value},'submission'))
with tempfile.TemporaryDirectory() as d:
 app=pathlib.Path(d)
 assert m.encryption_dependency_checks(app)
 executable=app/'OuchiMaintenance';executable.write_bytes(b'\\xcf\\xfa\\xed\\xfe'+b'synthetic Mach-O')
 def load(dependency):
  return lambda *a,**k:types.SimpleNamespace(returncode=0,stdout='app:\\n\\t'+dependency+' (compatibility version 1.0.0, current version 1.0.0)\\n')
 assert m.encryption_dependency_checks(app,load('/System/Library/Frameworks/CryptoKit.framework/CryptoKit'))==[]
 assert m.encryption_dependency_checks(app,load('/usr/lib/swift/libswiftCore.dylib'))==[]
 for dependency in ['@rpath/CryptoSwift.framework/CryptoSwift','/private/tmp/libcrypto.dylib','/usr/lib/../../tmp/library.dylib']:
  assert m.encryption_dependency_checks(app,load(dependency))
 assert m.encryption_dependency_checks(app,lambda *a,**k:types.SimpleNamespace(returncode=1,stdout=''))
 assert m.encryption_dependency_checks(app,lambda *a,**k:types.SimpleNamespace(returncode=0,stdout='unrecognized output'))
 (app/'unreviewed.a').write_bytes(b'!<arch>\\n')
 assert m.encryption_dependency_checks(app,load('/usr/lib/libSystem.B.dylib'))
 (app/'unreviewed.a').unlink();(app/'unexpected-link').symlink_to(executable)
 assert m.encryption_dependency_checks(app,load('/usr/lib/libSystem.B.dylib'))
print('passed')`).trim(),'passed');
});
test('release artifact refuses absent or server credentials, wrong project hosts and review sample mode',()=>{
 assert.equal(run(`assert m.configuration_checks(valid,'distribution')==[]
for key in ['', 'REPLACE_WITH_PUBLISHABLE_KEY','sb_secret_server_key','eyJ.server_role.value','sb_publishable_contains whitespace']:
 assert m.configuration_checks({**valid,'SUPABASE_PUBLISHABLE_KEY':key},'distribution')
assert m.configuration_checks({**valid,'SUPABASE_URL':'https://abcdefghijklmnopqrst.supabase.co.attacker.invalid'},'distribution')
assert m.configuration_checks({**valid,'OUCHI_REVIEW_SAMPLE_DATA':True},'distribution')
for sample in ['YES','true','1','$(OUCHI_REVIEW_SAMPLE_DATA)']:
 assert m.configuration_checks({**valid,'OUCHI_REVIEW_SAMPLE_DATA':sample},'distribution')
for sample in [False,'','NO','false','0']:
 assert m.configuration_checks({**valid,'OUCHI_REVIEW_SAMPLE_DATA':sample},'distribution')==[]
print('passed')`).trim(),'passed');
});
test('expired, future, undated and device-only profiles cannot establish App Store readiness',()=>{
 assert.equal(run(`import datetime
now=datetime.datetime(2026,10,15,tzinfo=datetime.timezone.utc)
before=now-datetime.timedelta(days=1);after=now+datetime.timedelta(days=1)
profile={'TeamIdentifier':['TEAM123'],'Entitlements':{'application-identifier':'TEAM123.jp.ouchi.maintenance','get-task-allow':False},'CreationDate':before,'ExpirationDate':after}
check=lambda p:m.profile_checks(p,'TEAM123','jp.ouchi.maintenance','distribution',now)
assert check(profile)==[]
assert check({**profile,'ExpirationDate':now})
assert check({**profile,'CreationDate':after})
assert check({k:v for k,v in profile.items() if k!='ExpirationDate'})
assert check({**profile,'ExpirationDate':'2099-01-01'})
assert check({**profile,'ProvisionedDevices':['synthetic-device']})
assert check({**profile,'ProvisionsAllDevices':True})
assert check({**profile,'TeamIdentifier':['OTHER']})
assert check({**profile,'Entitlements':{**profile['Entitlements'],'get-task-allow':True}})
assert check({**profile,'CreationDate':before.replace(tzinfo=None),'ExpirationDate':after.replace(tzinfo=None)})==[]
print('passed')`).trim(),'passed');
});
test('distribution proof never stands in for reviewed public policies or purchase/storage disclosures',()=>{
 assert.equal(run(`valid.update(SUPABASE_URL=m.OUCHI_PROJECT,OUCHI_RELEASE_PURCHASE_ENVIRONMENT='Production',OUCHI_EXPLICIT_ENROLLMENT_ENABLED=True,OUCHI_CLOSURE_REVIEW_ENABLED=True,OUCHI_CLOSURE_PROGRESS_ENABLED=True,OUCHI_CLOSURE_REVIEW_PROCESSING_EXPLANATION='Synthetic timing notice')
assert len(m.configuration_checks(valid,'submission'))==4
ready={**valid,'OUCHI_PUBLIC_POLICIES_REVIEWED':True,**{'OUCHI_'+page.upper()+'_URL':'https://ouchi-maintenance.vercel.app/'+page for page in ['terms','privacy','support']}}
assert m.configuration_checks(ready,'submission')==[]
assert m.configuration_checks({**ready,'OUCHI_TERMS_URL':'https://example.invalid/terms'},'submission')
for name in ('OUCHI_TERMS_URL','OUCHI_SUPPORT_URL'):
 assert m.configuration_checks({**ready,'OUCHI_PRIVACY_URL':ready[name]},'submission')
issues=m.configuration_checks({**ready,'OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED':True},'submission')
for flag in ['OUCHI_PURCHASE_DISCLOSURES_REVIEWED','OUCHI_SUBSCRIPTION_OFFER_REVIEWED','OUCHI_ATTACHMENTS_ENABLED']:
 assert any(flag in issue for issue in issues)
assert len(m.configuration_checks({**ready,'OUCHI_ATTACHMENTS_ENABLED':True},'submission'))==4
print('passed')`).trim(),'passed');
});
test('the built artifact must carry declarations for the APIs actually bundled in Ouchi',()=>{
 assert.equal(run(`import plistlib
manifest=plistlib.loads(open('ios/OuchiMaintenance/PrivacyInfo.xcprivacy','rb').read())
assert m.privacy_checks(manifest)==[]
assert m.privacy_checks(None)
assert len(m.privacy_checks({}))==2
assert m.privacy_checks({'NSPrivacyAccessedAPITypes':[e for e in manifest['NSPrivacyAccessedAPITypes'] if e['NSPrivacyAccessedAPIType']!='NSPrivacyAccessedAPICategoryFileTimestamp']})
assert m.privacy_checks({'NSPrivacyAccessedAPITypes':[{'NSPrivacyAccessedAPIType':'NSPrivacyAccessedAPICategoryFileTimestamp','NSPrivacyAccessedAPITypeReasons':['DDA9.1']}]})
print('passed')`).trim(),'passed');
});
test('enabled photos, purchases and device registration cannot outgrow the bundled data disclosures',()=>{
 assert.equal(run(`import copy,plistlib
manifest=plistlib.loads(open('ios/OuchiMaintenance/PrivacyInfo.xcprivacy','rb').read())
assert m.collection_privacy_checks(manifest,{})==[]
assert m.collection_privacy_checks(None,{})
for category in ['EmailAddress','Name','UserID','OtherUserContent']:
 missing=copy.deepcopy(manifest)
 missing['NSPrivacyCollectedDataTypes']=[e for e in missing['NSPrivacyCollectedDataTypes'] if e['NSPrivacyCollectedDataType']!='NSPrivacyCollectedDataType'+category]
 assert m.collection_privacy_checks(missing,{})
def without(*names):
 fixture=copy.deepcopy(manifest)
 fixture['NSPrivacyCollectedDataTypes']=[e for e in fixture['NSPrivacyCollectedDataTypes'] if e['NSPrivacyCollectedDataType'] not in {'NSPrivacyCollectedDataType'+name for name in names}]
 return fixture
# The source manifest targets optional tips, not subscriptions or attachments.
free={key:False for key in m.FREE_DISABLED}
free.update(IOS_SANDBOX_BILLING="NO",NSCameraUsageDescription="品番を読み取ります")
plain=without('PurchaseHistory')
assert m.free_launch_checks(free,plain)==[]
assert m.free_launch_checks(free,manifest)
tips=dict(free,OUCHI_RELEASE_TIPS_ENABLED=True,OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED=True,
          OUCHI_PURCHASE_DISCLOSURES_REVIEWED=True,SKIncludeConsumableInAppPurchaseHistory=True,
          OUCHI_SANDBOX_REVIEW_SERVER=False,OUCHI_RELEASE_PURCHASE_ENVIRONMENT="Production")
assert not m.free_launch_checks(tips,manifest,tips_only=True)
for profile,fixture,mode in [(free,plain,False),(tips,manifest,True)]:
 for flag in profile:
  for value in [profile[flag] is not True,"$(UNRESOLVED)",None,0,1]:
   assert m.free_launch_checks({**profile,flag:value},fixture,tips_only=mode),flag
  assert m.free_launch_checks({k:v for k,v in profile.items() if k!=flag},fixture,tips_only=mode)
for missing in [plain,without("DeviceID"),None]:
 assert m.free_launch_checks(tips,missing,tips_only=True)
assert m.collection_privacy_checks(manifest,{"OUCHI_ATTACHMENTS_ENABLED":True})
item=copy.deepcopy(manifest["NSPrivacyCollectedDataTypes"][0])
item["NSPrivacyCollectedDataType"]="NSPrivacyCollectedDataTypePhotosorVideos"
manifest["NSPrivacyCollectedDataTypes"].append(item)
assert m.free_launch_checks(tips,manifest,tips_only=True)
assert len(m.free_launch_checks(free,manifest))==2
for flag,category in [('OUCHI_ATTACHMENTS_ENABLED','PhotosorVideos'),('OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED','PurchaseHistory'),('OUCHI_RELEASE_TIPS_ENABLED','PurchaseHistory'),('OUCHI_NATIVE_PUSH_ENABLED','DeviceID'),('OUCHI_APP_ATTEST_REGISTRATION_ENABLED','DeviceID'),('OUCHI_CLOSURE_REVIEW_ENABLED','DeviceID'),('OUCHI_CLOSURE_PROGRESS_ENABLED','DeviceID'),('OUCHI_CLOSURE_READ_CUSTODY_ENABLED','DeviceID'),('OUCHI_CLOSURE_LOCAL_CLEANUP_ENABLED','DeviceID')]:
 assert m.collection_privacy_checks(manifest,{flag:True})==[]
 assert m.collection_privacy_checks(without(category),{flag:False})==[]
 errors=m.collection_privacy_checks(without(category),{flag:True})
 assert len(errors)==1 and category in errors[0]
for flag in ['OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED','OUCHI_SANDBOX_RESTORE_ENABLED']:
 assert m.collection_privacy_checks(manifest,{flag:True})==[]
 for missing in [('PurchaseHistory',),('DeviceID',),('PurchaseHistory','DeviceID')]:
  errors=m.collection_privacy_checks(without(*missing),{flag:True})
  assert len(errors)==len(missing) and all(any(name in err for err in errors) for name in missing)
assert m.collection_privacy_checks(without('PurchaseHistory'),{'IOS_SANDBOX_BILLING':'YES'})
assert m.collection_privacy_checks(manifest,{'IOS_SANDBOX_BILLING':'YES'})==[]
for value in ['NO','false','$(OUCHI_ATTACHMENTS_ENABLED)',0,1]:
 assert m.collection_privacy_checks(manifest,{'OUCHI_ATTACHMENTS_ENABLED':value})
print('passed')`).trim(),'passed');
});
test('collection checks reject contradictory tracking, duplicate and unlinked declarations without accepting malformed data',()=>{
 assert.equal(run(`import copy,plistlib
manifest=plistlib.loads(open('ios/OuchiMaintenance/PrivacyInfo.xcprivacy','rb').read())
for change in [{'NSPrivacyTracking':True},{'NSPrivacyTracking':'false'},{'NSPrivacyTrackingDomains':['tracker.invalid']},{'NSPrivacyCollectedDataTypes':None},{'NSPrivacyCollectedDataTypes':['bad']}]:
 assert m.collection_privacy_checks({**manifest,**change},{})
duplicate=copy.deepcopy(manifest);duplicate['NSPrivacyCollectedDataTypes'].append(duplicate['NSPrivacyCollectedDataTypes'][0])
assert m.collection_privacy_checks(duplicate,{})
for change in [{'NSPrivacyCollectedDataTypeLinked':False},{'NSPrivacyCollectedDataTypeLinked':'true'},{'NSPrivacyCollectedDataTypeTracking':True},{'NSPrivacyCollectedDataTypePurposes':[]},{'NSPrivacyCollectedDataTypePurposes':'NSPrivacyCollectedDataTypePurposeAppFunctionality'},{'NSPrivacyCollectedDataTypePurposes':['NSPrivacyCollectedDataTypePurposeAnalytics']}]:
 altered=copy.deepcopy(manifest);altered['NSPrivacyCollectedDataTypes'][0].update(change)
 assert m.collection_privacy_checks(altered,{})
print('passed')`).trim(),'passed');
});
test('the source privacy inventory describes every bundled category and its purposes',()=>{
 assert.equal(run(`import json,plistlib
items=json.load(open('ios/Docs/AppPrivacyInventory.json'))['currentManifestCategories']
entries=plistlib.loads(open('ios/OuchiMaintenance/PrivacyInfo.xcprivacy','rb').read())['NSPrivacyCollectedDataTypes']
by_type={item['type']:item for item in items}
assert len(by_type)==len(items)==len(entries)
assert by_type.keys()=={entry['NSPrivacyCollectedDataType'] for entry in entries}
for entry in entries:
 item=by_type[entry['NSPrivacyCollectedDataType']]
 assert item['linked'] is entry['NSPrivacyCollectedDataTypeLinked'] is True
 assert item['tracking'] is entry['NSPrivacyCollectedDataTypeTracking'] is False
 assert item['purpose']=='app functionality' and item['evidence']
 assert entry['NSPrivacyCollectedDataTypePurposes']==['NSPrivacyCollectedDataTypePurposeAppFunctionality']
print('passed')`).trim(),'passed');
});
