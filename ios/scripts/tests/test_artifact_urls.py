import importlib.util
import plistlib
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("artifact", Path(__file__).resolve().parents[1] / "verify-store-artifact.py")
artifact = importlib.util.module_from_spec(spec)
spec.loader.exec_module(artifact)
FIELDS = ("OUCHI_TERMS_URL", "OUCHI_PRIVACY_URL", "OUCHI_SUPPORT_URL")

def valid_info():
    return {"SUPABASE_URL":"https://hphifiqyypwyxkzfanod.supabase.co", "SUPABASE_PUBLISHABLE_KEY":"sb_publishable_" + "synthetic" * 5,
            "OUCHI_EXPLICIT_ENROLLMENT_ENABLED":True,
            "OUCHI_CLOSURE_REVIEW_ENABLED":True, "OUCHI_CLOSURE_PROGRESS_ENABLED":True,
            "OUCHI_CLOSURE_REVIEW_PROCESSING_EXPLANATION":"Synthetic timing notice",
            "ITSAppUsesNonExemptEncryption":False, "OUCHI_PUBLIC_POLICIES_REVIEWED": True, **dict(zip(FIELDS, ("https://ouchi-maintenance.vercel.app/"+page for page in ("terms","privacy","support"))))}

def storage():
    return {"OUCHI_RELEASE_PURCHASE_ENVIRONMENT":"Production", "OUCHI_ATTACHMENTS_ENABLED":True, "OUCHI_ATTACHMENT_MAXIMUM_BYTES":104857600,
            "OUCHI_ATTACHMENT_MAXIMUM_FILES":100, "OUCHI_ATTACHMENT_MAXIMUM_FILE_BYTES":5242880,
            "OUCHI_ATTACHMENT_RETENTION_DESCRIPTION":"Synthetic test only"}

def benefits():
    return {"OUCHI_REPORTS_ENABLED":True,"OUCHI_REPORT_ENVIRONMENT":"Production",
            "OUCHI_REMINDER_SETTINGS_ENABLED":True,"OUCHI_REMINDER_SETTINGS_ENVIRONMENT":"Production"}

