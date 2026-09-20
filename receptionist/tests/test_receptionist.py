import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aimdk21 import AimDK21, MockNavigation, RpcError
from controller import Journal, Receptionist
from receptionist import config_read


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.cfg = config_read(Path(__file__).resolve().parents[1] / "config.example.json")
        self.now = 0
        self.seq = 0
        self.nav = MockNavigation()
        self.journal = Journal(Path(self.tmp.name) / "task.json")
        self.bot = Receptionist(self.cfg, self.nav, self.journal, lambda e: None, lambda: self.now)

    def feed(self, blocked=False, visible=True, track="guest1", stopped=True, map_id=1):
        self.seq += 1
        events = [dict(type="health", localized=True, healthy=True, locomotion_ready=True, map_id=map_id),
                  dict(type="obstacle", blocked=blocked), dict(type="motion", stopped=stopped),
                  dict(type="guest", visible=visible, track_id=track, distance_m=1.5)]
        for e in events: self.bot.observation(dict(e, seq=self.seq))

    def step(self, **kwargs):
        self.now += .3; self.feed(**kwargs); self.bot.tick()

    def start(self):
        self.feed(); self.bot.speech("Alpha"); self.bot.speech("confirm"); self.step()
        self.assertEqual(self.bot.state, "GUIDING")

    def test_full_trip_pause_visitor_and_arrival(self):
        self.start(); self.step(blocked=True)
        self.assertEqual(self.bot.state, "BLOCKED")
        for _ in range(10): self.step()
        self.bot.resume(); self.step()
        self.assertEqual(self.bot.state, "GUIDING")
        self.step(visible=False)
        self.assertEqual(self.bot.state, "WAITING_FOR_VISITOR")
        for _ in range(10): self.step(track="different")
        self.bot.resume()
        self.assertEqual(self.nav.status, "PAUSED")
        for _ in range(10): self.step()
        self.bot.resume(); self.step()
        self.nav.status = "SUCCESS"; self.step(stopped=False)
        self.assertEqual(self.bot.state, "ARRIVING")
        self.step()
        self.assertEqual(self.bot.state, "IDLE")
        self.assertIsNone(self.journal.read())

    def test_stale_data_faults_and_pauses(self):
        self.start(); self.now += 2; self.bot.tick()
        self.assertEqual(self.bot.state, "FAULT")
        self.assertEqual(self.nav.status, "PAUSED")

    def test_no_data_no_start(self):
        self.bot.speech("Alpha"); self.bot.speech("confirm")
        self.assertFalse(self.nav.calls)

    def test_country_hotwords_and_reserved_alias(self):
        cfg = copy.deepcopy(self.cfg)
        cfg['rooms'] = [dict(name='Hong Kong', aliases=['ฮ่องกง'], map_id=1, point_id=1)]
        bot = Receptionist(cfg, self.nav, self.journal, lambda e: None, lambda: self.now)
        bot.speech('ฮ่องกง')
        self.assertEqual(bot.room['name'], 'Hong Kong')
        self.assertEqual(bot.state, 'CONFIRMING')
        self.assertFalse(self.nav.calls)
        cfg['rooms'][0]['aliases'] = ['stop']
        with self.assertRaises(ValueError): Receptionist(cfg, self.nav, self.journal)

    def test_submission_timeout_preserves_owned_task(self):
        self.feed(); self.bot.speech("Alpha")
        with patch.object(self.nav, "start", side_effect=TimeoutError("unknown")):
            self.bot.confirm()
        self.assertEqual(self.bot.state, "FAULT")
        self.assertEqual(self.journal.read()["task_id"], self.bot.task_id)
        recovered = Receptionist(self.cfg, self.nav, self.journal, lambda e: None)
        self.assertEqual(recovered.state, "FAULT")

    def test_no_overlapping_goal(self):
        self.start(); self.bot.speech("Reception"); self.bot.confirm()
        self.assertEqual([c[0] for c in self.nav.calls].count("start"), 1)

    def test_map_mismatch_prevents_start(self):
        self.feed(map_id=2); self.bot.speech("Alpha"); self.bot.confirm()
        self.assertFalse(self.nav.calls)

    def test_cancel_requires_measured_stop(self):
        self.start(); self.bot.cancel(); self.step(stopped=False)
        self.assertIsNotNone(self.journal.read())
        self.step(); self.assertIsNone(self.journal.read())

    def test_expired_confirmation(self):
        self.feed(); self.bot.speech("Alpha"); self.now += 16
        self.bot.confirm(); self.bot.tick()
        self.assertFalse(self.nav.calls)
        self.assertEqual(self.bot.state, "IDLE")

    def test_old_acquisition_is_not_fresh(self):
        self.feed(); self.now = 10
        self.bot.observation(dict(type="obstacle", seq=2, blocked=False), observed_at=1)
        self.assertIsNone(self.bot.fresh("obstacle"))

    def test_alternating_pause_reasons_do_not_reset_deadline(self):
        self.start()
        with patch.object(self.nav, "pause", return_value=None):
            for i in range(14): self.step(blocked=i % 2 == 0, visible=False, stopped=False)
        self.assertEqual(self.bot.state, "FAULT")

    def test_rpc_task_mismatch_rejected(self):
        nav = AimDK21("http://localhost:1", "http://localhost:2")
        with patch.object(nav, "rpc", return_value={"task_id": "99", "state": "CommonState_SUCCESS"}):
            with self.assertRaises(RpcError): nav.start(1, 1, 1)

    def test_planned_navigation_payload(self):
        nav = AimDK21("http://localhost:1", "http://localhost:2")
        with patch.object(nav, "rpc", return_value={"task_id": "42", "state": "CommonState_SUCCESS"}) as rpc:
            nav.start(42, 1, 2)
            self.assertEqual(rpc.call_args.args[2], "PlanningNaviToGoal")
            self.assertEqual(rpc.call_args.args[3]["target_id"], 2)


if __name__ == "__main__": unittest.main()
