#!/usr/bin/env python3
"""Read-only checks for an already built app; never uploads or enables features."""
import argparse,datetime,json,pathlib,plistlib,re,runpy,subprocess

# Share exactly the listing preflight syntax rule; neither check performs DNS
# resolution or proves page content, redirects, or operational readiness.
listing = runpy.run_path(str(pathlib.Path(__file__).with_name("verify-listing-draft.py")))
public_https_url = listing["public_https_url"]

def encryption_dependency_checks(app, runner=subprocess.run):
    """Guard the reviewed OS-only dependency boundary, not legal classification.

    Static/custom algorithm implementations still require source review. Never
    infer exemption merely from absence of a third-party dynamic library.
    """
    errors=[]; executables=0
    if app.is_symlink() or not app.is_dir():return ['App bundle must be a real directory']
    magic={b'\xfe\xed\xfa\xce',b'\xce\xfa\xed\xfe',b'\xfe\xed\xfa\xcf',b'\xcf\xfa\xed\xfe',
           b'\xca\xfe\xba\xbe',b'\xbe\xba\xfe\xca',b'\xca\xfe\xba\xbf',b'\xbf\xba\xfe\xca'}
    try:
        for path in app.rglob('*'):
            if path.is_symlink():
                errors.append('Unreviewed symlink in app bundle');continue
            if not path.is_file():continue
            with path.open('rb') as stream:header=stream.read(8)
            if header==b'!<arch>\n':
                errors.append('Unreviewed static archive in app bundle');continue
            if header[:4] not in magic:continue
            executables+=1
            result=runner(['/usr/bin/otool','-L',str(path)],capture_output=True,text=True,timeout=30)
            if result.returncode:
                errors.append('Could not inspect bundled Mach-O dependencies');continue
            dependencies=[line.strip().split(' (compatibility version ',1)[0]
                          for line in result.stdout.splitlines() if line.startswith('\t')]
            if not dependencies:
                errors.append('No inspectable Mach-O dependencies');continue
            for dependency in dependencies:
                if (not dependency.startswith(('/System/Library/Frameworks/','/usr/lib/'))
                    or '..' in pathlib.PurePosixPath(dependency).parts):
                    errors.append('Bundled dependency requires renewed encryption review')
        if not executables:errors.append('No Mach-O executable found for encryption dependency review')
    except (OSError,subprocess.SubprocessError):
        errors.append('Encryption dependency inspection failed')
    return errors

# Matches the Web account backend and the dedicated App Review login.
OUCHI_PROJECT = 'https://hphifiqyypwyxkzfanod.supabase.co'

def purchase_route_checks(info):
    """Mirror NativeStore's prerequisites without enabling a store or a feature."""
    errors=[]
    recovery='OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED'
    subscriptions='OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED'
    tips='OUCHI_RELEASE_TIPS_ENABLED'
    reports='OUCHI_REPORTS_ENABLED'
    reminders='OUCHI_REMINDER_SETTINGS_ENABLED'
    for key in (tips,subscriptions,recovery,reports,reminders,'OUCHI_ATTACHMENTS_ENABLED'):
        if type(info.get(key,False)) is not bool:
            errors.append(key+' must be a resolved boolean')
    if (info.get(tips) is True or info.get(subscriptions) is True) and info.get(recovery) is not True:
        errors.append(recovery+' required for new purchases and the verified entitlement route')
    if info.get(recovery) is True or info.get('OUCHI_ATTACHMENTS_ENABLED') is True:
        if info.get('OUCHI_RELEASE_PURCHASE_ENVIRONMENT') != 'Production':
            errors.append('OUCHI_RELEASE_PURCHASE_ENVIRONMENT must be Production for the public app')
    for feature,environment in [(reports,'OUCHI_REPORT_ENVIRONMENT'),(reminders,'OUCHI_REMINDER_SETTINGS_ENVIRONMENT')]:
        if info.get(subscriptions) is True and info.get(feature) is not True:
            errors.append(feature+' required for the reviewed subscription offer')
        if info.get(feature) is True and info.get(environment) != 'Production':
            errors.append(environment+' must be Production for the public app')
    if info.get('OUCHI_SANDBOX_RESTORE_ENABLED',False) is not False:
        errors.append('OUCHI_SANDBOX_RESTORE_ENABLED must be off for the public app')
    return errors

