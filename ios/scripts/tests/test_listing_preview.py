import json
from pathlib import Path
import runpy
import unittest

preview = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'render-listing-preview.py'))
check = preview['validator']['check_fields']


class ListingPreviewTests(unittest.TestCase):
    def setUp(self):
        self.draft = json.loads(preview['source'].read_text(encoding='utf-8'))

    def test_checked_in_preview_matches_default_and_shows_all_tips(self):
        rendered = preview['render'](self.draft)
        self.assertEqual(rendered, preview['destination'].read_text(encoding='utf-8'))
        self.assertIn('任意のチップ', self.draft['fields']['description'])
        self.assertIn('自動更新や追加特典はありません', self.draft['fields']['description'])
        for size in ('small', 'medium', 'large'):
            self.assertIn('ouchi.tip.' + size, self.draft['reviewNotes'])
            self.assertNotIn('ouchi.tip.' + size, rendered.split('<details>')[0])

    def test_review_notes_utf8_boundary_and_legacy_draft(self):
        self.draft.pop('reviewNotes')
        self.assertFalse(check(self.draft)[0])
        self.draft['reviewNotes'] = 'あ' * 1333 + 'a'
        self.assertFalse(check(self.draft)[0])
        self.draft['reviewNotes'] += 'a'
        self.assertTrue(check(self.draft)[0])
        for value in (' ', None, 1):
            self.draft['reviewNotes'] = value
            self.assertTrue(check(self.draft)[0])

    def test_private_fields_excluded_and_copy_escaped(self):
        self.draft['ownerFields']['demoAccount'] = 'private-fixture'
        self.draft['reviewNotes'] = '<script>test()</script>'
        with self.assertRaises(ValueError):
            preview['render'](self.draft)
        self.draft['fieldValidation'] = check(self.draft)[1]
        page = preview['render'](self.draft)
        self.assertNotIn('private-fixture', page)
        self.assertNotIn('<script>', page)
        self.assertIn('&lt;script&gt;', page)

    def test_keywords_utf8_and_word_size(self):
        self.draft['fields']['keywords'] = '家電管理,点検'
        self.assertTrue(check(self.draft)[0])
        self.draft['fields']['keywords'] = '家' * 33 + 'a'
        self.assertFalse(check(self.draft)[0])
        self.draft['fields']['keywords'] += 'a'
        self.assertTrue(check(self.draft)[0])
