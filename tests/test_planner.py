"""Offline tests: console path planner + trip/tour executor on a synthetic map (no robot).
Run: .venv\\Scripts\\python.exe tests\\test_planner.py"""
import asyncio
import io
import math
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from PIL import Image, ImageDraw  # noqa: E402

from x2console import navigator, planner, rooms  # noqa: E402
from x2console.aimdk import ActivityLog  # noqa: E402
from x2console.bridge import BridgeState  # noqa: E402
from x2console.live import LiveState  # noqa: E402
from x2console.robot import Robot  # noqa: E402

RESULTS = []


def check(name, cond, extra=""):
    RESULTS.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + (f"  {extra}" if extra else ""))


# ---------------------------------------------------------- synthetic map
# 20 px/m like the X2. 30 x 20 m. An L-shaped corridor (2 m wide) and a closed room nobody can reach.
RES, W, H = 20, 600, 400
img = Image.new("L", (W, H), 255)                        # unknown
d = ImageDraw.Draw(img)
FREE, WALL = 229, 170
d.rectangle([40, 300, 560, 340], fill=FREE)              # horizontal corridor  (y = 300..340 px)
d.rectangle([520, 40, 560, 340], fill=FREE)              # vertical corridor    (x = 520..560 px)
d.rectangle([38, 298, 518, 299], fill=WALL)              # top wall stops where the vertical corridor joins
d.rectangle([38, 341, 562, 342], fill=WALL)
d.rectangle([100, 60, 200, 160], fill=FREE)              # unreachable room
d.rectangle([98, 58, 202, 59], fill=WALL)
buf = io.BytesIO()
img.save(buf, format="PNG")
PNG = buf.getvalue()
META = {"w": W, "h": H, "res": float(RES), "ox": 0.0, "oy": float(H)}   # metres: x = u/20, y = (400 - v)/20


def m(u, v):
    return u / RES, (H - v) / RES


grid = planner.Grid(PNG, META, inflate_m=0.45)
start = (*m(80, 320), 0.0)                               # west end of the corridor
goal = (*m(540, 70), math.pi / 2)                        # north end of the vertical corridor, facing north

res = planner.plan(grid, start, goal, via_max_m=6.0)
min_clear = min(grid.dist[grid.to_cell(x, y)[1] * grid.w + grid.to_cell(x, y)[0]] for x, y in res["path"])
check("plan finds the L-shaped route", res["length"] > 30, f"{res['length']} m")
check("route keeps clear of walls", min_clear >= 0.45 - 1e-6, f"min clearance {min_clear:.2f} m")
check("route turns the corner (a via-point near the corner)",
      any(abs(x - 27.0) < 1.2 and abs(y - 4.0) < 1.5 for x, y, _ in res["via"]), str(res["via"]))
check("legs are at most 6 m", all(math.hypot(b[0] - a[0], b[1] - a[1]) <= 6.0 + 1e-6
                                  for a, b in zip([start[:2]] + [v[:2] for v in res["via"]], [v[:2] for v in res["via"]])))
check("final via-point is the waypoint with its heading",
      res["via"][-1][:2] == (round(goal[0], 3), round(goal[1], 3)) and abs(res["via"][-1][2] - math.pi / 2) < 1e-3)
v0, v1 = res["via"][0], res["via"][1]
check("intermediate heading points to the next via-point",
      abs(v0[2] - math.atan2(v1[1] - v0[1], v1[0] - v0[0])) < 1e-3)

for name, g_, msg in (("unreachable room refused", (*m(150, 110), 0.0), "No route"),
                      ("goal in unexplored area refused", (*m(300, 100), 0.0), "too close"),
                      ("goal outside the map refused", (99.0, 99.0, 0.0), "outside")):
    try:
        planner.plan(grid, start, g_)
        check(name, False)
    except planner.PlanError as exc:
        check(name, msg in str(exc), str(exc))

near_wall = (*m(80, 302), 0.0)                           # robot standing 0.15 m from the wall
check("start next to a wall is snapped into open space", planner.plan(grid, near_wall, goal)["snapped_start"])


