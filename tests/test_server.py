"""Offline tests for the JSON API safety rules (no robot: the robot address is 127.0.0.1:9, and the
navigation call is replaced by a recorder). Run: .venv\\Scripts\\python.exe tests\\test_server.py"""
import json
import math
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import uvicorn  # noqa: E402

from x2console import config, rooms  # noqa: E402
from x2console.aimdk import ActivityLog, AimDK  # noqa: E402
from x2console.bridge import BridgeState  # noqa: E402
from x2console.live import LiveState  # noqa: E402
from x2console.robot import Robot  # noqa: E402
from x2console.server import create_app  # noqa: E402

RESULTS = []
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def check(name, cond, extra=""):
    cond = bool(cond)
    RESULTS.append(cond)
    print(("PASS " if cond else "FAIL ") + name + (f"  {extra}" if extra else ""))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def request(method, path, body=None, headers=None):
    req = urllib.request.Request(BASE + path, method=method, headers=headers or {},
                                 data=json.dumps(body).encode() if body is not None else None)
    if body is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with NO_PROXY.open(req, timeout=5) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


# ------------------------------------------------------------------ set up
tmp = Path(tempfile.mkdtemp())
cfg = dict(config.DEFAULTS, api_host="127.0.0.1", map_port=9, pnc_port=9, loc_state="127.0.0.1:9",
           mqtt="127.0.0.1:9", bridge_url="", read_only=False)
config.DATA_DIR = tmp
config.CONFIG_PATH = tmp / "config.json"
log = ActivityLog(tmp / "activity.log")
api = AimDK(cfg, log)
live = LiveState()
robot = Robot(cfg, api, live, BridgeState(), rooms.Rooms(tmp / "rooms.json"))
sent, actions = [], []
api.navigate_to = lambda map_id, x, y, yaw, confirmed=False: (sent.append((map_id, x, y, yaw, confirmed)), "77")[1]
api.navigation_state = lambda task_id="0": (task_id, "RUNNING")
api.navigation_action = lambda action, task_id, confirmed=False: actions.append((action, task_id, confirmed))

port = free_port()
BASE = f"http://127.0.0.1:{port}"
server = uvicorn.Server(uvicorn.Config(create_app(cfg, api, robot, log, background=False),
                                       host="127.0.0.1", port=port, log_level="error"))
threading.Thread(target=server.run, daemon=True).start()
for _ in range(100):
    if server.started:
        break
    time.sleep(0.05)

C = {"X-X2-Console": "1"}
CC = {"X-X2-Console": "1", "X-X2-Confirm": "yes"}


def make_ready(ready=True):
    robot.api_ok, robot.working, robot.nav_state = True, "42", "IDLE"
    robot.maps = [{"id": "42", "name": "lobby"}]
    with live.lock:
        live.status, live.mode = "online", "STAND_DEFAULT"
        live.task = {"loc_map_id": 42 if ready else 7, "loc_map_name": "lobby", "main_state": 0, "slam_state": 3}


# ------------------------------------------------------------------- tests
st, s = request("GET", "/api/state")
check("state answers", st == 200 and {"api", "live", "readiness", "ready", "bridge", "maps"} <= set(s), str(st))

st, s = request("POST", "/api/cmd/start-mapping", {})
check("command without console header refused", st == 403 and "X-X2-Console" in s.get("error", ""), str(s))

st, s = request("POST", "/api/cmd/start-mapping", {}, C)
check("command without confirmation refused", st == 403 and "confirmation" in s.get("error", ""), str(s))

st, s = request("GET", "/api/state", headers={"Host": "evil.example"})
check("non-local Host refused (DNS rebinding)", st == 403, str(st))

st, s = request("POST", "/api/cmd/start-mapping", {}, {**CC, "Origin": "http://evil.example"})
check("cross-site Origin refused", st == 403 and "Cross-site" in s.get("error", ""), str(s))

st, s = request("POST", "/api/cmd/jump", {}, CC)
check("unknown command refused", st == 404, str(st))

make_ready()
st, s = request("POST", "/api/rooms", {"name": "Meeting A", "x": 1.5, "y": -2, "yaw_deg": 90}, C)
check("room saved", st == 200 and robot.rooms.list("42")[0]["name"] == "Meeting A", str(s))
st, s = request("POST", "/api/rooms", {"name": "Meeting A", "x": 0, "y": 0}, C)
check("duplicate room refused", st == 400, str(s))

