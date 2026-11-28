"""Guided trips and tours, driven by the console.

A job is a list of stops (waypoints with a heading). For each stop the console plans the route on the PC
(planner.py), then sends the via-points one at a time to the robot's own navigation (PlanningNaviToPose2D) and
waits until the robot reports SUCCESS before sending the next. The robot keeps doing the local obstacle
avoidance and it always knows its true position, so a stale start estimate only makes the route less direct.

Stop / pause / resume act on the robot task and on the job. Any failure ends the job and leaves the robot standing.
"""
import asyncio
import time

from . import errors, planner
from .aimdk import RpcError

POLL_S = 0.5
NAV_TIMEOUT_S = 240          # one via-point leg; the robot walks about 0.5 m/s
FAIL_REASONS = {
    "FAILED": "The robot's navigation reported FAILED: its planner found the goal blocked or unreachable, "
              "or the robot lost its localization.",
    "DROPPED": "The robot went back to idle without arriving - its emergency stop, a fault, "
               "or someone taking control with the remote ends the task.",
    "TIMEOUT": f"The robot did not arrive within {NAV_TIMEOUT_S // 60} minutes.",
}


class Navigator:
    def __init__(self, cfg, api, robot):
        self.cfg, self.api, self.robot = cfg, api, robot
        self.job = None
        self._task = None
        self._grids = {}

    # ------------------------------------------------------------ planning
    async def grid(self, map_id):
        key = (str(map_id), self.cfg.get("plan_inflate_m", 0.45))
        if key not in self._grids:
            mv = await self.robot.map_view(map_id)
            self._grids = {key: await asyncio.to_thread(planner.Grid, mv["png"], mv["meta"], key[1])}
        return self._grids[key]

    async def plan_to(self, stop, start=None):
        """Plan from the robot's estimated pose (or `start`) to a stop. Raises PlanError."""
        start = start or self.robot.pose_estimate()
        if not start:
            raise planner.PlanError("Robot position unknown - set it on the map (Navigation page)")
        g = await self.grid(self.robot.working)
        res = await asyncio.to_thread(planner.plan, g, (start["x"], start["y"], start["yaw"]),
                                      (stop["x"], stop["y"], stop.get("yaw", 0.0)), self.cfg.get("plan_via_max_m", 10.0))
        res["start"] = start
        return res

    # ---------------------------------------------------------------- jobs
    def busy(self):
        return bool(self.job and self.job["state"] in ("planning", "running", "paused", "dwell"))

    def public(self):
        if not self.job:
            return None
        j = dict(self.job)
        j.pop("cancel", None)
        j["elapsed"] = (j["ended"] or time.time()) - j["started"]
        return j

    def start(self, kind, name, stops):
        if self.busy():
            raise RpcError("A trip is already running - stop it first")
        self.job = {"kind": kind, "name": name, "stops": stops, "stop_i": 0, "via_i": 0, "leg": None,
                    "state": "planning", "message": "", "started": time.time(), "ended": None, "task_id": None,
                    "paused": False, "cancel": False, "mode": self.cfg.get("planner", "console")}
        self._task = asyncio.create_task(self._run(self.job))
        return self.job

    def cancel(self, reason="Stopped by the operator"):
        if self.busy():
            self.job["cancel"] = True
            self._finish(self.job, "cancelled", reason)

    def set_paused(self, paused):
        if self.busy():
            self.job["paused"] = paused
            self.job["state"] = "paused" if paused else "running"

    def _finish(self, job, state, message, reason="", hint=""):
        if job.get("ended"):
            return
        job["state"], job["message"], job["ended"] = state, message, time.time()
        job["reason"], job["hint"] = reason, hint
        t = self.robot.trip
        if t and not t.get("ended"):
            t["ended"], t["state"] = time.time(), {"done": "SUCCESS", "cancelled": "CANCELLED"}.get(state, "FAILED")

    async def _wait(self, job, task_id):
        """Wait for the robot to finish one navigation task: 'SUCCESS', 'FAILED', 'DROPPED', 'TIMEOUT' or 'cancelled'."""
        t0, idle_since = time.time(), None
        while True:
            if job["cancel"]:
                return "cancelled"
            await asyncio.sleep(POLL_S)
            try:
                tid, st = await asyncio.to_thread(self.api.navigation_state, task_id)
            except RpcError:
                continue                                    # keep waiting; STOP still works
            if st == "SUCCESS":
                return "SUCCESS"
            if st == "FAILED":
                return "FAILED"
            if st == "PAUSED" or job["paused"]:
                t0 = time.time() - min(time.time() - t0, NAV_TIMEOUT_S - 30)   # don't time out while paused
                continue
            if st == "IDLE":
                idle_since = idle_since or time.time()
                if time.time() - idle_since > 4:
                    return "DROPPED"                        # robot went back to idle without arriving
            else:
                idle_since = None
            if time.time() - t0 > NAV_TIMEOUT_S:
                return "TIMEOUT"

    async def _run(self, job):
        robot, api = self.robot, self.api
        try:
            n = len(job["stops"])
            for i, stop in enumerate(job["stops"]):
                job["stop_i"], job["via_i"], job["state"] = i, 0, "planning"
                if job["mode"] == "console":
                    try:
                        leg = await self.plan_to(stop)
                    except planner.PlanError as exc:
                        if robot.pose_estimate():
                            raise
                        leg = {"path": [], "via": [(stop["x"], stop["y"], stop.get("yaw", 0.0))], "length": None,
                               "note": f"{exc} - sent straight to the robot's planner"}
                else:
                    leg = {"path": [], "via": [(stop["x"], stop["y"], stop.get("yaw", 0.0))], "length": None}
                job["leg"] = leg
                for j, (x, y, yaw) in enumerate(leg["via"]):
                    if job["cancel"]:
                        return
                    job["via_i"], job["state"] = j, "paused" if job["paused"] else "running"
                    tid = await asyncio.to_thread(api.navigate_to, robot.working, x, y, yaw, confirmed=True)
                    job["task_id"] = tid
                    if job["cancel"]:                       # STOP arrived while this goal was being sent
                        await asyncio.to_thread(api.navigation_action, "ActionCancel", tid, confirmed=True)
                        return
                    robot.start_trip({"name": stop["name"], "x": stop["x"], "y": stop["y"]}, tid)
                    result = await self._wait(job, tid)
                    if result == "cancelled":
                        return
                    if result != "SUCCESS":
                        robot.forget_pose("navigation did not finish")
                        where = f"via-point {j + 1} on the way to {stop['name']}" if j < len(leg["via"]) - 1 else stop["name"]
                        self._finish(job, "failed", f"The robot did not reach {where}. It stands where it stopped.",
                                     reason=FAIL_REASONS.get(result, f"The robot reported {result}."),
                                     hint="Check the way is clear and the robot is still localized and standing (STAND_DEFAULT), "
                                          "then set its position again if needed and retry.")
                        return
                    robot.set_pose(x, y, yaw, f"reached {stop['name']}" if j == len(leg["via"]) - 1 else "reached via-point")
                if i < n - 1 and stop.get("dwell", 0) > 0:
                    job["state"] = "dwell"
                    until = time.time() + float(stop["dwell"])
                    while time.time() < until:
                        if job["cancel"]:
                            return
                        await asyncio.sleep(0.25)
            self._finish(job, "done", f"Arrived at {job['stops'][-1]['name']}")
        except planner.PlanError as exc:
            info = errors.explain(str(exc))
            self._finish(job, "failed", f"No route to {job['stops'][job['stop_i']]['name']}.", info["reason"], info["hint"])
        except RpcError as exc:
            info = errors.explain(str(exc), exc.robot_code, command=True)
            self._finish(job, "failed", f"The robot didn't take the goal for {job['stops'][job['stop_i']]['name']}.",
                         info["reason"], info["hint"])
        except Exception as exc:  # never leave a job hanging
            self._finish(job, "failed", "The trip stopped because of an internal error in the console.",
                         f"{exc.__class__.__name__}: {exc}", "Check the console window for details and try again.")
