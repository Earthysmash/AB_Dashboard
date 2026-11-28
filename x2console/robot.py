"""Shared robot model: one background poller for every open browser tab.

Reads only (navigation state, working map, map list, localization). Commands are sent by the UI,
always after the operator confirms. Also tracks the active guided trip and relocalization.
"""
import asyncio
import time

from . import mapview
from .aimdk import RpcError
from .live import MAIN_STATES, SLAM_STATES

RELOC_TIMEOUT_S = 90          # AgiBot does not document how long relocalization takes
NAV_READY_MODES = ("STAND_DEFAULT", "LOCOMOTION_DEFAULT")   # X2 navigation prerequisite (X2 docs)


class Robot:
    def __init__(self, cfg, api, live_state, bridge_state, rooms):
        self.cfg, self.api, self.live, self.bridge, self.rooms = cfg, api, live_state, bridge_state, rooms
        self.api_ok, self.api_error, self.api_at = None, "", 0.0
        self.maps, self.working, self.loc_running = [], None, None
        self.nav_task, self.nav_state = "0", "UNKNOWN"
        self.trip = None              # {room, x, y, task_id, started, state, ended}
        self.reloc = None             # {map_id, name, started, result, ended}
        self.map_cache = {}           # map_id -> {"meta":..., "png": raw bytes}
        self.history = []             # [(time, battery %)] every 30 s, last 6 h
        self.pose = None              # believed pose on the working map: {x, y, yaw, source, at, map_id}
        self.pose_note = ""           # why the believed pose was dropped

    # ------------------------------------------------------------ derived
    def task(self):
        return self.live.snapshot()["task"]

    def localized_map(self):
        t = self.task()
        mid = str(t.get("loc_map_id") or "")
        return (mid if mid not in ("", "0") else None), t.get("loc_map_name") or ""

    def main_state(self):
        return MAIN_STATES.get(self.task().get("main_state"), "UNKNOWN")

    def slam_state(self):
        return SLAM_STATES.get(self.task().get("slam_state"), "UNKNOWN")

    def map_name(self, map_id):
        return next((m["name"] for m in self.maps if m["id"] == str(map_id)), str(map_id) if map_id else "")

    def readiness(self):
        """Checklist before guiding a visitor. Each item: (ok, text)."""
        snap = self.live.snapshot()
        loc_id, _ = self.localized_map()
        return [
            (bool(self.api_ok), "Robot API reachable" if self.api_ok else f"Robot API not reachable {self.api_error}"),
            (snap["status"] == "online", "Live robot state online" if snap["status"] == "online" else "Live robot state offline (MQTT)"),
            (bool(self.working), f"Working map: {self.map_name(self.working)}" if self.working else "No working map - finish the Mapping wizard"),
            (bool(self.working) and loc_id == self.working, "Robot is localized on the working map" if loc_id == self.working and self.working
             else "Robot is not localized on the working map - Relocalize (Mapping tab)"),
            (snap["mode"] in NAV_READY_MODES, f"Motion mode {snap['mode'] or 'unknown'}" + ("" if snap["mode"] in NAV_READY_MODES else " - needs STAND_DEFAULT or LOCOMOTION_DEFAULT")),
            (self.nav_state not in ("RUNNING", "PAUSED"), "No navigation task running" if self.nav_state not in ("RUNNING", "PAUSED") else f"Navigation {self.nav_state}"),
        ]

    def ready_to_guide(self):
        return all(ok for ok, _ in self.readiness())

    # ------------------------------------------------------------ robot pose
    def set_pose(self, x, y, yaw, source):
        """Where the robot is on the working map, as far as the console knows (operator or arrival)."""
        self.pose = {"x": float(x), "y": float(y), "yaw": float(yaw), "source": source, "at": time.time(), "map_id": self.working}
        self.pose_note = ""

    def forget_pose(self, reason):
        self.pose, self.pose_note = None, reason

    def live_pose(self):
        """Pose reported by the robot itself (today: the live map channel, only while mapping)."""
        rt = self.live_map()
        if rt and rt.get("robot"):
            x, y = mapview.px_to_m(rt["robot"][0], rt["robot"][1], rt)
            return {"x": x, "y": y, "yaw": rt["robot"][2], "source": "robot (live)", "at": self.live.snapshot()["realtime_at"],
                    "map_id": None}
        return None

    def pose_estimate(self):
        """Start point for the console planner: the robot's own report if any, else the believed pose."""
        live = self.live_pose()
        if live:
            return live
        p = self.pose
        if p and self.working and p.get("map_id") == self.working:
            return p
        return None

    # ------------------------------------------------------------- maps
    async def map_view(self, map_id, force=False):
        map_id = str(map_id)
        if force or map_id not in self.map_cache:
            info = await asyncio.to_thread(self.api.map_image, map_id)
            self.map_cache[map_id] = {"meta": {k: info[k] for k in ("w", "h", "res", "ox", "oy")} | {"name": info["name"], "id": map_id},
                                      "png": info["png"]}
        return self.map_cache[map_id]

    def live_map(self, max_age=5.0):
        snap = self.live.snapshot()
        rt = snap["realtime"]
        if rt and rt["png"] and time.time() - snap["realtime_at"] < max_age:
            return rt
        return None

    # ------------------------------------------------------------ poller
    async def poll_forever(self):
        tick = 0
        while True:
            try:
                if tick % 15 == 0:
                    self._record_history()
                task_id = self.trip["task_id"] if self.trip and not self.trip.get("ended") else "0"
                self.nav_task, self.nav_state = await asyncio.to_thread(self.api.navigation_state, task_id)
                if tick % 5 == 0:
                    self.working = await asyncio.to_thread(self.api.working_map)
                    try:
                        self.loc_running = await asyncio.to_thread(self.api.localization_running)
                    except RpcError:
                        self.loc_running = None
                if tick % 15 == 0 or not self.maps:
                    self.maps = await asyncio.to_thread(self.api.list_maps)
                self.api_ok, self.api_error, self.api_at = True, "", time.time()
            except RpcError as exc:
                self.api_ok, self.api_error = False, str(exc)
            except Exception as exc:  # never let the poller die
                self.api_ok, self.api_error = False, f"{exc.__class__.__name__}: {exc}"
            self._update_trip()
            self._update_reloc()
            tick += 1
            await asyncio.sleep(2)

    def _record_history(self):
        b = self.live.snapshot()["battery"]
        if b is not None:
            self.history.append((round(time.time()), round(float(b), 1)))
            del self.history[:-720]

    # ------------------------------------------------------- guided trips
    def start_trip(self, room, task_id):
        self.trip = {"room": room["name"], "x": room["x"], "y": room["y"], "task_id": str(task_id),
                     "started": time.time(), "state": "STARTING", "ended": None}

    def _update_trip(self):
        t = self.trip
        if not t or t.get("ended"):
            return
        if self.nav_task == t["task_id"]:
            t["state"] = self.nav_state
            if self.nav_state in ("SUCCESS", "FAILED", "IDLE") and time.time() - t["started"] > 3:
                t["ended"] = time.time()

    # ------------------------------------------------------ relocalization
    def start_reloc(self, map_id):
        self.reloc = {"map_id": str(map_id), "name": self.map_name(map_id), "started": time.time(), "result": None, "ended": None}

    def _update_reloc(self):
        r = self.reloc
        if not r or r.get("ended"):
            return
        loc_id, _ = self.localized_map()
        if loc_id == r["map_id"]:
            r["result"], r["ended"] = "success", time.time()
        elif time.time() - r["started"] > RELOC_TIMEOUT_S:
            r["result"], r["ended"] = "timeout", time.time()
