"""Offline demo of the web UI - NO robot. Commands go to a fake API that only logs them ("DEMO").

Uses a real saved map (..\\maps) and recorded MQTT samples (..\\inspect) when they exist on this PC; otherwise a
generated office map and simulated robot state, so it also works in a fresh clone of the repository.

    .venv\\Scripts\\python.exe tests\\demo_server.py [--port 8790] [--mapping] [--fail-mapping]
"""
import argparse
import io
import json
import math
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import uvicorn  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

from x2console import config, live, rooms  # noqa: E402
from x2console.aimdk import ActivityLog, RpcError  # noqa: E402
from x2console.bridge import BridgeState  # noqa: E402
from x2console.robot import Robot  # noqa: E402
from x2console.server import create_app  # noqa: E402

MAPS = ROOT.parent / "maps"
INSPECT = ROOT.parent / "inspect"
REAL = {"id": "1795159381815", "name": "receptiontest",
        "rooms": (("Reception desk", 3.0, -1.4, 0.0), ("Lounge", 5.0, 4.1, 0.96), ("Meeting room A", 9.5, 15.6, 0.96),
                  ("Showroom", -1.0, -8.4, -2.2))}
SYNTH = {"id": "1000000000001", "name": "demo_office",
         "rooms": (("Reception desk", 3.0, 1.0, 0.0), ("Lounge", 12.0, 1.0, 1.57), ("Meeting room A", 24.0, 7.0, 1.57),
                   ("Showroom", 24.0, -5.0, -1.57))}


def synthetic_map():
    """A 30 x 18 m office in AgiBot's map colours (white = unexplored, light = free, grey = wall), 20 px/m."""
    res, w, h = 20, 640, 400
    img = Image.new("L", (w, h), 255)
    d = ImageDraw.Draw(img)
    free, wall = 229, 165

    def box(x0, y0, x1, y1):            # metres -> free area with a wall around it
        u0, v0, u1, v1 = 20 + x0 * res, 200 - y1 * res, 20 + x1 * res, 200 - y0 * res
        d.rectangle([u0 - 3, v0 - 3, u1 + 3, v1 + 3], fill=wall)
        d.rectangle([u0, v0, u1, v1], fill=free)

    box(0, -2, 30, 3)                    # main hall / corridor
    box(20, 4, 28, 9)                    # meeting room A (north)
    box(20, -8, 28, -3)                  # showroom (south)
    box(0, 4, 8, 8)                      # lounge (north-west)
    for x0, y0, x1, y1 in ((22.5, 2.9, 25.5, 4.1), (22.5, -3.1, 25.5, -1.9), (3, 2.9, 5.5, 4.1)):   # doors
        d.rectangle([20 + x0 * res, 200 - y1 * res, 20 + x1 * res, 200 - y0 * res], fill=free)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return {"png": buf.getvalue(), "w": w, "h": h, "res": float(res), "ox": 20.0, "oy": 200.0}


class DemoAPI:
    """Stands in for AimDK. Never opens a network connection."""

    LEG_S = 4.0       # simulated walking time per via-point
    fail_mapping = False

    def __init__(self, log, map_info):
        self.log, self.map, self.working = log, map_info, map_info["id"]
        self.nav, self.nav_started, self.seq, self.paused_for = ("0", "IDLE"), 0.0, 0, 0.0

    def _cmd(self, text):
        self.log.add("COMMAND", f"DEMO {text}")
        self.log.add("OK", f"DEMO {text.split(' ')[0]}")

    def navigation_state(self, task_id="0"):
        if self.nav[1] == "RUNNING" and time.time() - self.nav_started - self.paused_for > self.LEG_S:
            self.nav = (self.nav[0], "SUCCESS")
        return self.nav

    def working_map(self):
        return self.working

    def localization_running(self):
        return True

    def list_maps(self):
        return [{"id": self.map["id"], "name": self.map["name"], "index": 0}, {"id": "1795158959515", "name": "old_map", "index": 1}]

    def map_image(self, map_id):
        if str(map_id) != self.map["id"]:
            raise RpcError("Get2DWholeMap: Map not found", robot_code="1")
        return {"id": self.map["id"], "name": self.map["name"], **self.map["image"]}

    def start_mapping(self, confirmed=False):
        if self.fail_mapping:     # the exact answer the X2 gave on 2026-11-20 when its map service was gone
            self.log.add("COMMAND", "DEMO MappingService/StartMapping")
            msg = ("StartMapping: HTTP 404 from 10.0.1.41:50000 The resource "
                   "'/rpc/aimdk.protocol.MappingService/StartMapping' was not found.")
            self.log.add("FAILED", msg)
            raise RpcError(msg)
        self._cmd("StartMapping")

    def call(self, service, method, body=None, *, confirmed=False, timeout=10):
        self._cmd(f"{method} {json.dumps(body or {})}")
        return {}

    def save_mapping(self, name, confirmed=False):
        self._cmd(f"StopMapping SAVING_MAP {name}")
        return self.map["id"]

    def set_working_map(self, map_id, confirmed=False):
        self._cmd(f"SetCurrentWorkingMap {map_id}")
        self.working = str(map_id)
        return True

    def start_relocalization(self, map_id, confirmed=False):
        self._cmd(f"StartGlobalRelocalization {map_id}")

    def stop_relocalization(self, map_id, confirmed=False):
        self._cmd(f"StopGlobalRelocalization {map_id}")

    def navigate_to(self, map_id, x, y, yaw, confirmed=False):
        self._cmd(f"PlanningNaviToPose2D map {map_id} x {x:.2f} y {y:.2f} yaw {yaw:.2f}")
        self.seq += 1
        self.nav, self.nav_started, self.paused_for = (str(self.seq), "RUNNING"), time.time(), 0.0
        return self.nav[0]

    def navigation_action(self, action, task_id, confirmed=False):
        self._cmd(f"{action} {task_id}")
        if action == "ActionPause":
            self.pause_at = time.time()
        if action == "ActionResume" and getattr(self, "pause_at", None):
            self.paused_for += time.time() - self.pause_at
        self.nav = (str(task_id), {"ActionPause": "PAUSED", "ActionResume": "RUNNING", "ActionCancel": "IDLE"}[action])


