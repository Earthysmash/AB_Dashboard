"""Offline tests for the console core (no robot needed). Run: .venv\\Scripts\\python.exe tests\\test_core.py"""
import io
import math
import struct
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from x2console import aimdk, cdr, live, mapview, rooms  # noqa: E402

RESULTS = []


def check(name, cond, extra=""):
    RESULTS.append(cond)
    print(("PASS " if cond else "FAIL ") + name + (f"  {extra}" if extra else ""))


# ---------------------------------------------------------------- CDR decoder
class W:
    def __init__(self): self.b = bytearray()
    def align(self, n):
        while len(self.b) % n: self.b.append(0)
    def u8(self, v): self.b.append(v & 255)
    def u32(self, v): self.align(4); self.b += struct.pack("<I", v)
    def i32(self, v): self.align(4); self.b += struct.pack("<i", v)
    def f32(self, v): self.align(4); self.b += struct.pack("<f", v)
    def f64(self, v): self.align(8); self.b += struct.pack("<d", v)
    def s(self, t): e = t.encode(); self.u32(len(e) + 1); self.b += e + b"\0"
    def frame(self): return bytes([1, 7, 0, 0, 0] + [0] * 8 + [0, 1, 0, 0]) + bytes(self.b)


HDR = """================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec"""
PC = """std_msgs/Header header
uint32 height
uint32 width
PointField[] fields
bool is_bigendian
uint32 point_step
uint32 row_step
uint8[] data
bool is_dense
""" + HDR + """
================================================================================
MSG: sensor_msgs/PointField
uint8 FLOAT32 = 7
string name
uint32 offset
uint8  datatype
uint32 count"""
w = W(); w.i32(17); w.u32(5); w.s("lidar_chest_front"); w.u32(1); w.u32(2); w.u32(3)
for n, o in (("x", 0), ("y", 4), ("z", 8)):
    w.s(n); w.u32(o); w.u8(7); w.u32(1)
w.u8(0); w.u32(12); w.u32(24)
pts = struct.pack("<6f", 1.5, -2, 0.25, 3, 4, -1); w.u32(len(pts)); w.b += pts; w.u8(1)
m = cdr.compile("sensor_msgs/msg/PointCloud2", PC)(w.frame(), 13)
check("cdr pointcloud header", m["header"]["frame_id"] == "lidar_chest_front" and m["header"]["stamp"]["sec"] == 17)
check("cdr pointcloud fields", [f["name"] for f in m["fields"]] == ["x", "y", "z"] and m["point_step"] == 12)
from x2console.bridge import cloud_points  # noqa: E402
check("cdr pointcloud points", cloud_points(m) == [(1.5, -2.0, 0.25), (3.0, 4.0, -1.0)])

CI = "std_msgs/Header header\nstring format\nuint8[] data\n" + HDR
w = W(); w.i32(1); w.u32(2); w.s("cam"); w.s("jpeg"); jpg = b"\xff\xd8\xff\xe0fakejpeg"; w.u32(len(jpg)); w.b += jpg
m = cdr.compile("sensor_msgs/msg/CompressedImage", CI)(w.frame(), 13)
check("cdr compressed image", m["format"] == "jpeg" and m["data"] == jpg)

ODOM = """std_msgs/Header header
string child_frame_id
geometry_msgs/PoseWithCovariance pose
""" + HDR + """
================================================================================
MSG: geometry_msgs/PoseWithCovariance
Pose pose
float64[36] covariance
================================================================================
MSG: geometry_msgs/Pose
Point position
Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x 0
float64 y 0
float64 z 0
float64 w 1"""
w = W(); w.i32(1); w.u32(2); w.s("map"); w.s("torso_link")
for v in (1.25, -3.5, 0.75, 0, 0, 0.7071, 0.7071): w.f64(v)
for i in range(36): w.f64(9.5 if i == 35 else 0)
m = cdr.compile("nav_msgs/msg/Odometry", ODOM)(w.frame(), 13)
check("cdr float64 alignment + fixed array", m["pose"]["pose"]["position"]["x"] == 1.25 and m["pose"]["covariance"][35] == 9.5)
for bad, enc in (("Unknown thing", "ros2msg"), ("int32 a", "ros2idl")):
    try:
        cdr.compile("x/msg/Y", bad, enc); check(f"cdr rejects {enc} '{bad}'", False)
    except ValueError:
        check(f"cdr rejects {enc} '{bad}'", True)

