"""A2 Ultra AimDK 2.1 HTTP JSON RPC. No motion is sent on construction."""
import json
import urllib.request
from urllib.parse import urlsplit


class RpcError(RuntimeError):
    pass


class AimDK21:
    def __init__(self, pnc_url, map_url, timeout=0.8):
        for url in (pnc_url, map_url):
            parsed = urlsplit(url)
            if parsed.scheme not in ("http", "https") or not parsed.hostname:
                raise ValueError("Configure valid pnc_url and map_url")
        self.pnc_url, self.map_url, self.timeout = pnc_url.rstrip("/"), map_url.rstrip("/"), timeout
        # Do not route onboard RPC through a desktop/environment proxy.
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def rpc(self, base, service, method, payload):
        req = urllib.request.Request(
            f"{base}/rpc/aimdk.protocol.{service}/{method}",
            data=json.dumps(payload).encode(), method="POST",
            headers={"Content-Type": "application/json", "timeout": str(int(self.timeout * 1000))})
        try:
            with self.opener.open(req, timeout=self.timeout) as response:
                result = json.loads(response.read(8_000_001))
        except Exception as exc:
            # A timed-out command may already have executed. Never automatically resubmit it.
            raise RpcError(f"{method}: response unavailable; outcome may be unknown: {exc}") from exc
        if not isinstance(result, dict):
            raise RpcError(f"{method}: invalid response")
        return result

    def current_map(self):
        r = self.rpc(self.map_url, "MappingService", "GetCurrentWorkingMap",
                     {"command": "MappingCommand_GET_CURRENT_WORKING_MAP"})
        value = r.get("data", {}).get("map_id")
        if value is None:
            raise RpcError("GetCurrentWorkingMap: missing map_id")
        return str(value)

    def points(self, map_id):
        r = self.rpc(self.map_url, "LocalizationService", "GetTopoMsgs",
                     {"command": "TopoCommand_GET_TOPO_MSG", "map_id": int(map_id)})
        points = r.get("data", {}).get("points")
        if not isinstance(points, list):
            raise RpcError("GetTopoMsgs: missing points")
        return points

    def command(self, method, task_id, **fields):
        r = self.rpc(self.pnc_url, "PncService", method, {"task_id": task_id, **fields})
        if r.get("state") != "CommonState_SUCCESS" or str(r.get("task_id")) != str(task_id):
            raise RpcError(f"{method}: rejected or task ID mismatch: {r}")

    def start(self, task_id, map_id, point_id):
        # Planned navigation retains the vendor planner/avoidance. Never use Direct/Precise modes here.
        self.command("PlanningNaviToGoal", task_id, map_id=int(map_id), target_id=int(point_id),
                     guide_line_id=0, ackerman_mode=False)

    def pause(self, task_id):
        self.command("ActionPause", task_id)

    def resume(self, task_id):
        self.command("ActionResume", task_id)

    def cancel(self, task_id):
        self.command("ActionCancel", task_id)

    def state(self, task_id):
        r = self.rpc(self.pnc_url, "PncService", "ActionGetState", {"task_id": task_id})
        if str(r.get("task_id")) != str(task_id):
            raise RpcError("ActionGetState: another task owns navigation")
        state = r.get("state", "").removeprefix("PncServiceState_")
        if state not in {"IDLE", "RUNNING", "PAUSED", "SUCCESS", "FAILED", "UNDEFINED"}:
            raise RpcError("Unknown navigation state")
        return state


class MockNavigation:
    def __init__(self):
        self.status, self.calls, self.task_id = "IDLE", [], None

    def current_map(self):
        return "1"

    def points(self, map_id):
        return [{"point_id": 1, "name": "Meeting room Alpha"}, {"point_id": 2, "name": "Reception"}]

    def start(self, task_id, map_id, point_id):
        self.calls.append(("start", task_id)); self.task_id = task_id; self.status = "RUNNING"

    def pause(self, task_id):
        self.calls.append(("pause", task_id)); self.status = "PAUSED"

    def resume(self, task_id):
        self.calls.append(("resume", task_id)); self.status = "RUNNING"

    def cancel(self, task_id):
        self.calls.append(("cancel", task_id)); self.status = "IDLE"

    def state(self, task_id):
        return self.status