class ArtifactURLTests(unittest.TestCase):
    def test_submission_targets_the_same_project_as_the_review_account(self):
        info=valid_info()
        url=info["SUPABASE_URL"]
        self.assertFalse(artifact.configuration_checks({**info,"SUPABASE_URL":url+"/"},"submission"))
        other="https://abcdefghijklmnopqrst.supabase.co"
        self.assertFalse(artifact.configuration_checks({**info,"SUPABASE_URL":other},"distribution"))
        for bad in [other,url+"?x",url+"#",url+";path",url+"//",url+"\n","https://[",None,{}]:
            with self.subTest(url=bad):
                self.assertTrue(artifact.configuration_checks({**info,"SUPABASE_URL":bad},"submission"))
        for bad in ["sb_publishable_$(KEY)","sb_publishable_synthetic?k=bad","sb_publishable_変数の仮設定"]:
            self.assertTrue(artifact.configuration_checks({**info,"SUPABASE_PUBLISHABLE_KEY":bad},"submission"))

    def test_public_purchase_paths_match_native_requirements(self):
        info={**valid_info(), **storage(), **benefits(),
              "OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED":True, "OUCHI_PURCHASE_DISCLOSURES_REVIEWED":True,
              "OUCHI_SUBSCRIPTION_OFFER_REVIEWED":True, "OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED":True}
        for field in [*benefits(),"OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED","OUCHI_RELEASE_PURCHASE_ENVIRONMENT"]:
            for bad in [None,"Sandbox","$(ENV)",False,1]:
                with self.subTest(field=field,bad=bad):
                    candidate={**info,field:bad}
                    if bad is None: del candidate[field]
                    self.assertEqual(artifact.configuration_checks(candidate,"distribution"),[])
                    self.assertTrue(any(field in e for e in artifact.configuration_checks(candidate,"submission")))
        for key in ["OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED","OUCHI_RELEASE_TIPS_ENABLED"]:
            self.assertTrue(artifact.configuration_checks({**valid_info(),key:"NO"},"submission"))
        for overrides in [{"OUCHI_SANDBOX_RESTORE_ENABLED":True},
                          {"OUCHI_RELEASE_TIPS_ENABLED":True,"OUCHI_PURCHASE_DISCLOSURES_REVIEWED":True},
                          {"OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED":True,"OUCHI_RELEASE_PURCHASE_ENVIRONMENT":"Sandbox"}]:
            self.assertTrue(artifact.configuration_checks({**valid_info(),**overrides},"submission"))

    def test_tips_submission_with_bundled_privacy_declarations(self):
        manifest = plistlib.loads((Path(__file__).resolve().parents[2] / "OuchiMaintenance" / "PrivacyInfo.xcprivacy").read_bytes())
        info = {**valid_info(), **dict.fromkeys(artifact.FREE_DISABLED, False),
                "OUCHI_RELEASE_TIPS_ENABLED": True, "OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED": True,
                "OUCHI_RELEASE_PURCHASE_ENVIRONMENT": "Production", "OUCHI_SANDBOX_REVIEW_SERVER": False,
                "IOS_SANDBOX_BILLING": "NO", "OUCHI_PURCHASE_DISCLOSURES_REVIEWED": True,
                "SKIncludeConsumableInAppPurchaseHistory": True, "NSCameraUsageDescription": "品番の読み取り"}
        def errors(candidate):
            return (artifact.configuration_checks(candidate, "submission") +
                    artifact.collection_privacy_checks(manifest, candidate) +
                    artifact.free_launch_checks(candidate, manifest, tips_only=True))
        self.assertEqual(errors(info), [])
        for key, value in {"OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED": True, "OUCHI_ATTACHMENTS_ENABLED": True,
                           "OUCHI_SANDBOX_REVIEW_SERVER": True, "OUCHI_RELEASE_PURCHASE_ENVIRONMENT": "Sandbox",
                           "OUCHI_EXPLICIT_ENROLLMENT_ENABLED": False, "OUCHI_CLOSURE_REVIEW_ENABLED": False,
                           "OUCHI_CLOSURE_PROGRESS_ENABLED": False, "OUCHI_PURCHASE_DISCLOSURES_REVIEWED": False,
                           "OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED": False, "SKIncludeConsumableInAppPurchaseHistory": False,
                           "OUCHI_REVIEW_SAMPLE_DATA": "YES", "OUCHI_TERMS_URL": "", "OUCHI_PRIVACY_URL": ""}.items():
            with self.subTest(key=key):
                self.assertTrue(errors({**info, key: value}))

    def test_valid_built_plist_configuration(self):
        info = plistlib.loads(plistlib.dumps(valid_info()))
        self.assertEqual(artifact.configuration_checks(info,"submission"), [])

    def test_each_legal_destination_refuses_private_or_unsafe_url(self):
        for field in FIELDS:
            for value in ["https://10.0.0.1", "https://127.1", "https://[::1]", "https://0x7f.0.0.0x01", "https://private.internal", "http://example.com", "https://example.com:bad", "https://u:p@example.com", "https://example.com\\@localhost"]:
                with self.subTest(field=field,value=value):
                    info = valid_info(); info[field] = value
                    info = plistlib.loads(plistlib.dumps(info))
                    errors = artifact.configuration_checks(info,"submission")
                    self.assertEqual(len(errors),1)
                    self.assertIn(field,errors[0])

    def test_missing_and_nontext_values_refuse_without_crash(self):
        for field in FIELDS:
            for value in [None, True, 123, [], {}]:
                with self.subTest(field=field,value=value):
                    info = valid_info(); info[field] = value
                    self.assertTrue(any(field in error for error in artifact.configuration_checks(info,"submission")))

    def test_each_page_matches_its_reviewed_destination(self):
        info=valid_info()
        for field in FIELDS:
            for wrong in [info[field]+"#draft", info[field]+"?session=synthetic",
                          "https://example.com/legal", *[info[k] for k in FIELDS if k!=field]]:
                with self.subTest(field=field,wrong=wrong):
                    errors=artifact.configuration_checks({**info,field:wrong},"submission")
                    self.assertEqual(len(errors),1)
                    self.assertIn(field,errors[0])

    def test_attachment_disclosures_must_match_capacity_and_resolve_to_text(self):
        info={**valid_info(), **storage()}
        self.assertEqual(artifact.configuration_checks(info,"submission"),[])
        for field,value in storage().items():
            if field=="OUCHI_ATTACHMENTS_ENABLED": continue
            invalid=[None,True,"","  ","$(TEXT)","${TEXT}","あ"*2001] if type(value) is str else [True,value+1,value-1,str(value),float(value)]
            for bad in invalid:
                with self.subTest(field=field,bad=bad):
                    errors=artifact.configuration_checks({**info,field:bad},"submission")
                    self.assertEqual(len(errors),1)
        info.update(OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED=True,OUCHI_PURCHASE_DISCLOSURES_REVIEWED=True,
                    OUCHI_SUBSCRIPTION_OFFER_REVIEWED=True,OUCHI_ATTACHMENTS_ENABLED=False)
        self.assertTrue(any("OUCHI_ATTACHMENTS_ENABLED" in e for e in artifact.configuration_checks(info,"submission")))

    def test_tip_and_subscription_disclosures_are_independent(self):
        tips = {**valid_info(), "OUCHI_RELEASE_TIPS_ENABLED": True,
                "OUCHI_RELEASE_PURCHASE_RECOVERY_ENABLED":True,"OUCHI_RELEASE_PURCHASE_ENVIRONMENT":"Production",
                "OUCHI_PURCHASE_DISCLOSURES_REVIEWED": True}
        self.assertEqual(artifact.configuration_checks(tips, "submission"), [])
        errors = artifact.configuration_checks({**tips, "OUCHI_PURCHASE_DISCLOSURES_REVIEWED": False}, "submission")
        self.assertEqual(len(errors), 1)
        self.assertIn("OUCHI_PURCHASE_DISCLOSURES_REVIEWED", errors[0])
        for with_tips in (False, True):
            subscriptions = {**tips, **storage(), **benefits(), "OUCHI_RELEASE_TIPS_ENABLED": with_tips,
                             "OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED": True}
            errors = artifact.configuration_checks(subscriptions, "submission")
            self.assertEqual(len(errors), 1)
            self.assertIn("OUCHI_SUBSCRIPTION_OFFER_REVIEWED", errors[0])
            subscriptions["OUCHI_SUBSCRIPTION_OFFER_REVIEWED"] = True
            self.assertEqual(artifact.configuration_checks(subscriptions, "submission"), [])

    def test_syntax_cannot_substitute_for_policy_review(self):
        info = valid_info()
        del info["OUCHI_PUBLIC_POLICIES_REVIEWED"]
        for missing in [info, {**info, "OUCHI_PUBLIC_POLICIES_REVIEWED":False}]:
            self.assertTrue(any("visible native policy links" in err
                                for err in artifact.configuration_checks(missing,"submission")))
        for key in ["OUCHI_PUBLIC_POLICIES_REVIEWED","OUCHI_PURCHASE_DISCLOSURES_REVIEWED"]:
            for invalid in [1,"YES","$(UNRESOLVED)",None]:
                with self.subTest(key=key,invalid=invalid):
                    self.assertTrue(artifact.configuration_checks({**info,key:invalid},"submission"))
            self.assertEqual(artifact.configuration_checks({**info,key:True},"submission"),[])
        for key in ["OUCHI_RELEASE_TIPS_ENABLED","OUCHI_RELEASE_SUBSCRIPTIONS_ENABLED"]:
            errors = artifact.configuration_checks({**valid_info(),key:True},"submission")
            self.assertTrue(any("OUCHI_PURCHASE_DISCLOSURES_REVIEWED" in err for err in errors))

    def test_reviewer_must_reach_registration_in_the_public_build(self):
        info=valid_info()
        for field, values in [
            ("OUCHI_EXPLICIT_ENROLLMENT_ENABLED",[None,False,1,"YES"]),
            ("OUCHI_SANDBOX_REVIEW_SERVER",[True,0,"NO","$(SERVER)"]),
            ("IOS_SANDBOX_BILLING",[True,0,0.0,"YES","$(BILLING)"])]:
            for value in values:
                candidate={**info,field:value}
                if value is None: del candidate[field]
                with self.subTest(field=field,value=value):
                    self.assertEqual(artifact.configuration_checks(candidate,"distribution"),[])
                    errors=artifact.configuration_checks(candidate,"submission")
                    self.assertEqual(len(errors),1)
                    self.assertIn(field,errors[0])

    def test_signup_requires_in_app_deletion_access_before_submission(self):
        info = valid_info()
        notice = "OUCHI_CLOSURE_REVIEW_PROCESSING_EXPLANATION"
        fields = ["OUCHI_CLOSURE_PROGRESS_ENABLED", "OUCHI_CLOSURE_REVIEW_ENABLED", notice]
        for field in fields:
            bad = [False, "YES", 1] if field != notice else [True, "  ", "あ"*683, "$(NOTICE)", "${NOTICE}"]
            for value in [None, *bad]:
                candidate = info.copy()
                if value is None:
                    del candidate[field]
                else:
                    candidate[field] = value
                with self.subTest(field=field, value=value):
                    self.assertEqual(artifact.configuration_checks(candidate,"distribution"), [])
                    errors = artifact.configuration_checks(candidate,"submission")
                    self.assertEqual(len(errors), 1)
                    self.assertIn(field, errors[0])
        self.assertEqual(artifact.configuration_checks({**info, notice:"あ"*682+"12"},"submission"), [])

    def test_development_stage_does_not_claim_submission_acceptance(self):
        info = valid_info()
        for field in FIELDS: info.pop(field)
        self.assertEqual(artifact.configuration_checks(info,"development"), [])
        self.assertEqual(len(artifact.configuration_checks(info,"submission")),3)

if __name__ == "__main__": unittest.main()
