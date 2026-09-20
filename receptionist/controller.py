"""Reception state machine. Supervisory pauses are NOT a certified safety stop."""
import json
import math
import os
from pathlib import Path
import secrets
import time
import unicodedata


def normalize(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().strip(" .!?ฯ").split())


class Journal:
    def __init__(self, path):
        self.path = Path(path)

    def read(self):
        if not self.path.exists():
            return None
        data = json.loads(self.path.read_text(encoding="utf-8"))
        if data is not None and (not isinstance(data, dict) or type(data.get("task_id")) is not int):
            raise ValueError("Invalid task journal: operator review required")
        return data

    def write(self, record):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_suffix(".tmp")
        with temp.open("w", encoding="utf-8") as stream:
            json.dump(record, stream); stream.flush(); os.fsync(stream.fileno())
        os.replace(temp, self.path)


class Receptionist:
    def __init__(self, config, nav, journal, emit=print, clock=time.monotonic):
        self.cfg, self.nav, self.journal, self.emit, self.clock = config, nav, journal, emit, clock
        self.state, self.reason, self.room, self.task_id = "IDLE", "", None, None
        self.observations, self.sequences = {}, {}
        self.guest_id, self.confirm_until, self.clear_since = None, 0, None
        self.last_poll, self.transition_at, self.last_stop_attempt = -math.inf, clock(), -math.inf
        self.last_nav = "IDLE"
        self.aliases = {}
        for room in config["rooms"]:
            for alias in [room["name"], *room.get("aliases", [])]:
                key = normalize(alias)
                if not key or key in {"stop", "cancel", "หยุด", "ยกเลิก", "confirm", "yes", "ยืนยัน", "ใช่", "continue", "resume", "ไปต่อ", "เดินต่อ"}:
                    raise ValueError("Empty or reserved room alias: " + alias)
                if key in self.aliases:
                    raise ValueError("Duplicate room alias: " + alias)
                self.aliases[key] = room
        previous = journal.read()
        if previous:
            self.task_id = previous["task_id"]
            self.set_state("FAULT", "Unfinished task found. Stop and inspect the robot; no automatic restart.")
        else:
            self.say("Ready. Please tell me which room you would like to visit.")

    def say(self, text):
        self.emit({"type": "announcement", "text": text})

    def set_state(self, state, reason=""):
        if (state, reason) != (self.state, self.reason):
            self.state, self.reason, self.transition_at = state, reason, self.clock()
            self.emit({"type": "state", "state": state, "reason": reason})

    def observation(self, event, observed_at=None):
        kind = event.get("type")
        if kind not in {"health", "obstacle", "guest", "motion"}:
            raise ValueError("Unknown observation")
        seq = event.get("seq")
        if type(seq) is not int or seq <= self.sequences.get(kind, -1):
            raise ValueError("Out-of-order observation")
        if kind == "health":
            for field in ("localized", "locomotion_ready", "healthy"):
                if type(event.get(field)) is not bool:
                    raise ValueError("Missing health boolean: " + field)
            if not isinstance(event.get("map_id"), (str, int)):
                raise ValueError("Missing health map_id")
        elif kind == "obstacle":
            if type(event.get("blocked")) is not bool:
                raise ValueError("Missing blocked boolean")
        elif kind == "motion":
            if type(event.get("stopped")) is not bool:
                raise ValueError("Missing measured stopped boolean")
        elif kind == "guest":
            if type(event.get("visible")) is not bool:
                raise ValueError("Missing visible boolean")
            if event["visible"]:
                if not isinstance(event.get("track_id"), str) or not event["track_id"]:
                    raise ValueError("Missing guest track_id")
                distance = event.get("distance_m")
                if type(distance) not in (int, float) or not math.isfinite(distance) or distance < 0:
                    raise ValueError("Invalid visitor distance")
        self.sequences[kind] = seq
        self.observations[kind] = (self.clock() if observed_at is None else observed_at, event)

    def fresh(self, kind):
        item = self.observations.get(kind)
        if not item or self.clock() - item[0] > self.cfg["observation_timeout_s"]:
            return None
        return item[1]

    def guard(self):
        health = self.fresh("health")
        if not health or not all(health[k] for k in ("localized", "locomotion_ready", "healthy")):
            return "FAULT", "Robot readiness or localization unavailable"
        if self.room and str(health["map_id"]) != str(self.room["map_id"]):
            return "FAULT", "Active map changed"
        obstacle = self.fresh("obstacle")
        if obstacle is None:
            return "FAULT", "Obstacle observation stale"
        if self.fresh("motion") is None:
            return "FAULT", "Measured motion feedback stale"
        if obstacle["blocked"]:
            return "BLOCKED", "Path blocked; waiting"
        guest = self.fresh("guest")
        if not guest or not guest["visible"]:
            return "WAITING_FOR_VISITOR", "Visitor tracking lost"
        if self.guest_id is not None and guest["track_id"] != self.guest_id:
            return "WAITING_FOR_VISITOR", "Tracked person changed; original visitor required"
        if not self.cfg["guest_min_distance_m"] <= guest["distance_m"] <= self.cfg["guest_max_distance_m"]:
            return "WAITING_FOR_VISITOR", "Visitor too close or too far away"
        return None

    def stopped(self):
        event = self.fresh("motion")
        return bool(event and event["stopped"])

    def request_room(self, text):
        if self.state != "IDLE" or self.task_id is not None:
            return
        room = self.aliases.get(normalize(text))
        if room is None:
            self.say("I did not recognize that room. Please use a configured room name.")
            return
        self.room = room
        self.confirm_until = self.clock() + self.cfg["confirmation_timeout_s"]
        self.set_state("CONFIRMING")
        self.say(f"Shall I take you to {room['name']}? Please say confirm or cancel.")

    def fault(self, reason):
        self.clear_since = None
        self.set_state("FAULT", reason)
        self.stop_attempt()

    def stop_attempt(self):
        if self.task_id is None or self.clock() - self.last_stop_attempt < 1:
            return
        self.last_stop_attempt = self.clock()
        try:
            self.nav.pause(self.task_id)
        except Exception as exc:
            self.emit({"type": "stop_unconfirmed", "task_id": self.task_id, "error": str(exc),
                       "action": "Use the robot's independent stop control and inspect it."})

    def confirm(self):
        if self.state != "CONFIRMING" or self.clock() > self.confirm_until:
            return
        problem = self.guard()
        if problem or not self.stopped():
            self.say("Cannot start: " + (problem[1] if problem else "Robot has not stopped"))
            return
        self.guest_id = self.fresh("guest")["track_id"]
        self.set_state("CHECKING")
        try:
            if self.nav.current_map() != str(self.room["map_id"]):
                raise ValueError("Configured map does not match the robot")
            points = self.nav.points(self.room["map_id"])
            if not any(str(p.get("point_id")) == str(self.room["point_id"]) for p in points):
                raise ValueError("Room waypoint does not exist on this map")
            # Check again after network I/O; stale observations cannot authorize a start.
            problem = self.guard()
            if problem or not self.stopped():
                raise ValueError(problem[1] if problem else "Robot is moving")
            self.task_id = secrets.randbits(62) + 1
            self.journal.write({"task_id": self.task_id, "room": self.room, "stage": "submitting"})
            self.nav.start(self.task_id, self.room["map_id"], self.room["point_id"])
            self.set_state("STARTING", "Waiting for task feedback")
        except Exception as exc:
            self.fault(str(exc))

    def resume(self):
        if self.state not in {"BLOCKED", "WAITING_FOR_VISITOR", "PAUSED"} or self.task_id is None:
            return
        if self.guard() or not self.stopped() or self.last_nav != "PAUSED":
            self.say("Not ready to resume."); return
        if self.clear_since is None or self.clock() - self.clear_since < self.cfg["clear_hold_s"]:
            self.say("Please wait until the path and visitor observations remain stable."); return
        try:
            self.nav.resume(self.task_id)
            self.set_state("STARTING", "Waiting for resumed task feedback")
        except Exception as exc:
            self.fault(str(exc))

    def cancel(self):
        if self.task_id is None:
            self.room, self.guest_id = None, None; self.set_state("IDLE"); return
        try:
            self.nav.cancel(self.task_id)
            self.set_state("CANCELLING", "Waiting for task termination and measured stop")
        except Exception as exc:
            self.fault(str(exc))

    def speech(self, text):
        token = normalize(text)
        if token in {"stop", "cancel", "หยุด", "ยกเลิก"}:
            self.cancel()
        elif token in {"confirm", "yes", "ยืนยัน", "ใช่"}:
            self.confirm()
        elif token in {"continue", "resume", "ไปต่อ", "เดินต่อ"}:
            self.resume()
        else:
            self.request_room(text)

    def tick(self):
        if self.state == "CONFIRMING" and self.clock() > self.confirm_until:
            self.room = None; self.set_state("IDLE", "Confirmation expired")
        if self.task_id is None:
            return
        if self.state == "FAULT":
            self.stop_attempt(); return
        problem = self.guard()
        if self.state not in {"CANCELLING", "ARRIVING"}:
            if problem:
                self.clear_since = None
                if problem[0] == "FAULT":
                    self.fault(problem[1]); return
                if self.state not in {"BLOCKED", "WAITING_FOR_VISITOR", "PAUSED"}:
                    self.set_state(*problem); self.say(problem[1]); self.stop_attempt()
                else:
                    deadline_start = self.transition_at
                    self.set_state(*problem)
                    self.transition_at = deadline_start
            elif self.clear_since is None:
                self.clear_since = self.clock()
        if self.clock() - self.last_poll < self.cfg["poll_s"]:
            return
        self.last_poll = self.clock()
        try:
            self.last_nav = self.nav.state(self.task_id)
        except Exception as exc:
            self.fault(str(exc)); return
        if self.state == "CANCELLING":
            if self.last_nav in {"IDLE", "FAILED", "SUCCESS"} and self.stopped():
                self.finish("IDLE", "Task cancelled")
            elif self.clock() - self.transition_at > self.cfg["transition_timeout_s"]:
                self.fault("Cancellation/physical stop not confirmed")
        elif self.state in {"BLOCKED", "WAITING_FOR_VISITOR", "PAUSED"}:
            if self.last_nav == "RUNNING":
                self.stop_attempt()
            if (self.last_nav != "PAUSED" or not self.stopped()) and self.clock() - self.transition_at > self.cfg["transition_timeout_s"]:
                self.fault("Pause/physical stop not confirmed")
        elif self.last_nav == "SUCCESS":
            if self.stopped():
                self.say(f"We have arrived at {self.room['name']}.")
                self.finish("IDLE", "Arrived; waiting here")
            elif self.state != "ARRIVING":
                self.set_state("ARRIVING", "Navigation completed; waiting for measured stop")
            elif self.clock() - self.transition_at > self.cfg["transition_timeout_s"]:
                self.fault("Arrival stop not confirmed")
        elif self.last_nav == "RUNNING":
            if self.guard() is None:
                if self.state == "STARTING": self.say("Please follow me.")
                self.set_state("GUIDING")
            else:
                self.stop_attempt()
        elif self.last_nav == "PAUSED":
            self.set_state("PAUSED", "Navigation paused; explicit resume required")
        elif self.last_nav in {"FAILED", "UNDEFINED", "IDLE"}:
            self.fault("Navigation ended without confirmed arrival: " + self.last_nav)

    def finish(self, state, reason):
        self.journal.write(None)
        self.task_id, self.room, self.guest_id, self.clear_since = None, None, None, None
        self.set_state(state, reason)

    def snapshot(self):
        return {"state": self.state, "reason": self.reason, "task_id": self.task_id,
                "room": self.room, "guest_id": self.guest_id, "navigation": self.last_nav}