# ------------------------------------------------- MQTT decoding (real samples)
samples = []   # in capture order: the mode sample comes first, then a 5G-status sample on the same channel
for path in (ROOT.parent / "inspect" / "mqtt-samples.txt", ROOT.parent / "inspect" / "mqtt-mapping-capture.txt"):
    if path.exists():
        for block in path.read_text(encoding="utf-8").split("## ")[1:]:
            topic, hx = block.strip().split("\n", 1)
            samples.append((topic, bytes.fromhex(hx.strip())))
st = live.LiveState()
for topic, payload in samples:
    st.apply(*live.decode_message(topic, payload))
snap = st.snapshot()
if samples:
    check("mqtt robot mode", snap["mode"] == "STAND_DEFAULT", snap["mode"])
    check("mqtt battery", snap["battery"] is not None and 0 <= snap["battery"] <= 100, str(snap["battery"]))
    check("mqtt task state", "slam_state" in snap["task"] and "loc_map_id" in snap["task"])
    rt = snap["realtime"]
    if rt:
        check("realtime map png", rt["png"][:8] == b"\x89PNG\r\n\x1a\n")
        check("realtime map info", rt["res"] == 20 and rt["w"] > 0 and rt["h"] > 0, f"{rt['w']}x{rt['h']} origin {rt['ox']},{rt['oy']}")
        check("realtime robot pose", rt["robot"] is not None and len(rt["path"]) > 1, f"robot {rt['robot']} path {len(rt['path'])}")
        img = mapview.recolor(rt["png"])
        colors = {c for _, c in img.getcolors(10)} if img.getcolors(10) else set()
        check("recolor uses the 3-colour palette", colors <= {mapview.UNKNOWN, mapview.FREE, mapview.WALL}, str(colors))
        svg = mapview.overlay({"w": rt["w"], "h": rt["h"], "res": rt["res"], "ox": rt["ox"], "oy": rt["oy"]},
                              robot=rt["robot"], path=rt["path"], points=rt["points"],
                              rooms=[{"name": "Lobby <1>", "x": 1, "y": 2, "yaw": 0}])
        check("overlay svg escapes names", "Lobby &lt;1>" in svg and svg.count("<circle") >= 3)
else:
    print("SKIP mqtt samples (inspect/ captures not found)")

# ------------------------------------------------------------ coordinates
meta = {"res": 20.0, "ox": 200.0, "oy": 732.0, "w": 649, "h": 1091}
u, v = mapview.m_to_px(5.35, 6.65, meta)
x, y = mapview.px_to_m(u, v, meta)
check("pixel <-> metre round trip", math.isclose(x, 5.35) and math.isclose(y, 6.65), f"({u}, {v})")
check("origin maps to 0,0", mapview.px_to_m(200, 732, meta) == (0.0, 0.0))
check("lidar image renders", mapview.lidar_image([(1, 0, 0), (0, 1, 1)]).size == (420, 420))

# ----------------------------------------------------------------- rooms
with tempfile.TemporaryDirectory() as tmp:
    r = rooms.Rooms(Path(tmp) / "rooms.json")
    r.add("123", "Meeting A", 1.234567, -2, 0.5)
    try:
        r.add("123", "Meeting A", 0, 0); check("rooms reject duplicate", False)
    except ValueError:
        check("rooms reject duplicate", True)
    r2 = rooms.Rooms(Path(tmp) / "rooms.json")
    check("rooms persist", r2.list("123") == [{"name": "Meeting A", "x": 1.235, "y": -2.0, "yaw": 0.5}])
    r2.remove("123", "Meeting A")
    check("rooms remove", rooms.Rooms(Path(tmp) / "rooms.json").list("123") == [])

# ---------------------------------------------------- API safety (no network)
cfg = {"api_host": "127.0.0.1", "map_port": 9, "pnc_port": 9, "loc_state": "127.0.0.1:9", "read_only": False}
api = aimdk.AimDK(cfg, aimdk.ActivityLog())
for desc, fn in (("unknown method refused", lambda: api.call("MappingService", "DeleteMap")),
                 ("motion refused", lambda: api.call("McMotionService", "JointMove")),
                 ("control needs confirmation", lambda: api.call("PncService", "PlanningNaviToPose2D", {}))):
    try:
        fn(); check(desc, False)
    except aimdk.RpcError as exc:
        check(desc, "not allowed" in str(exc) or "confirmation" in str(exc), str(exc))
cfg["read_only"] = True
try:
    api.start_mapping(confirmed=True); check("read-only blocks control", False)
except aimdk.RpcError as exc:
    check("read-only blocks control", "Read-only" in str(exc))

print(f"\n{sum(RESULTS)}/{len(RESULTS)} passed")
sys.exit(0 if all(RESULTS) else 1)
