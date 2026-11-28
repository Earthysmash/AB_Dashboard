"""JSON API + the React web UI (web/dist) for the X2 Reception Console.

Safety (enforced here on the server, not only in the browser):
- run.py binds to 127.0.0.1 only, and every /api request must carry a localhost Host header (no DNS rebinding);
- every POST/DELETE needs the X-X2-Console header - browsers cannot add it cross-site because CORS is off;
- every robot command also needs "X-X2-Confirm: yes", which the UI sends only after the operator confirms a dialog
  (STOP is the one exception the UI sends at once);
- commands still pass AimDK's allow-list, the read-only switch and the activity log (aimdk.py);
- Go is refused here unless every readiness check passes.
"""
import asyncio
import math
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response

from . import __version__, config, errors, mapview, planner, rooms
from .aimdk import RpcError
from .bridge import CAMERAS, run_bridge
from .navigator import Navigator
from .robot import RELOC_TIMEOUT_S

WEB_DIST = config.APP_DIR / "web" / "dist"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]"}
MAX_PATH, MAX_POINTS = 4000, 3000


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status, self.message = status, message


def _hostname(value):
    value = (value or "").split("://", 1)[-1].split("/", 1)[0]
    if value.startswith("["):
        return value.split("]", 1)[0] + "]"
    return value.rsplit(":", 1)[0] if ":" in value else value


def _thin(seq, limit):
    seq = list(seq)
    if len(seq) <= limit:
        return seq
    step = len(seq) / limit
    return [seq[int(i * step)] for i in range(limit)]