def configuration_checks(info,stage):
    errors=[]
    key=info.get('SUPABASE_PUBLISHABLE_KEY','')
    url=info.get('SUPABASE_URL')
    if not isinstance(key,str) or not 20<len(key)<=4096 or not re.fullmatch(r'sb_publishable_[a-zA-Z0-9_-]+',key):
        errors.append('Enabled modern public client key is missing; never use a server key')
    if not isinstance(url,str) or not re.fullmatch(r'https://[a-z0-9]{20}[.]supabase[.]co/?',url):
        errors.append('Exact HTTPS Supabase project URL is missing')
    elif stage=='submission' and url.rstrip('/')!=OUCHI_PROJECT:
        errors.append('SUPABASE_URL must match the Ouchi account and App Review project')
    # Xcode review builds use a string, while fixtures can use a plist boolean.
    # Unresolved build substitutions also cannot establish a shipping build.
    sample=info.get('OUCHI_REVIEW_SAMPLE_DATA',False)
    if sample is not False and sample not in ('','NO','false','0'):
        errors.append('Sample-data review app cannot be submitted')
    if stage=='submission':
        errors.extend(purchase_route_checks(info))
        if info.get('ITSAppUsesNonExemptEncryption') is not False:
            errors.append('Reviewed Apple OS-only encryption declaration must be a resolved false boolean')
        for page, address in listing["PUBLIC_PAGES"].items():
            name = "OUCHI_" + page.upper() + "_URL"
            if not public_https_url(info.get(name)) or info[name] != address:
                errors.append(name+' must be a reviewed public HTTPS page (reachability unverified)')
        # New sign-ins need a way to bind their session before the deletion
        # screen can load the active registration. A household alone is not proof.
        if info.get('OUCHI_EXPLICIT_ENROLLMENT_ENABLED') is not True:
            errors.append('OUCHI_EXPLICIT_ENROLLMENT_ENABLED required to reach registration and account deletion after sign-in')
        if info.get('OUCHI_SANDBOX_REVIEW_SERVER',False) is not False:
            errors.append('OUCHI_SANDBOX_REVIEW_SERVER must be off for the public app')
        billing=info.get('IOS_SANDBOX_BILLING', 'NO')
        if billing is not False and billing != 'NO':
            errors.append('IOS_SANDBOX_BILLING must be off for the public app')
        # This app offers signup. Match NativeStore.closureReviewConfigured.
        for field in ('OUCHI_CLOSURE_PROGRESS_ENABLED','OUCHI_CLOSURE_REVIEW_ENABLED'):
            if info.get(field) is not True:
                errors.append(field+' required for in-app account deletion')
        explanation = info.get('OUCHI_CLOSURE_REVIEW_PROCESSING_EXPLANATION')
        if (not isinstance(explanation,str) or not explanation.strip()
                or len(explanation.strip().encode('utf-8')) > 2048
                or '$(' in explanation or '${' in explanation):
            errors.append('OUCHI_CLOSURE_REVIEW_PROCESSING_EXPLANATION must explain deletion timing in the submitted app')
        # The native UI hides unreviewed pages even when the URLs parse.
        # Policy publication never authorizes StoreKit sales.
        reviewed = info.get('OUCHI_PUBLIC_POLICIES_REVIEWED') is True
        purchase_review = info.get('OUCHI_PURCHASE_DISCLOSURES_REVIEWED') is True
        if not (reviewed or purchase_review):
            errors.append('OUCHI_PUBLIC_POLICIES_REVIEWED or purchase review required for visible native policy links')
        for field in ('OUCHI_PUBLIC_POLICIES_REVIEWED','OUCHI_PURCHASE_DISCLOSURES_REVIEWED'):
            if field in info and type(info[field]) is not bool:
                errors.append(field+' must be a resolved boolean')
        if info.get('OUCHI_RELEASE_TIPS_ENABLED') or info.get('OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED'):
            if info.get('OUCHI_PURCHASE_DISCLOSURES_REVIEWED') is not True:
                errors.append('OUCHI_PURCHASE_DISCLOSURES_REVIEWED is required before enabling purchases')
        if info.get('OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED'):
            if info.get('OUCHI_SUBSCRIPTION_OFFER_REVIEWED') is not True:
                errors.append('OUCHI_SUBSCRIPTION_OFFER_REVIEWED is required before enabling subscriptions')
        if info.get('OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED') and info.get('OUCHI_ATTACHMENTS_ENABLED') is not True:
            errors.append('OUCHI_ATTACHMENTS_ENABLED required for the reviewed subscription offer')
        if info.get('OUCHI_ATTACHMENTS_ENABLED'):
            # Match the submitted capacity to the native usage parser and the Japanese terms.
            for name, expected in {'OUCHI_ATTACHMENT_MAXIMUM_BYTES':104857600,
                                   'OUCHI_ATTACHMENT_MAXIMUM_FILES':100,
                                   'OUCHI_ATTACHMENT_MAXIMUM_FILE_BYTES':5242880}.items():
                if type(info.get(name)) is not int or info[name] != expected:
                    errors.append(name+' does not match the reviewed capacity')
            retention = info.get('OUCHI_ATTACHMENT_RETENTION_DESCRIPTION')
            if (not isinstance(retention,str) or not 0 < len(retention.strip()) <= 2000
                    or '$(' in retention or '${' in retention):
                errors.append('Attachment retention explanation is missing, unresolved or oversized')
    return errors

