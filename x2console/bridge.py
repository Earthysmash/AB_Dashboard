"""Optional live cameras / LiDAR through a Foxglove-protocol WebSocket bridge (foxglove_bridge on PC2).

READ-ONLY: only subscribes. Never advertises, publishes or calls services. Joint topics are never used.
If no bridge is running the console simply shows how to start one; nothing else depends on it.
"""
import asyncio
import json
import struct
import time

from . import cdr

CAMERAS = {
    "Head front (RGB-D)": "/aima/hal/sensor/rgbd_head_front/rgb_image/compressed",
    "Head centre": "/aima/hal/sensor/rgb_head_front_center/rgb_image/compressed",
    "Head rear": "/aima/hal/sensor/rgb_head_rear/rgb_image/compressed",
    "Stereo left": "/aima/hal/sensor/stereo_head_front_left/rgb_image/compressed",
    "Stereo right": "/aima/hal/sensor/stereo_head_front_right/rgb_image/compressed",
}
LIDAR = "/aima/hal/sensor/lidar_chest_front/lidar_pointcloud_down_sampling"   # same points, 2 Hz: less bandwidth
SKIP_PREFIX = "/aima/hal/joint/"


class BridgeState:
    def __init__(self):
        self.status, self.detail = "off", ""
        self.frames = {}          # camera name -> (jpeg bytes, time)
        self.lidar = None         # (list of (x, y, z), time, frame_id)
        self.robot_topics = 0


def cloud_points(msg, max_points=6000):
    fields = {f["name"]: f for f in msg["fields"]}
    if not all(k in fields for k in "xyz"):
        return []
    data, step, row = msg["data"], msg["point_step"], msg["row_step"]
    e = ">" if msg["is_bigendian"] else "<"
    fmt = {7: "f", 8: "d"}
    n = msg["width"] * msg["height"]
    stride = max(1, n // max_points)
    out = []
    for i in range(0, n, stride):
        o = (i // msg["width"]) * row + (i % msg["width"]) * step if msg["width"] else 0
        try:
            p = tuple(struct.unpack_from(e + fmt.get(fields[k]["datatype"], "f"), data, o + fields[k]["offset"])[0] for k in "xyz")
        except struct.error:
            break
        if all(abs(v) < 1e6 for v in p):
            out.append(p)
    return out


async def run_bridge(state: BridgeState, url_getter):
    """Reconnect loop; call as a background task. url_getter() returns the current URL ('' = off)."""
    import websockets
    while True:
        url = url_getter()
        if not url:
            state.status, state.detail = "off", ""
            await asyncio.sleep(5)
            continue
        try:
            state.status, state.detail = "connecting", url
            async with websockets.connect(url, subprotocols=["foxglove.websocket.v1"], max_size=None,
                                          open_timeout=5, ping_interval=20) as ws:
                await _session(ws, state)
        except Exception as exc:
            state.status, state.detail = "offline", f"{url}: {exc.__class__.__name__}"
        await asyncio.sleep(15)


async def _session(ws, state: BridgeState):
    channels, subs, decoders, next_id = {}, {}, {}, 1
    wanted = set(CAMERAS.values()) | {LIDAR}
    by_topic = {v: k for k, v in CAMERAS.items()}
    connected_at = time.time()
    state.status, state.robot_topics = "connected", 0
    async for message in ws:
        if isinstance(message, str):
            m = json.loads(message)
            op = m.get("op")
            if op == "login":                                   # cobridge asks clients to identify (no credentials)
                await ws.send(json.dumps({"op": "login", "userId": "x2-console", "username": "X2 Console"}))
            elif op == "kicked":
                state.status, state.detail = "kicked", "another viewer took over the bridge"
                await asyncio.sleep(3600)
                return
            elif op == "advertise":
                new = []
                for c in m.get("channels", []):
                    if c.get("encoding") != "cdr" or str(c.get("topic", "")).startswith(SKIP_PREFIX):
                        continue
                    channels[c["id"]] = c
                    if c["topic"] in wanted and c["topic"] not in [ch["topic"] for ch in subs.values()]:
                        subs[next_id] = c
                        new.append({"id": next_id, "channelId": c["id"]})
                        next_id += 1
                state.robot_topics = sum(1 for c in channels.values() if c["topic"] not in ("/rosout", "/parameter_events"))
                if new:
                    await ws.send(json.dumps({"op": "subscribe", "subscriptions": new}))
            if state.status == "connected" and time.time() - connected_at > 6 and state.robot_topics == 0:
                state.status = "no robot topics"
            continue
        if len(message) < 13 or message[0] != 1:
            continue
        sid = struct.unpack_from("<I", message, 1)[0]
        c = subs.get(sid)
        if not c:
            continue
        try:
            if sid not in decoders:
                decoders[sid] = cdr.compile(c["schemaName"], c.get("schema", ""), c.get("schemaEncoding", "ros2msg"))
            msg = decoders[sid](message, 13)
        except Exception as exc:
            state.detail = f"decode {c['topic']}: {exc}"
            continue
        if c["topic"] in by_topic:
            state.frames[by_topic[c["topic"]]] = (msg.get("data", b""), time.time())
        elif c["topic"] == LIDAR:
            state.lidar = (cloud_points(msg), time.time(), msg.get("header", {}).get("frame_id", ""))
        state.status = "live"
