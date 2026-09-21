import unittest
from text_commands import parse_text

ROOMS = [{'name':'Singapore', 'aliases':['สิงคโปร์']}, {'name':'Hong Kong', 'aliases':['ฮ่องกง']}]


class TextCommandTests(unittest.TestCase):
    def test_room_patterns(self):
        for text in ['สิงคโปร์', 'พาไปห้อง สิงคโปร์', 'พาไปห้องสิงคโปร์', 'ไปสิงคโปร์', 'go to Singapore', ' GO TO ROOM Singapore! ']:
            self.assertEqual(parse_text(text, ROOMS), {'action':'room', 'name':'Singapore'})

    def test_controls(self):
        for text, action in [('หยุด','stop'), ('ยกเลิก','stop'), ('ยืนยัน','confirm'), ('ไปต่อ','resume')]:
            self.assertEqual(parse_text(text, ROOMS), {'action':action})

    def test_no_negation_compound_unknown_or_non_text(self):
        for text in ['อย่าไปห้อง สิงคโปร์', 'ไม่ยืนยัน', 'สิงคโปร์ แล้วยืนยัน', 'เดินหน้า 1 เมตร', 'go to nowhere', '', 'x'*201, None, {}, ['หยุด']]:
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse_text(text, ROOMS)

    def test_ambiguous_alias_rejected(self):
        with self.assertRaises(ValueError):
            parse_text('shared', [{'name':'A','aliases':['shared']}, {'name':'B','aliases':['shared']}])
