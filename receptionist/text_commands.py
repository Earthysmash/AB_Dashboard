"""Bounded Thai/English operator commands. No LLM, fuzzy match or motion bypass."""
from controller import normalize

CONTROL = {
    'stop': 'stop', 'cancel': 'stop', 'หยุด': 'stop', 'ยกเลิก': 'stop',
    'confirm': 'confirm', 'ยืนยัน': 'confirm',
    'resume': 'resume', 'continue': 'resume', 'ไปต่อ': 'resume', 'เดินต่อ': 'resume',
}
PREFIXES = ('พาไปห้อง', 'ไปห้อง', 'พาไป', 'ไป', 'go to room ', 'go to ')


def parse_text(text, rooms):
    if not isinstance(text, str) or not 0 < len(text.strip()) <= 200:
        raise ValueError('กรุณาพิมพ์คำสั่ง 1–200 ตัวอักษร')
    key = normalize(text)
    if key in CONTROL:
        return {'action': CONTROL[key]}
    # Match full phrases only. Never strip arbitrary suffixes or execute multiple actions.
    matches = set()
    for room in rooms:
        for alias in [room['name'], *room.get('aliases', [])]:
            name = normalize(alias)
            if key == name or any(key == normalize(prefix + name) or
                                  key == normalize(prefix + ' ' + name) for prefix in PREFIXES):
                matches.add(room['name'])
    if len(matches) != 1:
        raise ValueError('ไม่พบคำสั่งที่ชัดเจน ใช้ “พาไปห้อง ชื่อห้อง”, “ยืนยัน”, “หยุด” หรือ “ไปต่อ”')
    return {'action': 'room', 'name': matches.pop()}
