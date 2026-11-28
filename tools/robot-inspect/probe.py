# READ-ONLY probe for the AgiBot X2.
# Only subscribes briefly. Publishes nothing, calls no services, writes no files.
import math
import struct
import time

import rclpy
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, HistoryPolicy, QoSProfile, ReliabilityPolicy
from rosidl_runtime_py.utilities import get_message

WANT = {
    'sensor_msgs/msg/PointCloud2',
    'sensor_msgs/msg/LaserScan',
    'nav_msgs/msg/OccupancyGrid',
    'nav_msgs/msg/Odometry',
    'geometry_msgs/msg/PoseStamped',
    'geometry_msgs/msg/PoseWithCovarianceStamped',
    'tf2_msgs/msg/TFMessage',
}
FMT = {1: 'b', 2: 'B', 3: 'h', 4: 'H', 5: 'i', 6: 'I', 7: 'f', 8: 'd'}


def qos(latched):
    return QoSProfile(
        depth=5,
        history=HistoryPolicy.KEEP_LAST,
        reliability=ReliabilityPolicy.RELIABLE if latched else ReliabilityPolicy.BEST_EFFORT,
        durability=DurabilityPolicy.TRANSIENT_LOCAL if latched else DurabilityPolicy.VOLATILE,
    )


def collect(node, name, cls, seconds, latched=False):
    msgs = []
    sub = node.create_subscription(cls, name, msgs.append, qos(latched))
    t0 = time.time()
    while time.time() - t0 < seconds:
        rclpy.spin_once(node, timeout_sec=0.05)
    node.destroy_subscription(sub)
    return msgs, time.time() - t0


def pct(sorted_vals, p):
    return sorted_vals[min(len(sorted_vals) - 1, int(p * len(sorted_vals)))]


def cloud_summary(m):
    print(f"    frame={m.header.frame_id} height={m.height} width={m.width} "
          f"point_step={m.point_step} row_step={m.row_step} dense={m.is_dense}")
    print(f"    fields={[(f.name, f.datatype, f.count) for f in m.fields]}")
    fm = {f.name: f for f in m.fields}
    if not all(k in fm for k in 'xyz'):
        print("    (no x/y/z fields)")
        return
    data = bytes(m.data)
    e = '>' if m.is_bigendian else '<'
    ring = fm.get('ring') or fm.get('line') or fm.get('laser_id') or fm.get('channel')
    n_all = m.width * m.height
    step = max(1, n_all // 20000)
    zs, rings, elev = [], set(), set()
    rmax = 0.0
    for i in range(0, n_all, step):
        row, col = divmod(i, m.width) if m.width else (0, 0)
        o = row * m.row_step + col * m.point_step
        try:
            x, y, z = (struct.unpack_from(e + FMT.get(fm[k].datatype, 'f'), data, o + fm[k].offset)[0] for k in 'xyz')
        except struct.error:
            break
        if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
            continue
        r = math.hypot(x, y)
        if r < 0.05 and abs(z) < 0.05:
            continue
        zs.append(z)
        rmax = max(rmax, r)
        elev.add(round(math.degrees(math.atan2(z, r)) * 2) / 2)
        if ring is not None:
            try:
                rings.add(struct.unpack_from(e + FMT[ring.datatype], data, o + ring.offset)[0])
            except (KeyError, struct.error):
                pass
    if not zs:
        print("    no finite points")
        return
    zs.sort()
    el = sorted(elev)
    print(f"    points={n_all} sampled={len(zs)} max_xy_range={rmax:.2f}m")
    print(f"    z: min={zs[0]:.3f} p5={pct(zs, .05):.3f} p50={pct(zs, .5):.3f} p95={pct(zs, .95):.3f} max={zs[-1]:.3f}")
    print(f"    elevation angles: {len(el)} distinct 0.5deg bins, span {el[0]:.1f}..{el[-1]:.1f} deg")
    if ring is not None:
        print(f"    '{ring.name}' distinct values={len(rings)} -> {sorted(rings)[:40]}")
    span = el[-1] - el[0]
    verdict = "3D (multi-elevation)" if span > 8 and len(el) > 8 else "2D-like (single plane)"
    print(f"    VERDICT: {verdict}")


def main():
    rclpy.init()
    node = Node('readonly_probe')
    t0 = time.time()
    while time.time() - t0 < 5:  # let DDS discovery settle
        rclpy.spin_once(node, timeout_sec=0.1)
    targets = sorted((n, t) for n, ts in node.get_topic_names_and_types() for t in ts if t in WANT)
    print(f"probe targets: {len(targets)}")
    for name, t in targets:
        pubs = node.get_publishers_info_by_topic(name)
        who = sorted({f"{p.node_namespace.rstrip('/')}/{p.node_name}" for p in pubs})
        print(f"\n--- {name} [{t}] publishers={len(pubs)} {who[:6]}")
        if not pubs:
            print("    no publisher")
            continue
        try:
            cls = get_message(t)
        except Exception as ex:  # type support missing
            print(f"    cannot load type: {ex}")
            continue
        if t == 'nav_msgs/msg/OccupancyGrid' or name == '/tf_static':
            msgs, dt = collect(node, name, cls, 4, latched=True)
            if not msgs:
                msgs, dt = collect(node, name, cls, 3)
        else:
            msgs, dt = collect(node, name, cls, 2.5)
        print(f"    received={len(msgs)} in {dt:.1f}s (~{len(msgs) / dt:.1f} Hz delivered)")
        if not msgs:
            continue
        m = msgs[-1]
        if t == 'sensor_msgs/msg/PointCloud2':
            cloud_summary(m)
        elif t == 'sensor_msgs/msg/LaserScan':
            print(f"    frame={m.header.frame_id} beams={len(m.ranges)} angle={math.degrees(m.angle_min):.1f}..{math.degrees(m.angle_max):.1f}deg "
                  f"range={m.range_min:.2f}..{m.range_max:.2f}m -> 2D scan")
        elif t == 'nav_msgs/msg/OccupancyGrid':
            i = m.info
            d = list(m.data)
            print(f"    frame={m.header.frame_id} {i.width}x{i.height} res={i.resolution:.3f} "
                  f"origin=({i.origin.position.x:.2f},{i.origin.position.y:.2f}) "
                  f"unknown={d.count(-1)} free={d.count(0)} occupied={sum(1 for v in d if v > 50)}")
        elif t == 'nav_msgs/msg/Odometry':
            p = m.pose.pose.position
            print(f"    frame={m.header.frame_id} child={m.child_frame_id} pos=({p.x:.3f},{p.y:.3f},{p.z:.3f})")
        elif t == 'geometry_msgs/msg/PoseStamped':
            p = m.pose.position
            print(f"    frame={m.header.frame_id} pos=({p.x:.3f},{p.y:.3f},{p.z:.3f})")
        elif t == 'geometry_msgs/msg/PoseWithCovarianceStamped':
            p = m.pose.pose.position
            print(f"    frame={m.header.frame_id} pos=({p.x:.3f},{p.y:.3f},{p.z:.3f})")
        elif t == 'tf2_msgs/msg/TFMessage':
            pairs = sorted({f"{tf.header.frame_id} -> {tf.child_frame_id}" for mm in msgs for tf in mm.transforms})
            print(f"    {len(pairs)} transforms:")
            for s in pairs[:80]:
                print(f"      {s}")
    node.destroy_node()
    rclpy.shutdown()


main()
