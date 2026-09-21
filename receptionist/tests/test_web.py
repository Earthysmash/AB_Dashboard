import json
import queue
import threading
import unittest
import urllib.request
import urllib.error
from receptionist import make_server


class WebTests(unittest.TestCase):
    def setUp(self):
        self.inbox = queue.Queue()
        self.server = make_server(0, 'test-token', self.inbox, lambda: {'state': 'IDLE'}, [{'name':'Alpha'}])
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = 'http://127.0.0.1:' + str(self.server.server_port)
        self.client = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()

    def request(self, path, body=None, auth=True):
        headers = {'Authorization':'Bearer test-token'} if auth else {}
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode() if body else None, headers=headers)
        return self.client.open(req, timeout=2)

    def test_static_page_and_protected_status(self):
        with self.request('/navigation.html', auth=False) as response:
            self.assertIn(b'recConfirm', response.read())
        with self.assertRaises(urllib.error.HTTPError) as error: self.request('/status', auth=False)
        self.assertEqual(error.exception.code, 401)
        with self.request('/status') as response: self.assertEqual(json.load(response)['state'], 'IDLE')

    def test_room_command_queued_and_unknown_rejected(self):
        with self.request('/command', {'action':'room','name':'Alpha'}) as response: self.assertEqual(response.status, 202)
        self.assertEqual(self.inbox.get_nowait()[1]['text'], 'Alpha')
        with self.assertRaises(urllib.error.HTTPError) as error: self.request('/command', {'action':'room','name':'Unknown'})
        self.assertEqual(error.exception.code, 400)
        self.assertTrue(self.inbox.empty())

    def test_typed_command_uses_authenticated_queue(self):
        with self.request('/command', {'action':'text','text':'พาไปห้อง Alpha'}) as response:
            self.assertEqual(response.status, 202)
            self.assertEqual(json.load(response)['text'], 'Alpha')
        self.assertEqual(self.inbox.get_nowait()[1]['text'], 'Alpha')
        for body, auth, code in [
            ({'action':'text','text':'อย่าไปห้อง Alpha'}, True, 400),
            ({'action':'text','text':'Alpha แล้วยืนยัน'}, True, 400),
            ({'action':'text','text':'ยืนยัน'}, False, 401),
            ({'action':'text','text':None}, True, 400),
        ]:
            with self.assertRaises(urllib.error.HTTPError) as error:
                self.request('/command', body, auth)
            self.assertEqual(error.exception.code, code)
            self.assertTrue(self.inbox.empty())

    def test_model_guides_are_available(self):
        for path in ['/README.md', '/X2.md', '/A2.md']:
            with self.request(path, auth=False) as response:
                self.assertEqual(response.status, 200)

    def test_private_files_not_served(self):
        for path in ['/receptionist/config.local.json', '/js/../receptionist/receptionist.py']:
            with self.assertRaises(urllib.error.HTTPError): self.request(path)


if __name__ == '__main__': unittest.main()