def profile_checks(profile,team,bundle_id,stage,now=None):
    errors=[]
    now=now or datetime.datetime.now(datetime.timezone.utc)
    def utc(value):
        if not isinstance(value,datetime.datetime):return None
        return value.replace(tzinfo=datetime.timezone.utc) if value.tzinfo is None else value.astimezone(datetime.timezone.utc)
    created=utc(profile.get('CreationDate'));expires=utc(profile.get('ExpirationDate'))
    if created is None or expires is None or not created<=now<expires:
        errors.append('Embedded profile validity period is missing or not current')
    ent=profile.get('Entitlements',{})
    if profile.get('TeamIdentifier')!=[team] or ent.get('application-identifier')!=team+'.'+bundle_id:
        errors.append('Profile does not match the registered team/app')
    if stage!='development' and (ent.get('get-task-allow') is not False or 'ProvisionedDevices' in profile or profile.get('ProvisionsAllDevices')):
        errors.append('App Store distribution profile required')
    return errors

def privacy_checks(manifest):
    if not isinstance(manifest,dict):return ['Bundled privacy manifest is missing or invalid']
    declared={entry.get('NSPrivacyAccessedAPIType'):entry.get('NSPrivacyAccessedAPITypeReasons',[])
              for entry in manifest.get('NSPrivacyAccessedAPITypes',[]) if isinstance(entry,dict)}
    required={'NSPrivacyAccessedAPICategoryUserDefaults':'CA92.1',
              'NSPrivacyAccessedAPICategoryFileTimestamp':'C617.1'}
    return ['Bundled privacy manifest is missing '+category+' reason '+reason
            for category,reason in required.items()
            if not isinstance(declared.get(category),list) or reason not in declared[category]]

