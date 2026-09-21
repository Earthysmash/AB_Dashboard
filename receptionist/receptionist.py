#!/usr/bin/env python3
"""AimDK 2.1 receptionist supervisor. Default command is an offline demo."""
import argparse
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
import os
from pathlib import Path
import queue
import signal
import socket
import tempfile
import threading
import time

from aimdk21 import AimDK21, MockNavigation
from controller import Journal, Receptionist
from text_commands import parse_text

ROOT = Path(__file__).resolve().parent


def config_read(path):
    cfg = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    for key in ("rpc_timeout_s", "observation_timeout_s", "confirmation_timeout_s",
                "transition_timeout_s", "clear_hold_s", "poll_s", "guest_min_distance_m", "guest_max_distance_m"):
        value = cfg[key]
        if type(value) not in (float, int) or not math.isfinite(value) or value <= 0:
            raise ValueError(key + " must be finite and positive")
    if cfg["guest_min_distance_m"] >= cfg["guest_max_distance_m"]:
        raise ValueError("Visitor distance range is invalid")
    if not cfg["rooms"]:
        raise ValueError("Configure at least one room")
    for room in cfg["rooms"]:
        if not isinstance(room["name"], str) or not room["name"].strip():
            raise ValueError("Room name required")
        for key in ("map_id", "point_id"):
            if type(room[key]) is not int or room[key] < 0:
                raise ValueError("Room IDs must be nonnegative integers")
    return cfg


def emit(event):
    print(json.dumps(event, ensure_ascii=False), flush=True)


def demo(cfg):
    """Deterministic virtual-time simulation: never constructs a network adapter."""
    now = [0.0]
    nav = MockNavigation()
    with tempfile.TemporaryDirectory() as folder:
        bot = Receptionist(cfg, nav, Journal(Path(folder) / "task.json"), emit, lambda: now[0])
        seq = 0

        def feed(blocked=False, visible=True, distance=1.5):
            nonlocal seq
            seq += 1
            for event in [dict(type="health", localized=True, locomotion_ready=True, healthy=True, map_id="1"),
                          dict(type="obstacle", blocked=blocked), dict(type="motion", stopped=True),
                          dict(type="guest", visible=visible, track_id="demo-visitor", distance_m=distance)]:
                bot.observation(dict(event, seq=seq))
            now[0] += cfg["poll_s"]
            bot.tick()

        feed(); bot.speech("Alpha"); bot.speech("confirm"); feed()
        feed(blocked=True)
        for _ in range(math.ceil(cfg["clear_hold_s"] / cfg["poll_s"]) + 2): feed()
        bot.speech("resume"); feed()
        feed(visible=False)
        for _ in range(math.ceil(cfg["clear_hold_s"] / cfg["poll_s"]) + 2): feed()
        bot.speech("resume"); feed()
        nav.status = "SUCCESS"; feed()
        assert bot.state == "IDLE" and bot.task_id is None
        emit({"type": "demo_complete", "network_used": False, "commands": [c[0] for c in nav.calls]})


