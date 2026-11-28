"""Waypoints ("rooms") and tours, stored on the PC per map. Nothing is written to the robot."""
import json
import threading
from pathlib import Path


class _Store:
    def __init__(self, path: Path):
        self.path, self.lock = path, threading.Lock()
        try:
            self.data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.data = {}

    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.path)

    def list(self, map_id):
        with self.lock:
            return json.loads(json.dumps(self.data.get(str(map_id), [])))


class Rooms(_Store):
    """Waypoints: {name, x, y, yaw} in map metres / radians. yaw = heading the robot takes on arrival."""

    def add(self, map_id, name, x, y, yaw=0.0):
        name = name.strip()
        if not name:
            raise ValueError("Waypoint name is empty")
        if len(name) > 40:
            raise ValueError("Waypoint name: at most 40 characters")
        with self.lock:
            rooms = self.data.setdefault(str(map_id), [])
            if any(r["name"] == name for r in rooms):
                raise ValueError(f"A waypoint named '{name}' already exists on this map")
            rooms.append({"name": name, "x": round(float(x), 3), "y": round(float(y), 3), "yaw": round(float(yaw), 4)})
            self._save()

    def update(self, map_id, old_name, name, x, y, yaw):
        name = name.strip()
        if not name:
            raise ValueError("Waypoint name is empty")
        with self.lock:
            rooms = self.data.get(str(map_id), [])
            if name != old_name and any(r["name"] == name for r in rooms):
                raise ValueError(f"A waypoint named '{name}' already exists on this map")
            for r in rooms:
                if r["name"] == old_name:
                    r.update(name=name, x=round(float(x), 3), y=round(float(y), 3), yaw=round(float(yaw), 4))
                    self._save()
                    return
        raise ValueError(f"No waypoint named '{old_name}'")

    def remove(self, map_id, name):
        with self.lock:
            rooms = self.data.get(str(map_id), [])
            self.data[str(map_id)] = [r for r in rooms if r["name"] != name]
            self._save()


class Routes(_Store):
    """Tours: {name, stops: [{waypoint, dwell}]} - the robot visits the waypoints in order, waiting `dwell` s at each."""

    def save(self, map_id, name, stops, old_name=None):
        name = name.strip()
        if not name:
            raise ValueError("Tour name is empty")
        clean = []
        for s in stops:
            wp = str(s.get("waypoint", "")).strip()
            if not wp:
                raise ValueError("Every stop needs a waypoint")
            clean.append({"waypoint": wp, "dwell": max(0.0, min(600.0, float(s.get("dwell") or 0)))})
        if not clean:
            raise ValueError("A tour needs at least one stop")
        with self.lock:
            routes = self.data.setdefault(str(map_id), [])
            if any(r["name"] == name and r["name"] != old_name for r in routes):
                raise ValueError(f"A tour named '{name}' already exists on this map")
            routes[:] = [r for r in routes if r["name"] != (old_name or name)]
            routes.append({"name": name, "stops": clean})
            self._save()

    def remove(self, map_id, name):
        with self.lock:
            self.data[str(map_id)] = [r for r in self.data.get(str(map_id), []) if r["name"] != name]
            self._save()