def collection_privacy_checks(manifest,info):
    """Ouchi-specific minimums, not a substitute for reviewing provider practices."""
    if not isinstance(manifest,dict):return ['Data collection manifest is missing or invalid']
    errors=[]
    if manifest.get('NSPrivacyTracking') is not False:
        errors.append('Ouchi no-tracking declaration must be explicit')
    if manifest.get('NSPrivacyTrackingDomains',[])!=[]:
        errors.append('Tracking domains contradict the reviewed Ouchi no-tracking policy')
    entries=manifest.get('NSPrivacyCollectedDataTypes')
    if not isinstance(entries,list):return errors+['Collected data declarations must be an array']
    declared={}
    for entry in entries:
        if not isinstance(entry,dict):
            errors.append('Collected data entry must be a dictionary');continue
        name=entry.get('NSPrivacyCollectedDataType')
        if not isinstance(name,str) or not name:
            errors.append('Collected data type is missing');continue
        if name in declared:errors.append('Duplicate collected data type '+name)
        declared[name]=entry
        if type(entry.get('NSPrivacyCollectedDataTypeLinked')) is not bool:
            errors.append(name+' must declare identity linkage as a boolean')
        if entry.get('NSPrivacyCollectedDataTypeTracking') is not False:
            errors.append(name+' contradicts the reviewed no-tracking policy')
        purposes=entry.get('NSPrivacyCollectedDataTypePurposes')
        if not isinstance(purposes,list) or not purposes or any(not isinstance(p,str) or not p for p in purposes):
            errors.append(name+' must declare a nonempty purpose array')
    required={'EmailAddress','Name','UserID','OtherUserContent'}
    feature_categories={
        'OUCHI_ATTACHMENTS_ENABLED':{'PhotosorVideos'},
        'OUCHI_RELEASE_TIPS_ENABLED':{'PurchaseHistory'},
        'OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED':{'PurchaseHistory'},
        'OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED':{'PurchaseHistory','DeviceID'},
        'OUCHI_SANDBOX_RESTORE_ENABLED':{'PurchaseHistory','DeviceID'},
        'OUCHI_NATIVE_PUSH_ENABLED':{'DeviceID'},
        'OUCHI_APP_ATTEST_REGISTRATION_ENABLED':{'DeviceID'},
        'OUCHI_CLOSURE_REVIEW_ENABLED':{'DeviceID'},
        'OUCHI_CLOSURE_PROGRESS_ENABLED':{'DeviceID'},
        'OUCHI_CLOSURE_READ_CUSTODY_ENABLED':{'DeviceID'},
        'OUCHI_CLOSURE_LOCAL_CLEANUP_ENABLED':{'DeviceID'},
    }
    for flag,categories in feature_categories.items():
        value=info.get(flag,False)
        if type(value) is not bool:
            errors.append(flag+' must be a resolved boolean in the built artifact')
        elif value:required.update(categories)
    if info.get('IOS_SANDBOX_BILLING') in ('YES',True):required.add('PurchaseHistory')
    for category in sorted(required):
        name='NSPrivacyCollectedDataType'+category
        entry=declared.get(name)
        if entry is None:
            errors.append('Enabled Ouchi data path is missing '+name);continue
        if entry.get('NSPrivacyCollectedDataTypeLinked') is not True:
            errors.append(name+' must disclose linkage to the Ouchi account')
        purposes=entry.get('NSPrivacyCollectedDataTypePurposes')
        if not isinstance(purposes,list) or 'NSPrivacyCollectedDataTypePurposeAppFunctionality' not in purposes:
            errors.append(name+' must include the app-functionality purpose')
    return errors

FREE_DISABLED = (
    'OUCHI_RELEASE_TIPS_ENABLED', 'OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED',
    'OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED', 'OUCHI_SANDBOX_RESTORE_ENABLED',
    'OUCHI_ATTACHMENTS_ENABLED', 'OUCHI_REPORTS_ENABLED', 'OUCHI_REMINDER_SETTINGS_ENABLED',
)