def create_app(cfg, api, robot, log, start_live=None, background=True, navigator=None, routes=None):
    """start_live() starts the MQTT subscriber; background=False (tests) runs no poller, bridge or MQTT."""
    tasks, png_cache = [], {}
    nav = navigator or Navigator(cfg, api, robot)
    routes = routes or rooms.Routes(config.DATA_DIR / "routes.json")

    @asynccontextmanager
    async def lifespan(_app):
        # Windows: a browser tab closing mid-request makes asyncio print a ConnectionResetError traceback. Harmless; hide it.
        loop = asyncio.get_running_loop()
        default = loop.get_exception_handler()

        def quiet(lp, ctx):
            if isinstance(ctx.get("exception"), (ConnectionResetError, ConnectionAbortedError)):
                return
            if default:
                default(lp, ctx)
            else:
                lp.default_exception_handler(ctx)
        loop.set_exception_handler(quiet)
        if background:
            if start_live:
                start_live()
            tasks.append(asyncio.create_task(robot.poll_forever()))
            tasks.append(asyncio.create_task(run_bridge(robot.bridge, lambda: cfg["bridge_url"])))
        yield
        for t in tasks:
            t.cancel()

    app = FastAPI(title="X2 Reception Console", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    # ------------------------------------------------------------------ guard
    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            refusal = None
            if _hostname(request.headers.get("host")) not in LOCAL_HOSTS:
                refusal = "Only local access is allowed"
            elif request.method not in ("GET", "HEAD"):
                origin = request.headers.get("origin")
                if request.headers.get("x-x2-console") != "1":
                    refusal = "Missing X-X2-Console header"
                elif origin and _hostname(origin) not in LOCAL_HOSTS:
                    refusal = "Cross-site request refused"
            if refusal:
                await request.body()     # read it first: answering early resets the connection on Windows
                return JSONResponse({"ok": False, "error": refusal}, status_code=403)
        return await call_next(request)

    ROUTE_TITLES = {
        ("POST", "/api/rooms"): "Couldn't save the waypoint", ("DELETE", "/api/rooms"): "Couldn't delete the waypoint",
        ("POST", "/api/rooms/update"): "Couldn't update the waypoint", ("POST", "/api/routes"): "Couldn't save the tour",
        ("DELETE", "/api/routes"): "Couldn't delete the tour", ("POST", "/api/pose"): "Couldn't set the robot position",
        ("POST", "/api/settings"): "Couldn't save the settings", ("GET", "/api/plan"): "No route to that waypoint",
    }

    def title_for(request: Request):
        action = request.path_params.get("action") if request.url.path.startswith("/api/cmd/") else None
        if action:
            return errors.TITLES.get(action, f"Couldn't run {action}")
        if request.url.path.startswith("/api/maps/"):
            return "Couldn't load the map"
        return ROUTE_TITLES.get((request.method, request.url.path), "Something went wrong")

    def failure(request, status, msg, robot_code=None):
        command = request.url.path.startswith("/api/cmd/")
        info = errors.describe(msg, title_for(request), robot_code, command=command)
        return JSONResponse({"ok": False, "error": msg, "robot_code": robot_code, **info}, status_code=status)

    @app.exception_handler(RpcError)
    async def rpc_error(request, exc: RpcError):
        msg = str(exc)
        status = 403 if ("Read-only" in msg or "not allowed" in msg or "confirmation" in msg) else 502
        return failure(request, status, msg, exc.robot_code)

    @app.exception_handler(ApiError)
    async def api_error(request, exc: ApiError):
        return failure(request, exc.status, exc.message)

    def ok(message, **extra):
        return {"ok": True, "message": message, **extra}

    async def body_of(request):
        try:
            data = await request.json()
        except ValueError:
            data = {}
        return data if isinstance(data, dict) else {}

    # ------------------------------------------------------------------ state
    @app.get("/api/state")
    def state():
        now = time.time()
        snap = robot.live.snapshot()
        loc_id, loc_name = robot.localized_map()
        trip = dict(robot.trip) if robot.trip else None
        if trip:
            trip["elapsed"] = (trip["ended"] or now) - trip["started"]
        reloc = dict(robot.reloc) if robot.reloc else None
        if reloc:
            reloc["elapsed"] = (reloc["ended"] or now) - reloc["started"]
        rt = robot.live_map()
        realtime = None
        if rt:
            pos = mapview.px_to_m(rt["robot"][0], rt["robot"][1], rt) if rt.get("robot") else None
            realtime = {k: rt[k] for k in ("w", "h", "res", "ox", "oy")} | {
                "robot": rt.get("robot"), "robot_m": pos, "path_len": len(rt["path"]), "at": snap["realtime_at"]}
        b = robot.bridge
        battery = snap["battery"]
        return {
            "version": __version__, "now": now, "read_only": bool(cfg["read_only"]),
            "api": {"ok": robot.api_ok, "error": robot.api_error,
                    **(errors.explain(robot.api_error) if robot.api_ok is False else {})},
            "live": {"status": snap["status"], "error": snap["error"], "channels": len(snap["channels"]),
                     **(errors.explain(snap["error"]) if snap["status"] == "offline" and snap["error"] else {})},
            "mode": snap["mode"], "control": snap["control"], "robot_state": snap["robot_state"],
            "battery": None if battery is None else float(battery),
            "main_state": robot.main_state(), "slam_state": robot.slam_state(), "loc_running": robot.loc_running,
            "build_progress": snap["build_progress"],
            "localized": {"id": loc_id, "name": loc_name or (robot.map_name(loc_id) if loc_id else "")},
            "working": {"id": robot.working, "name": robot.map_name(robot.working) if robot.working else ""},
            "maps": [{"id": m["id"], "name": m["name"]} for m in robot.maps],
            "nav": {"state": robot.nav_state, "task": robot.nav_task},
            "trip": trip, "reloc": reloc, "reloc_timeout": RELOC_TIMEOUT_S,
            "readiness": [{"ok": bool(o), "text": t} for o, t in robot.readiness()],
            "ready": robot.ready_to_guide() and not nav.busy(),
            "pose": robot.pose_estimate(), "pose_note": robot.pose_note,
            "job": nav.public(), "planner": cfg.get("planner", "console"),
            "realtime": realtime,
            "bridge": {
                "status": b.status, "detail": b.detail, "robot_topics": b.robot_topics,
                "cameras": [{"id": i, "name": n, "age": (now - b.frames[n][1]) if n in b.frames else None}
                            for i, n in enumerate(CAMERAS)],
                "lidar": {"points": len(b.lidar[0]), "frame": b.lidar[2], "age": now - b.lidar[1]} if b.lidar else None,
            },
            "history": robot.history[-360:],
        }

    @app.get("/api/log")
    def activity():
        return {"lines": log.lines()}

    # ------------------------------------------------------------------- maps
    @app.get("/api/maps/{map_id}/meta")
    async def map_meta(map_id: str):
        mv = await robot.map_view(map_id)
        return mv["meta"]

    @app.get("/api/maps/{map_id}/image")
    async def map_image(map_id: str, theme: str = "light"):
        key = (map_id, theme)
        if key not in png_cache:
            mv = await robot.map_view(map_id)
            png_cache[key] = await asyncio.to_thread(lambda: mapview.png_bytes(mapview.recolor(mv["png"], theme)))
        return Response(png_cache[key], media_type="image/png", headers={"Cache-Control": "max-age=3600"})

    @app.get("/api/live/image")
    def live_image(theme: str = "light"):
        rt = robot.live_map()
        if not rt:
            raise ApiError(404, "No live map (the robot sends one only while mapping)")
        return Response(mapview.png_bytes(mapview.recolor(rt["png"], theme)), media_type="image/png",
                        headers={"Cache-Control": "no-store"})

    @app.get("/api/live/overlay")
    def live_overlay():
        rt = robot.live_map()
        if not rt:
            return {"live": False}
        return {"live": True, "meta": {k: rt[k] for k in ("w", "h", "res", "ox", "oy")}, "robot": rt.get("robot"),
                "path": _thin(rt["path"], MAX_PATH), "points": _thin(rt["points"], MAX_POINTS)}

    # ------------------------------------------------------------------ rooms
    @app.get("/api/rooms")
    def rooms_list(map_id: str = ""):
        mid = map_id or robot.working
        return {"map_id": mid, "rooms": robot.rooms.list(mid) if mid else []}

    @app.post("/api/rooms")
    async def rooms_add(request: Request):
        d = await body_of(request)
        mid = str(d.get("map_id") or robot.working or "")
        if not mid:
            raise ApiError(400, "Set a working map first")
        try:
            x, y, yaw = float(d["x"]), float(d["y"]), math.radians(float(d.get("yaw_deg") or 0))
            robot.rooms.add(mid, str(d.get("name", "")), x, y, yaw)
        except (KeyError, TypeError, ValueError) as exc:
            raise ApiError(400, str(exc) if isinstance(exc, ValueError) else "Room needs name, x and y") from exc
        return ok(f"Room {str(d.get('name', '')).strip()} saved")

    @app.delete("/api/rooms")
    def rooms_delete(name: str, map_id: str = ""):
        mid = map_id or robot.working
        if not mid:
            raise ApiError(400, "No working map")
        robot.rooms.remove(mid, name)
        return ok(f"Room {name} deleted")

    @app.post("/api/rooms/update")
    async def rooms_update(request: Request):
        d = await body_of(request)
        mid = str(d.get("map_id") or robot.working or "")
        try:
            robot.rooms.update(mid, str(d["old_name"]), str(d.get("name", d["old_name"])), float(d["x"]), float(d["y"]),
                               math.radians(float(d.get("yaw_deg") or 0)))
        except (KeyError, TypeError) as exc:
            raise ApiError(400, "Waypoint needs old_name, x and y") from exc
        except ValueError as exc:
            raise ApiError(400, str(exc)) from exc
        return ok(f"Waypoint {str(d.get('name', d['old_name'])).strip()} updated")

    # ------------------------------------------------------- tours (routes)
    @app.get("/api/routes")
    def routes_list(map_id: str = ""):
        mid = map_id or robot.working
        return {"map_id": mid, "routes": routes.list(mid) if mid else []}

    @app.post("/api/routes")
    async def routes_save(request: Request):
        d = await body_of(request)
        mid = str(d.get("map_id") or robot.working or "")
        if not mid:
            raise ApiError(400, "Set a working map first")
        try:
            routes.save(mid, str(d.get("name", "")), list(d.get("stops") or []), d.get("old_name"))
        except (TypeError, ValueError, AttributeError) as exc:
            raise ApiError(400, str(exc)) from exc
        return ok(f"Tour {str(d.get('name', '')).strip()} saved")

    @app.delete("/api/routes")
    def routes_delete(name: str, map_id: str = ""):
        mid = map_id or robot.working
        if not mid:
            raise ApiError(400, "No working map")
        routes.remove(mid, name)
        return ok(f"Tour {name} deleted")

    # ------------------------------------------------- robot pose + planning
    @app.post("/api/pose")
    async def pose_set(request: Request):
        """Tell the console where the robot stands (planning start). Local only - nothing is sent to the robot."""
        d = await body_of(request)
        if not robot.working:
            raise ApiError(400, "Set a working map first")
        try:
            robot.set_pose(float(d["x"]), float(d["y"]), math.radians(float(d.get("yaw_deg") or 0)), "set by operator")
        except (KeyError, TypeError, ValueError) as exc:
            raise ApiError(400, "Pose needs x, y and yaw_deg") from exc
        return ok("Robot position set for route planning")

    @app.delete("/api/pose")
    def pose_forget():
        robot.forget_pose("cleared by operator")
        return ok("Robot position cleared")

    def find_room(name):
        room = next((r for r in robot.rooms.list(robot.working) if r["name"] == name), None)
        if not room:
            raise ApiError(404, f"Waypoint {name} is not on the working map")
        return room

    @app.get("/api/plan")
    async def plan_preview(to: str):
        """Route preview from the robot's estimated position to a waypoint. Sends nothing to the robot."""
        if not robot.working:
            raise ApiError(400, "No working map")
        room = find_room(to)
        try:
            res = await nav.plan_to(room)
        except planner.PlanError as exc:
            raise ApiError(409, str(exc)) from exc
        except RpcError as exc:
            raise ApiError(502, f"Map not available: {exc}") from exc
        return {"ok": True, "to": room} | res

    # --------------------------------------------------------------- commands
    def active_trip():
        t = robot.trip
        return t if t and not t.get("ended") else None

    @app.post("/api/cmd/{action}")
    async def command(action: str, request: Request):
        d = await body_of(request)
        if request.headers.get("x-x2-confirm") != "yes":
            raise ApiError(403, "Command needs operator confirmation")

        if action == "start-mapping":
            await asyncio.to_thread(api.start_mapping, confirmed=True)
            return ok("Mapping started")

        if action == "discard-mapping":
            await asyncio.to_thread(api.call, "MappingService", "StopMapping",
                                    {"command": "MappingCommand_STOP_MAPPING"}, confirmed=True)
            return ok("Mapping discarded")

        if action == "save-mapping":
            name = str(d.get("name", "")).strip()
            if not 1 <= len(name) <= 40:
                raise ApiError(400, "Map name: 1-40 characters")
            mid = await asyncio.to_thread(api.save_mapping, name, confirmed=True)
            try:
                robot.maps = await asyncio.to_thread(api.list_maps)
            except RpcError:
                pass
            mid = mid or next((m["id"] for m in robot.maps if m["name"] == name), None)
            return ok(f"Saved as {name}", map_id=mid)

        if action == "set-working":
            mid = str(d.get("map_id") or "")
            if not mid:
                raise ApiError(400, "map_id is required")
            verified = await asyncio.to_thread(api.set_working_map, mid, confirmed=True)
            robot.working = mid if verified else await asyncio.to_thread(api.working_map)
            if verified:
                return ok(f"Working map is now {robot.map_name(mid)}", verified=True)
            return ok(f"Robot accepted but reports working map {robot.working}", verified=False)

        if action == "relocalize":
            mid = str(d.get("map_id") or robot.working or "")
            if not mid:
                raise ApiError(400, "No working map - set one first")
            if mid != robot.working:
                raise ApiError(400, "Set it as the working map first")
            await asyncio.to_thread(api.start_relocalization, mid, confirmed=True)
            robot.start_reloc(mid)
            return ok("Relocalization started")

        if action == "stop-reloc":
            mid = (robot.reloc or {}).get("map_id") or robot.working
            if not mid:
                raise ApiError(400, "No working map")
            await asyncio.to_thread(api.stop_relocalization, mid, confirmed=True)
            if robot.reloc and not robot.reloc.get("ended"):
                robot.reloc["ended"], robot.reloc["result"] = time.time(), "stopped"
            return ok("Relocalization stopped")

        if action in ("navigate", "tour"):
            if cfg.get("read_only"):
                raise ApiError(403, "Read-only mode is on (Settings) - command not sent")
            if nav.busy():
                raise ApiError(409, "A trip is already running - stop it first")
            if not robot.ready_to_guide():
                missing = [t for o, t in robot.readiness() if not o]
                raise ApiError(409, "Not ready: " + "; ".join(missing))
            if action == "navigate":
                room = find_room(str(d.get("room", "")))
                stops, label = [dict(room, dwell=0)], room["name"]
            else:
                route = next((r for r in routes.list(robot.working) if r["name"] == str(d.get("route", ""))), None)
                if not route:
                    raise ApiError(404, f"Tour {d.get('route')} is not on the working map")
                stops = [dict(find_room(s["waypoint"]), dwell=s.get("dwell", 0)) for s in route["stops"]]
                label = route["name"]
            nav.start("trip" if action == "navigate" else "tour", label, stops)
            return ok(f"Guiding to {label}" if action == "navigate" else f"Tour {label} started")

        if action in ("nav-pause", "nav-resume"):
            t = active_trip()
            if not t:
                raise ApiError(409, "No guided trip is running")
            method = "ActionPause" if action == "nav-pause" else "ActionResume"
            await asyncio.to_thread(api.navigation_action, method, t["task_id"], confirmed=True)
            nav.set_paused(action == "nav-pause")
            return ok("Paused" if action == "nav-pause" else "Resumed")

        if action == "nav-cancel":
            t = active_trip()
            job_tid = nav.job.get("task_id") if nav.busy() else None
            tid = job_tid or (t["task_id"] if t else robot.nav_task)   # read the running task BEFORE cancelling
            nav.cancel()                                     # stop sending via-points
            await asyncio.to_thread(api.navigation_action, "ActionCancel", tid, confirmed=True)
            if t and not t.get("ended"):
                t["ended"], t["state"] = time.time(), "CANCELLED"
            return ok("Stop sent")

        if action == "relocalize-at":
            # The X2's relocalize-with-pose request is not confirmed yet (read-only check: C:\X2\inspect\inspect8.sh),
            # so: remember the operator's pose for route planning, and run the robot's documented global relocalization.
            if not robot.working:
                raise ApiError(400, "No working map - set one first")
            try:
                x, y, yaw = float(d["x"]), float(d["y"]), math.radians(float(d.get("yaw_deg") or 0))
            except (KeyError, TypeError, ValueError) as exc:
                raise ApiError(400, "Pose needs x, y and yaw_deg") from exc
            await asyncio.to_thread(api.start_relocalization, robot.working, confirmed=True)
            robot.start_reloc(robot.working)
            robot.set_pose(x, y, yaw, "set by operator")
            return ok("Relocalization started; your position is used as the route start")

        raise ApiError(404, f"Unknown command {action}")

    # --------------------------------------------------------------- settings
    FIELDS = ("read_only", "api_host", "map_port", "pnc_port", "loc_state", "mqtt", "bridge_url",
              "planner", "plan_inflate_m", "plan_via_max_m")

    @app.get("/api/settings")
    def settings_get():
        return {k: cfg[k] for k in FIELDS} | {"version": __version__, "data_dir": str(config.DATA_DIR)}

    @app.post("/api/settings")
    async def settings_set(request: Request):
        d = await body_of(request)
        try:
            new = {
                "read_only": bool(d.get("read_only", cfg["read_only"])),
                "api_host": str(d.get("api_host", cfg["api_host"])).strip(),
                "map_port": int(d.get("map_port", cfg["map_port"])),
                "pnc_port": int(d.get("pnc_port", cfg["pnc_port"])),
                "loc_state": str(d.get("loc_state", cfg["loc_state"])).strip(),
                "mqtt": str(d.get("mqtt", cfg["mqtt"])).strip(),
                "bridge_url": str(d.get("bridge_url", cfg["bridge_url"])).strip(),
                "planner": str(d.get("planner", cfg["planner"])),
                "plan_inflate_m": float(d.get("plan_inflate_m", cfg["plan_inflate_m"])),
                "plan_via_max_m": float(d.get("plan_via_max_m", cfg["plan_via_max_m"])),
            }
        except (TypeError, ValueError) as exc:
            raise ApiError(400, f"Invalid setting: {exc}") from exc
        if not new["api_host"] or not 0 < new["map_port"] < 65536 or not 0 < new["pnc_port"] < 65536:
            raise ApiError(400, "Robot API host and ports are required")
        if new["planner"] not in ("console", "robot"):
            raise ApiError(400, "Planner must be 'console' or 'robot'")
        if not 0.3 <= new["plan_inflate_m"] <= 1.5 or not 2.0 <= new["plan_via_max_m"] <= 30.0:
            raise ApiError(400, "Wall clearance 0.3-1.5 m, longest leg 2-30 m")
        cfg.update(new)
        config.save(cfg)
        return ok("Settings saved")

    # ---------------------------------------------------------------- sensors
    @app.get("/api/camera/{index}")
    def camera(index: int):
        names = list(CAMERAS)
        if not 0 <= index < len(names) or names[index] not in robot.bridge.frames:
            raise ApiError(404, "No frame")
        return Response(robot.bridge.frames[names[index]][0], media_type="image/jpeg", headers={"Cache-Control": "no-store"})

    @app.get("/api/lidar.png")
    def lidar():
        if not robot.bridge.lidar:
            raise ApiError(404, "No LiDAR data")
        img = mapview.lidar_image(robot.bridge.lidar[0])
        return Response(mapview.png_bytes(img), media_type="image/png", headers={"Cache-Control": "no-store"})

    # ------------------------------------------------------------- web UI
    @app.get("/{path:path}", include_in_schema=False)
    def web(path: str):
        if path.startswith("api/"):
            raise ApiError(404, "Not found")
        index = WEB_DIST / "index.html"
        if not index.exists():
            return HTMLResponse("<h2>X2 Reception Console</h2><p>The web UI is not built. Run <code>npm run build</code> "
                                "in <code>web/</code> (needs Node.js).</p>",
                                status_code=503)
        target = (WEB_DIST / path).resolve()
        if path and target.is_file() and WEB_DIST.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