make_ready(ready=False)
st, s = request("POST", "/api/cmd/navigate", {"room": "Meeting A"}, CC)
check("Go refused when not localized", st == 409 and "not localized" in s.get("error", "") and not sent, str(s))
check("refusal explains why and what to do", s.get("title") == "Couldn't start the trip"
      and s.get("reason", "").startswith("Some checks before guiding failed") and "Relocalize" in s.get("hint", ""), str(s))

st, s = request("POST", "/api/cmd/start-mapping", {}, CC)      # real call to 127.0.0.1:9 - nothing listens there
check("unreachable robot: 502 with the reason", st == 502 and s.get("title") == "Couldn't start mapping"
      and "127.0.0.1:9" in s.get("reason", "") and s.get("hint"), f"{st} {s.get('reason')}")

make_ready()
st, s = request("POST", "/api/cmd/navigate", {"room": "Meeting A"}, C)
check("Go without confirmation refused", st == 403 and not sent, str(s))
st, s = request("POST", "/api/cmd/navigate", {"room": "Nowhere"}, CC)
check("Go to unknown room refused", st == 404 and not sent, str(s))
st, s = request("POST", "/api/cmd/navigate", {"room": "Meeting A"}, CC)
for _ in range(100):                     # the trip runs in the background
    if sent:
        break
    time.sleep(0.02)
ok = st == 200 and sent and sent[0][0] == "42" and sent[0][1:3] == (1.5, -2.0) and abs(sent[0][3] - 1.5708) < 1e-3 and sent[0][4]
check("Go sends the room pose, confirmed (no robot position: straight to the robot planner)", ok, f"{st} {s} {sent}")
check("trip is tracked", robot.trip and robot.trip["task_id"] == "77" and robot.trip["room"] == "Meeting A")
st, s = request("POST", "/api/cmd/navigate", {"room": "Meeting A"}, CC)
check("second Go refused while a trip runs", st == 409 and "already running" in s.get("error", ""), str(s))
st, s = request("GET", "/api/state")
check("state shows the job", s.get("job", {}).get("state") == "running" and s["ready"] is False, str(s.get("job")))
st, s = request("POST", "/api/cmd/nav-cancel", {}, CC)
check("STOP cancels the job and the robot task", st == 200 and actions and actions[-1][:2] == ("ActionCancel", "77")
      and request("GET", "/api/state")[1]["job"]["state"] == "cancelled", f"{s} {actions}")

st, s = request("POST", "/api/pose", {"x": 1, "y": 2, "yaw_deg": 90}, C)
check("operator pose is local only", st == 200 and robot.pose["source"] == "set by operator" and len(sent) == 1, str(s))
st, s = request("POST", "/api/routes", {"name": "Tour 1", "stops": [{"waypoint": "Meeting A", "dwell": 5}]}, C)
check("tour saved", st == 200 and request("GET", "/api/routes")[1]["routes"][0]["stops"][0]["dwell"] == 5.0, str(s))
st, s = request("POST", "/api/cmd/tour", {"route": "Tour 1"}, C)
check("tour without confirmation refused", st == 403 and len(sent) == 1, str(s))
st, s = request("POST", "/api/rooms/update", {"old_name": "Meeting A", "name": "Meeting A", "x": 1.5, "y": -2, "yaw_deg": 180}, C)
check("waypoint heading updated", st == 200 and abs(robot.rooms.list("42")[0]["yaw"] - math.pi) < 1e-3, str(s))

st, s = request("POST", "/api/cmd/relocalize", {"map_id": "99"}, CC)
check("relocalize only on the working map", st == 400, str(s))

cfg["read_only"] = True
st, s = request("POST", "/api/cmd/start-mapping", {}, CC)
check("read-only blocks commands", st == 403 and "Read-only" in s.get("error", ""), str(s))
cfg["read_only"] = False

st, s = request("DELETE", "/api/rooms?name=Meeting%20A&map_id=42", None, C)
check("room deleted", st == 200 and robot.rooms.list("42") == [], str(s))

st, s = request("POST", "/api/settings", {"api_host": "", "map_port": 50000}, C)
check("invalid settings refused", st == 400, str(s))

server.should_exit = True
print(f"\n{sum(RESULTS)}/{len(RESULTS)} passed")
sys.exit(0 if all(RESULTS) else 1)