def make_server(port, token, inbox, status, rooms=None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, code, payload):
            data = json.dumps(payload).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers(); self.wfile.write(data)

        def authorized(self):
            return hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + token)

        def do_GET(self):
            if self.path in {"/", "/navigation.html", "/x2_command_center.html", "/README.md", "/X2.md", "/A2.md"} or self.path.startswith(("/css/", "/js/", "/assets/")):
                root = ROOT.parent.resolve()
                path = (root / ("navigation.html" if self.path == "/" else self.path.lstrip("/"))).resolve()
                if not path.is_relative_to(root) or not path.is_file() or path.suffix not in {".html", ".css", ".js", ".png", ".svg", ".jpg", ".md"}:
                    return self.reply(404, {})
                data = path.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers(); self.wfile.write(data)
                return
            if not self.authorized(): return self.reply(401, {"error": "Unauthorized"})
            if self.path == "/rooms": return self.reply(200, {"rooms": rooms or []})
            if self.path != "/status": return self.reply(404, {})
            self.reply(200, status())

        def do_POST(self):
            if not self.authorized(): return self.reply(401, {"error": "Unauthorized"})
            if self.path not in {"/events", "/command"}: return self.reply(404, {})
            try:
                self.connection.settimeout(1)
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 8192: raise ValueError("Invalid body size")
                event = json.loads(self.rfile.read(size))
                if not isinstance(event, dict): raise ValueError("Object required")
                if self.path == "/command":
                    action = event.get("action")
                    if action == "text":
                        event = parse_text(event.get("text"), rooms or [])
                        action = event["action"]
                    if action == "room":
                        text = event.get("name")
                        if text not in [room["name"] for room in (rooms or [])]:
                            raise ValueError("Unknown configured room")
                    elif action in {"confirm", "resume", "stop"}: text = action
                    else: raise ValueError("Unknown command")
                    event = {"type": "speech", "text": text, "sent_at": time.time()}
                stamp = event.get("sent_at")
                if type(stamp) not in (int, float) or not math.isfinite(stamp):
                    raise ValueError("sent_at must be the source sample UNIX timestamp")
                age = time.time() - stamp
                if not -0.1 <= age <= 1.0: raise ValueError("Sample too old or clock mismatch")
                kind = event.get("type")
                if kind not in {"speech", "health", "obstacle", "guest", "motion"}:
                    raise ValueError("Unknown event type")
                if kind == "speech" and (not isinstance(event.get("text"), str) or len(event["text"]) > 200):
                    raise ValueError("Short transcript required")
                inbox.put_nowait((time.monotonic() - max(age, 0), event))
                self.reply(202, {"queued": True, "text": event.get("text")})
            except queue.Full:
                self.reply(503, {"error": "Queue full; sample was not accepted"})
            except (ValueError, OSError) as exc:
                self.reply(400, {"error": str(exc)})

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def run(cfg, args):
    token = os.environ.get("RECEPTIONIST_TOKEN", "")
    if len(token) < 24 or not token.isascii():
        raise ValueError("Set RECEPTIONIST_TOKEN to a random ASCII token of at least 24 characters")
    # Binding before reading the journal also prevents two local controllers using this port.
    inbox = queue.Queue(maxsize=128)
    snapshot = {"state": "INITIALIZING"}
    server = make_server(args.port, token, inbox, lambda: dict(snapshot), cfg["rooms"])
    # OS file lock survives crashes correctly and protects shared journals even across ports.
    lockpath = Path(args.journal).resolve().with_suffix(".lock")
    lockpath.parent.mkdir(parents=True, exist_ok=True)
    lock = lockpath.open("a+b")
    if os.name != "posix":
        server.server_close(); lock.close()
        raise ValueError("Live mode requires Linux on the robot; use demo on Windows")
    import fcntl
    try:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        nav = AimDK21(cfg["pnc_url"], cfg["map_url"], cfg["rpc_timeout_s"])
        bot = Receptionist(cfg, nav, Journal(args.journal), emit)
        stop = threading.Event()
        signal.signal(signal.SIGTERM, lambda *_: stop.set())
        signal.signal(signal.SIGINT, lambda *_: stop.set())
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            while not stop.is_set():
                for _ in range(32):
                    try: observed_at, event = inbox.get_nowait()
                    except queue.Empty: break
                    if time.monotonic() - observed_at > cfg["observation_timeout_s"]: continue
                    try:
                        if event["type"] == "speech": bot.speech(event["text"])
                        else: bot.observation(event, observed_at)
                    except (ValueError, KeyError, TypeError) as exc:
                        emit({"type": "rejected_event", "reason": str(exc)})
                bot.tick()
                snapshot = bot.snapshot()
                stop.wait(0.05)
        finally:
            if bot.task_id is not None:
                bot.fault("Supervisor exiting; task retained for operator recovery")
            server.shutdown()
    finally:
        server.server_close(); lock.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("demo", "inspect", "run"), nargs="?", default="demo")
    parser.add_argument("--config", default=str(ROOT / "config.example.json"))
    parser.add_argument("--journal", default=str(ROOT / "runtime" / "task.json"))
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--enable-motion", action="store_true")
    args = parser.parse_args()
    cfg = config_read(args.config)
    if args.command == "demo": demo(cfg)
    elif args.command == "inspect":
        nav = AimDK21(cfg["pnc_url"], cfg["map_url"], cfg["rpc_timeout_s"])
        map_id = nav.current_map()
        emit({"map_id": map_id, "points": nav.points(map_id), "read_only": True})
    elif not args.enable_motion or Path(args.config).resolve() == ROOT / "config.example.json":
        parser.error("Live mode needs your own --config file and --enable-motion")
    else: run(cfg, args)


if __name__ == "__main__":
    main()