def load_map(generated=False):
    js = MAPS / f"{REAL['name']}_{REAL['id']}.json"
    if not generated and js.exists() and js.with_suffix(".png").exists():
        meta = json.loads(js.read_text(encoding="utf-8-sig"))
        image = {"png": js.with_suffix(".png").read_bytes(), "w": meta["width"], "h": meta["height"],
                 "res": float(meta["resolution"]), "ox": float(meta["origin_x"]), "oy": float(meta["origin_y"])}
        return dict(REAL, image=image, synthetic=False)
    return dict(SYNTH, image=synthetic_map(), synthetic=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--mapping", action="store_true", help="simulate a mapping run (live map)")
    ap.add_argument("--fail-mapping", action="store_true", help="Start mapping fails with the robot's real HTTP 404 answer")
    ap.add_argument("--generated-map", action="store_true", help="use the generated office map and simulated state only")
    args = ap.parse_args()

    tmp = Path(tempfile.mkdtemp(prefix="x2demo_"))
    config.DATA_DIR, config.CONFIG_PATH = tmp, tmp / "config.json"
    cfg = dict(config.DEFAULTS, bridge_url="", read_only=False)
    log = ActivityLog(tmp / "activity.log")
    m = load_map(args.generated_map)
    api = DemoAPI(log, m)
    api.fail_mapping = args.fail_mapping

    state = live.LiveState()
    samples = []
    for path in (INSPECT / "mqtt-samples.txt", INSPECT / "mqtt-mapping-capture.txt"):
        if path.exists() and not args.generated_map:
            for block in path.read_text(encoding="utf-8").split("## ")[1:]:
                topic, hx = block.strip().split("\n", 1)
                samples.append((topic, bytes.fromhex(hx.strip())))
    for topic, payload in samples:
        state.apply(*live.decode_message(topic, payload))
    rt_samples = [s for s in samples if "realtime_2d_map" in s[0]] if not m["synthetic"] else []
    with state.lock:
        state.status = "online"
        state.mode = state.mode or "STAND_DEFAULT"
        state.control = state.control or "rc"
        state.battery = state.battery if state.battery is not None else 92.0
        state.robot_state = state.robot_state or "MAIN_STATE_IDLE:SUB_STATE_NONE"
        if not state.channels:
            state.channels = {c: ("demo", time.time()) for c in ("robot_state", "app_task_master_state", "app_task_master_robot_info")}
        state.task = dict(state.task, loc_map_id=0 if args.mapping else int(m["id"]), loc_map_name=m["name"],
                          main_state=2 if args.mapping else 0, slam_state=2 if args.mapping else 3)

    room_store = rooms.Rooms(tmp / "rooms.json")
    for name, x, y, yaw in m["rooms"]:
        room_store.add(m["id"], name, x, y, yaw)
    route_store = rooms.Routes(tmp / "routes.json")
    route_store.save(m["id"], "Office tour", [{"waypoint": "Reception desk", "dwell": 3}, {"waypoint": "Meeting room A", "dwell": 5},
                                              {"waypoint": "Showroom", "dwell": 0}])
    robot = Robot(cfg, api, state, BridgeState(), room_store)
    robot.working = m["id"]
    if not args.mapping:
        first = m["rooms"][0]
        robot.set_pose(first[1], first[2], first[3], "set by operator")
    now = time.time()
    robot.history = [(round(now - 30 * i), round(78 + 0.06 * i - (i % 9) * 0.2, 1)) for i in range(240, 0, -1)]

    def feed():   # keep the live map fresh while "mapping": recorded samples, or a simulated walk on the generated map
        img = m["image"]
        walk = [(1, 0.5), (10, 0.5), (18, 0.5), (24, 0.5), (24, 6), (24, 0.5), (24, -5), (24, 0.5), (12, 0.5)]
        path, t = [], 0.0
        while args.mapping:
            if rt_samples:
                for topic, payload in rt_samples:
                    state.apply(*live.decode_message(topic, payload))
            else:
                seg = int(t) % (len(walk) - 1)
                f = t - int(t)
                (x0, y0), (x1, y1) = walk[seg], walk[seg + 1]
                x, y = x0 + (x1 - x0) * f, y0 + (y1 - y0) * f
                u, v = img["ox"] + x * img["res"], img["oy"] - y * img["res"]
                path = (path + [(u, v)])[-400:]
                with state.lock:
                    state.realtime = {"png": img["png"], "w": img["w"], "h": img["h"], "res": img["res"], "ox": img["ox"],
                                      "oy": img["oy"], "robot": (u, v, math.atan2(y1 - y0, x1 - x0)), "points": [], "path": path}
                    state.realtime_at = time.time()
                t += 0.25
            time.sleep(1)
    threading.Thread(target=feed, daemon=True).start()

    print(f"DEMO (no robot): http://127.0.0.1:{args.port}  map: {m['name']}{' (generated)' if m['synthetic'] else ''}", flush=True)
    uvicorn.run(create_app(cfg, api, robot, log, routes=route_store), host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