# -------------------------------------------------------------- executor
class FakeAPI:
    def __init__(self):
        self.sent, self.actions, self.n, self.fail_at = [], [], 0, None

    def map_image(self, map_id):
        return {"id": map_id, "name": "synthetic", "png": PNG, **META}

    def navigate_to(self, map_id, x, y, yaw, confirmed=False):
        assert confirmed
        self.n += 1
        self.sent.append((x, y, yaw))
        return str(self.n)

    def navigation_state(self, task_id="0"):
        if self.fail_at and int(task_id) == self.fail_at:
            return task_id, "FAILED"
        return task_id, "SUCCESS"

    def navigation_action(self, action, task_id, confirmed=False):
        self.actions.append(action)


navigator.POLL_S = 0.01


def make():
    tmp = Path(tempfile.mkdtemp())
    cfg = {"planner": "console", "plan_inflate_m": 0.45, "plan_via_max_m": 6.0, "read_only": False}
    api = FakeAPI()
    robot = Robot(cfg, api, LiveState(), BridgeState(), rooms.Rooms(tmp / "rooms.json"))
    robot.working = "1"
    return cfg, api, robot, navigator.Navigator(cfg, api, robot)


async def wait_done(nav, timeout=10):
    for _ in range(int(timeout / 0.02)):
        if not nav.busy():
            return
        await asyncio.sleep(0.02)


async def scenarios():
    stopA = {"name": "A", "x": goal[0], "y": goal[1], "yaw": goal[2], "dwell": 0.05}
    stopB = {"name": "B", "x": start[0] + 2, "y": start[1], "yaw": math.pi, "dwell": 0}

    cfg, api, robot, nav = make()
    robot.set_pose(*start, "set by operator")
    nav.start("tour", "demo", [stopA, stopB])
    await wait_done(nav)
    job = nav.public()
    check("tour completes", job["state"] == "done", f"{job['state']} {job['message']}")
    check("tour sends several via-points, in order, ending at each stop",
          len(api.sent) >= 4 and api.sent[-1][:2] == (round(stopB["x"], 3), round(stopB["y"], 3)), f"{len(api.sent)} sent")
    check("robot pose follows the arrivals", robot.pose and robot.pose["source"] == "reached B")

    cfg, api, robot, nav = make()
    nav.start("trip", "A", [stopA])                      # no pose known: goal goes straight to the robot planner
    await wait_done(nav)
    check("unknown start falls back to the robot planner", len(api.sent) == 1 and nav.public()["state"] == "done",
          str(api.sent))

    cfg, api, robot, nav = make()
    robot.set_pose(*start, "set by operator")
    api.fail_at = 2
    nav.start("trip", "A", [stopA])
    await wait_done(nav)
    check("robot failure ends the job and sends nothing more", nav.public()["state"] == "failed" and len(api.sent) == 2,
          nav.public()["message"])
    check("pose is forgotten after a failed leg", robot.pose is None)

    cfg, api, robot, nav = make()
    robot.set_pose(*start, "set by operator")
    orig = api.navigation_state
    api.navigation_state = lambda task_id="0": (task_id, "RUNNING")
    nav.start("trip", "A", [stopA])
    await asyncio.sleep(0.1)
    nav.cancel()
    await asyncio.sleep(0.1)
    api.navigation_state = orig
    check("cancel stops sending via-points", nav.public()["state"] == "cancelled" and len(api.sent) == 1, str(len(api.sent)))
    cfg, api, robot, nav = make()
    robot.set_pose(*start, "set by operator")
    slow_send = api.navigate_to

    def send_then_stop(*a, **k):                         # STOP pressed while the goal is in flight
        tid = slow_send(*a, **k)
        nav.cancel()
        return tid
    api.navigate_to = send_then_stop
    nav.start("trip", "A", [stopA])
    await wait_done(nav)
    await asyncio.sleep(0.05)
    check("goal sent during STOP is cancelled at once", api.actions == ["ActionCancel"] and len(api.sent) == 1, str(api.actions))
    api.navigate_to = slow_send
    try:
        nav.start("trip", "A", [stopA])
        nav.start("trip", "A", [stopA])
        check("second job refused while one runs", False)
    except Exception as exc:
        check("second job refused while one runs", "already running" in str(exc))
    nav.cancel()


asyncio.run(scenarios())
print(f"\n{sum(RESULTS)}/{len(RESULTS)} passed")
sys.exit(0 if all(RESULTS) else 1)
