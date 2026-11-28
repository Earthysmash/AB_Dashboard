"""AimDK HTTP JSON-RPC client for the X2 (standard library only).

Every call is allow-listed. READ calls run freely. CONTROL calls change the robot and are only sent
with confirmed=True (the UI asks the operator first), never in read-only mode, and are logged.
Nothing for joints / kinematics is allowed.
"""
import json
import threading
import time
import urllib.error
import urllib.request
from collections import deque

READ = {
    ("MappingService", "GetStoredMapNames"), ("MappingService", "GetCurrentWorkingMap"),
    ("MappingService", "Get2DWholeMap"), ("LocalizationService", "GetTopoMsgs"),
    ("SLAMLocalizationService", "SLAMGetCurrentLocalizationState"), ("PncService", "ActionGetState"),
}
CONTROL = {
    ("MappingService", "StartMapping"), ("MappingService", "StopMapping"),
    ("MappingService", "SetCurrentWorkingMap"),
    ("RelocalizationService", "StartGlobalRelocalization"), ("RelocalizationService", "StopGlobalRelocalization"),
    ("PncService", "PlanningNaviToPose2D"), ("PncService", "ActionPause"),
    ("PncService", "ActionResume"), ("PncService", "ActionCancel"),
}
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class RpcError(Exception):
    def __init__(self, message, robot_code=None):
        super().__init__(message)
        self.robot_code = robot_code      # set when the robot answered but declined (e.g. "No map is Stored")


class ActivityLog:
    """Every command sent to the robot, newest last (shown in Settings)."""

    def __init__(self, path=None, size=300):
        self.items, self.path, self.lock = deque(maxlen=size), path, threading.Lock()

    def add(self, kind, text):
        line = f"{time.strftime('%H:%M:%S')}  {kind:8} {text}"
        with self.lock:
            self.items.append(line)
        if self.path:
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with self.path.open("a", encoding="utf-8") as f:
                    f.write(time.strftime("%Y-%m-%d ") + line + "\n")
            except OSError:
                pass

    def lines(self):
        with self.lock:
            return list(self.items)


