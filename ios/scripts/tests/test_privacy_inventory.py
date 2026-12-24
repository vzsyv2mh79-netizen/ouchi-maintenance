"""Guard the Japan launch disclosure inventory against source manifest drift."""
import json
from pathlib import Path
import plistlib
import unittest

IOS = Path(__file__).resolve().parents[2]


class PrivacyInventoryTests(unittest.TestCase):
    def setUp(self):
        self.inventory = json.loads((IOS / 'Docs/AppPrivacyInventory.json').read_text(encoding='utf-8'))
        self.manifest = plistlib.loads((IOS / 'OuchiMaintenance/PrivacyInfo.xcprivacy').read_bytes())

    def test_free_features_and_tips_match_disclosures_exactly(self):
        self.assertIs(self.manifest['NSPrivacyTracking'], False)
        self.assertEqual(self.manifest.get('NSPrivacyTrackingDomains', []), [])
        rows = self.inventory['currentManifestCategories']
        self.assertCountEqual([row['type'] for row in rows], [
            'NSPrivacyCollectedDataType' + item for item in
            ('EmailAddress', 'Name', 'UserID', 'OtherUserContent', 'DeviceID', 'PurchaseHistory')
        ])
        expected = []
        for row in rows:
            self.assertEqual(row['purpose'], 'app functionality')
            self.assertIs(row['linked'], True)
            self.assertIs(row['tracking'], False)
            expected.append({
                'NSPrivacyCollectedDataType': row['type'],
                'NSPrivacyCollectedDataTypeLinked': row['linked'],
                'NSPrivacyCollectedDataTypeTracking': row['tracking'],
                'NSPrivacyCollectedDataTypePurposes': ['NSPrivacyCollectedDataTypePurposeAppFunctionality']
            })
        self.assertCountEqual(self.manifest['NSPrivacyCollectedDataTypes'], expected)

    def test_required_reasons_agree_with_documented_api_usage(self):
        self.assertCountEqual(self.manifest['NSPrivacyAccessedAPITypes'], [
            {'NSPrivacyAccessedAPIType': row['type'], 'NSPrivacyAccessedAPITypeReasons': [row['reason']]}
            for row in self.inventory['requiredReasonAPIReview']['categories']
        ])
