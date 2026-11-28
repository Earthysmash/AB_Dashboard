# READ-ONLY probe #2 for the AgiBot X2: full graph listing + publisher QoS.
# Creates one temporary node that only reads the ROS graph. Publishes nothing, subscribes to nothing.
import time

import rclpy
from rclpy.node import Node

PARAM_SUFFIXES = ('/describe_parameters', '/get_parameter_types', '/get_parameters',
                  '/list_parameters', '/set_parameters', '/set_parameters_atomically')
QOS_TOPICS = [
    '/map', '/costmap_update_map', '/dbg_static_map',
    '/loc/pcd_world', '/loc/pcd_body', '/reloc/map_cloud',
    '/slam/mapping/odometry', '/slam/localization/odometry', '/slam/lidar_odom', '/slam/lidar_loc',
    '/aima/hal/sensor/lidar_chest_front/lidar_pointcloud', '/aima/mc/leg_odometry',
]

rclpy.init()
n = Node('readonly_probe2')
t0 = time.time()
while time.time() - t0 < 12:  # discovery-server graph needs time to fill
    rclpy.spin_once(n, timeout_sec=0.1)

topics = sorted(n.get_topic_names_and_types())
print(f"=== FULL TOPIC LIST ({len(topics)})")
for name, types in topics:
    print(f"{name} [{', '.join(types)}] pub={n.count_publishers(name)} sub={n.count_subscribers(name)}")

nodes = sorted({f"{ns.rstrip('/')}/{nm}" for nm, ns in n.get_node_names_and_namespaces()})
print(f"\n=== NODES ({len(nodes)})")
for s in nodes:
    print(s)

services = sorted((s, t) for s, t in n.get_service_names_and_types() if not s.endswith(PARAM_SUFFIXES))
print(f"\n=== SERVICES excluding parameter services ({len(services)})")
for s, t in services:
    print(f"{s} [{', '.join(t)}]")

print("\n=== PUBLISHER QOS")
for t in QOS_TOPICS:
    infos = n.get_publishers_info_by_topic(t)
    if not infos:
        print(f"{t}: no publisher")
    for p in infos:
        q = p.qos_profile
        print(f"{t} <- {p.node_name}: reliability={q.reliability.name} durability={q.durability.name} "
              f"history={q.history.name} depth={q.depth}")

n.destroy_node()
rclpy.shutdown()