def free_launch_checks(info, manifest, *, tips_only=False):
    """Additional checks for two mutually exclusive free-feature release profiles."""
    required = {'OUCHI_RELEASE_TIPS_ENABLED', 'OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED'} if tips_only else set()
    errors = [key+' must be explicitly '+str(key in required).lower()+' for this launch'
              for key in FREE_DISABLED if info.get(key) is not (key in required)]
    if tips_only:
        for key in ('OUCHI_PURCHASE_DISCLOSURES_REVIEWED', 'SKIncludeConsumableInAppPurchaseHistory'):
            if info.get(key) is not True:
                errors.append(key+' must be explicitly true for tips')
        if info.get('OUCHI_RELEASE_PURCHASE_ENVIRONMENT') != 'Production':
            errors.append('Tips require the production purchase environment')
        if info.get('OUCHI_SANDBOX_REVIEW_SERVER') is not False:
            errors.append('Disable the Sandbox review server for tips')
        errors.extend(collection_privacy_checks(manifest, {key: True for key in required}))
    if info.get('IOS_SANDBOX_BILLING') is not False and info.get('IOS_SANDBOX_BILLING') != 'NO':
        errors.append('IOS_SANDBOX_BILLING must be off for free launch')
    usage = info.get('NSCameraUsageDescription')
    if not isinstance(usage, str) or '品番' not in usage or '$(' in usage:
        errors.append('Explain optional camera model scanning')
    if isinstance(manifest, dict):
        for item in manifest.get('NSPrivacyCollectedDataTypes') or []:
            if not isinstance(item, dict):
                continue
            category = item.get('NSPrivacyCollectedDataType')
            if category == 'NSPrivacyCollectedDataTypePhotosorVideos' or (not tips_only and category == 'NSPrivacyCollectedDataTypePurchaseHistory'):
                errors.append('Review unexpected collection for free launch: '+item['NSPrivacyCollectedDataType'])
    return errors

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--app',type=pathlib.Path,required=True)
    parser.add_argument('--stage',choices=['development','distribution','submission'],default='submission')
    parser.add_argument('--team',required=True)
    parser.add_argument('--bundle-id',default='jp.ouchi.maintenance')
    parser.add_argument('--version',default='1.0')
    profile=parser.add_mutually_exclusive_group()
    profile.add_argument('--tips-only',action='store_true',help='Require free features and only consumable tips')
    profile.add_argument('--free',action='store_true',help='Also require the free-only launch configuration')
    args=parser.parse_args()
    info=plistlib.loads((args.app/'Info.plist').read_bytes());errors=configuration_checks(info,args.stage)
    try:manifest=plistlib.loads((args.app/'PrivacyInfo.xcprivacy').read_bytes())
    except (OSError,plistlib.InvalidFileException):manifest=None
    errors.extend(privacy_checks(manifest))
    errors.extend(collection_privacy_checks(manifest,info))
    if args.free or args.tips_only:
        errors.extend(free_launch_checks(info,manifest,tips_only=args.tips_only))
    encryption_errors=encryption_dependency_checks(args.app) if info.get('ITSAppUsesNonExemptEncryption') is False else None
    if encryption_errors is not None:errors.extend(encryption_errors)
    for name,expected in [('CFBundleIdentifier',args.bundle_id),('CFBundleShortVersionString',args.version)]:
        if info.get(name)!=expected:errors.append(name+' differs from the registered app')
    signed=subprocess.run(['codesign','--verify','--deep','--strict',str(args.app)],capture_output=True)
    if signed.returncode:errors.append('macOS signature verification failed')
    decoded=subprocess.run(['/usr/bin/security','cms','-D','-i',str(args.app/'embedded.mobileprovision')],capture_output=True)
    profile={}
    if decoded.returncode:errors.append('Embedded Apple profile could not be verified/decoded')
    else:
        profile=plistlib.loads(decoded.stdout)
        errors.extend(profile_checks(profile,args.team,args.bundle_id,args.stage))
    # Neither client key contents, device identifiers nor certificate contents
    # are logged. Passing distribution checks is not App Review acceptance.
    print(json.dumps({'stage':args.stage,'verified':not errors,'bundleId':info.get('CFBundleIdentifier'),'version':info.get('CFBundleShortVersionString'),'build':info.get('CFBundleVersion'),'signatureVerified':signed.returncode==0,'profileDecoded':decoded.returncode==0,'encryptionDependencyBoundaryVerified':encryption_errors==[],'errors':errors,'uploaded':False,'limits':'Does not prove device behavior, purchase lifecycle, privacy answers, server readiness, export obligations or App Review acceptance; source review remains necessary for static/custom cryptography'},ensure_ascii=False,indent=2))
    return 1 if errors else 0

if __name__=='__main__':raise SystemExit(main())
