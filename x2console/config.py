"""Settings with safe defaults for the X2 on its LAN. Stored in data/config.json next to the app."""
import json
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = APP_DIR / "data"
CONFIG_PATH = DATA_DIR / "config.json"

DEFAULTS = {
    # Robot addresses (firmware v1.0.0.31, LAN). Found by read-only probing; see README.
    "api_host": "10.0.1.41",          # SOC1: MappingService / LocalizationService / RelocalizationService
    "map_port": 50000,
    "pnc_port": 53176,                # PncService (navigation)
    "loc_state": "10.0.1.40:51057",   # SLAMLocalizationService (SOC0)
    "mqtt": "10.0.1.40:1883",         # robot MQTT broker (we only subscribe)
    "bridge_url": "ws://10.0.1.41:8765",  # optional Foxglove bridge for cameras / LiDAR
    # Route planning: "console" = A* on the PC, via-points sent one by one; "robot" = goal sent straight to the robot
    "planner": "console",
    "plan_inflate_m": 0.45,           # keep the route this far from walls (X2 footprint radius ~0.39 m + margin)
    "plan_via_max_m": 10.0,           # longest straight leg between via-points (the robot pauses at each one)
    # Navigation speed / arrival radius are NOT configurable: the HTTP PlanningNaviToPose2D request has no field
    # for them (AimDK docs). The robot uses its own: MPPI vx_max 0.5 m/s, PncService limit 0.8 m/s (robot config).
    # Safety
    "read_only": False,               # True blocks every command that changes the robot
    "port": 8780,
}


def load():
    cfg = dict(DEFAULTS)
    try:
        cfg.update({k: v for k, v in json.loads(CONFIG_PATH.read_text(encoding="utf-8")).items() if k in DEFAULTS})
    except (OSError, ValueError):
        pass
    return cfg


def save(cfg):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(json.dumps({k: cfg[k] for k in DEFAULTS}, indent=2), encoding="utf-8")