class AimDK:
    def __init__(self, cfg, log: ActivityLog):
        self.cfg, self.log = cfg, log

    def _target(self, service):
        if service == "PncService":
            return f"{self.cfg['api_host']}:{self.cfg['pnc_port']}"
        if service == "SLAMLocalizationService":
            return self.cfg["loc_state"]
        return f"{self.cfg['api_host']}:{self.cfg['map_port']}"

    # ------------------------------------------------------------------ core
    def call(self, service, method, body=None, *, confirmed=False, timeout=10):
        key = (service, method)
        control = key in CONTROL
        if key not in READ and not control:
            raise RpcError(f"{service}/{method} is not allowed by this console")
        if control and self.cfg.get("read_only"):
            raise RpcError("Read-only mode is on (Settings) - command not sent")
        if control and not confirmed:
            raise RpcError("Command needs operator confirmation")
        target = self._target(service)
        url = f"http://{target}/rpc/aimdk.protocol.{service}/{method}"
        data = json.dumps(body or {}).encode()
        req = urllib.request.Request(url, data=data, method="POST", headers={"Content-Type": "application/json"})
        if control:
            self.log.add("COMMAND", f"{service}/{method} {data.decode()[:200]}")
        try:
            with NO_PROXY.open(req, timeout=timeout) as resp:
                raw = resp.read(32 * 1024 * 1024)
        except urllib.error.HTTPError as exc:
            msg = exc.read(400).decode(errors="replace")
            if control:
                self.log.add("FAILED", f"{method}: HTTP {exc.code} from {target} {msg}")
            raise RpcError(f"{method}: HTTP {exc.code} from {target} {msg}") from exc
        except Exception as exc:
            reason = getattr(exc, "reason", exc)            # URLError wraps the socket error
            if control:
                self.log.add("FAILED", f"{method}: {reason} at {target} (outcome unknown - not retried)")
            raise RpcError(f"{method}: robot unreachable at {target} ({reason})") from exc
        try:
            out = json.loads(raw)
        except ValueError as exc:
            raise RpcError(f"{method}: invalid response") from exc
        code = str(out.get("header", {}).get("code", "0"))
        if code != "0":
            if control:
                self.log.add("DECLINED", f"{method}: code {code} {out['header'].get('msg', '')}")
            raise RpcError(f"{method}: {out['header'].get('msg') or 'robot code ' + code}", robot_code=code)
        state = out.get("state")
        if control and service == "PncService" and state and state != "CommonState_SUCCESS":
            self.log.add("DECLINED", f"{method}: {state}")
            raise RpcError(f"{method}: robot answered {state}", robot_code=state)
        if control:
            self.log.add("OK", f"{method}")
        return out

    # ------------------------------------------------------------------ maps
    def list_maps(self):
        try:
            out = self.call("MappingService", "GetStoredMapNames", {"command": "MappingCommand_GET_STORED_MAP_NAME"})
        except RpcError as exc:
            if exc.robot_code:          # the robot answered, e.g. "no map is stored": not a connection problem
                return []
            raise
        maps = out.get("data", {}).get("map_lists", []) or []
        return [{"id": str(m.get("map_id")), "name": m.get("map_name") or str(m.get("map_id")),
                 "index": m.get("map_index")} for m in maps]

    def working_map(self):
        try:
            out = self.call("MappingService", "GetCurrentWorkingMap", {"command": "MappingCommand_GET_CURRENT_WORKING_MAP"})
        except RpcError as exc:
            if exc.robot_code:          # robot answered: no working map
                return None
            raise
        mid = out.get("data", {}).get("map_id")
        return str(mid) if mid not in (None, "", "0") else None

    def map_image(self, map_id):
        import base64
        out = self.call("MappingService", "Get2DWholeMap",
                        {"command": "MappingCommand_GET_2D_WHOLE_MAP", "map_id": str(map_id)}, timeout=30)
        d = out.get("data", {})
        b64 = str(d.get("map_data") or "")
        if b64.startswith("data:"):
            b64 = b64.split(",", 1)[1]
        return {"id": str(d.get("map_id", map_id)), "name": d.get("map_name", ""), "png": base64.b64decode(b64),
                "w": int(d.get("width", 0)), "h": int(d.get("height", 0)), "res": float(d.get("resolution", 20) or 20),
                "ox": float(d.get("origin_x", 0)), "oy": float(d.get("origin_y", 0))}

    def start_mapping(self, confirmed=False):
        return self.call("MappingService", "StartMapping", {"command": "MappingCommand_START_MAPPING"}, confirmed=confirmed)

    def save_mapping(self, name, confirmed=False):
        out = self.call("MappingService", "StopMapping", {"command": "MappingCommand_SAVING_MAP", "map_name": name},
                        confirmed=confirmed, timeout=150)
        mid = out.get("data", {}).get("map_id")
        return str(mid) if mid else None

    def set_working_map(self, map_id, confirmed=False):
        self.call("MappingService", "SetCurrentWorkingMap",
                  {"command": "MappingCommand_SET_CURRENT_WORKING_MAP", "map_id": str(map_id)}, confirmed=confirmed)
        return self.working_map() == str(map_id)

    # --------------------------------------------------------- localization
    def start_relocalization(self, map_id, confirmed=False):
        return self.call("RelocalizationService", "StartGlobalRelocalization",
                         {"command": "RelocalizationCommand_GLOBAL_START", "map_id": str(map_id)}, confirmed=confirmed, timeout=30)

    def stop_relocalization(self, map_id, confirmed=False):
        return self.call("RelocalizationService", "StopGlobalRelocalization",
                         {"command": "RelocalizationCommand_GLOBAL_STOP", "map_id": str(map_id)}, confirmed=confirmed)

    def localization_running(self):
        return bool(self.call("SLAMLocalizationService", "SLAMGetCurrentLocalizationState", {}).get("isRunning"))

    # ------------------------------------------------------------ navigation
    def navigate_to(self, map_id, x, y, yaw, confirmed=False):
        """PlanningNaviToPose2D keeps the robot's planner and obstacle avoidance. Returns the task id."""
        out = self.call("PncService", "PlanningNaviToPose2D", {
            "task_id": 0, "map_id": int(map_id),
            "pose": {"position": {"x": round(float(x), 3), "y": round(float(y), 3)}, "angle": round(float(yaw), 4)},
        }, confirmed=confirmed)
        return str(out.get("task_id", "0"))

    def navigation_state(self, task_id="0"):
        out = self.call("PncService", "ActionGetState", {"task_id": int(task_id or 0)})
        return str(out.get("task_id", "0")), str(out.get("state", "PncServiceState_UNDEFINED")).replace("PncServiceState_", "")

    def navigation_action(self, action, task_id, confirmed=False):
        assert action in ("ActionPause", "ActionResume", "ActionCancel")
        return self.call("PncService", action, {"task_id": int(task_id)}, confirmed=confirmed)
