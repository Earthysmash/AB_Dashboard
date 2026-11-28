# READ-ONLY probe #4 for the AgiBot X2: read the parameters of the navigation planner / controller nodes.
# Creates one temporary node that only calls list_parameters / get_parameters. Never sets anything,
# publishes nothing, subscribes to nothing.
import re
import time

import rclpy
from rcl_interfaces.msg import ParameterType
from rcl_interfaces.srv import GetParameters, ListParameters
from rclpy.node import Node

WANT = re.compile(r"(planner|controller|costmap|behavior_tree|re_plan|GridBased|/Ego$|MPPI|Tracking|Traj|ToPose|SpinTo)", re.I)
MAX_PARAMS = 400


def fmt(v):
    t = v.type
    if t == ParameterType.PARAMETER_BOOL:
        return str(v.bool_value)
    if t == ParameterType.PARAMETER_INTEGER:
        return str(v.integer_value)
    if t == ParameterType.PARAMETER_DOUBLE:
        return repr(v.double_value)
    if t == ParameterType.PARAMETER_STRING:
        return repr(v.string_value[:160])
    if t == ParameterType.PARAMETER_BYTE_ARRAY:
        return f"<{len(v.byte_array_value)} bytes>"
    if t == ParameterType.PARAMETER_BOOL_ARRAY:
        return str(list(v.bool_array_value)[:12])
    if t == ParameterType.PARAMETER_INTEGER_ARRAY:
        return str(list(v.integer_array_value)[:12])
    if t == ParameterType.PARAMETER_DOUBLE_ARRAY:
        return str([round(x, 4) for x in v.double_array_value][:12])
    if t == ParameterType.PARAMETER_STRING_ARRAY:
        return str(list(v.string_array_value)[:20])
    return "<not set>"


rclpy.init()
n = Node("readonly_probe4")
t0 = time.time()
while time.time() - t0 < 12:  # the discovery-server graph needs time to fill
    rclpy.spin_once(n, timeout_sec=0.1)


def call(client, request, timeout=4.0):
    if not client.wait_for_service(timeout_sec=timeout):
        return None
    fut = client.call_async(request)
    end = time.time() + timeout
    while not fut.done() and time.time() < end:
        rclpy.spin_once(n, timeout_sec=0.05)
    return fut.result() if fut.done() else None


services = {name for name, _ in n.get_service_names_and_types()}
nodes = sorted({f"{ns.rstrip('/')}/{nm}" for nm, ns in n.get_node_names_and_namespaces()})
targets = [s for s in nodes if WANT.search(s)]
print(f"target nodes ({len(targets)}): {', '.join(targets)}")

for node in targets:
    print(f"\n=== {node}")
    if f"{node}/list_parameters" not in services:
        print("  (no parameter services)")
        continue
    lc = n.create_client(ListParameters, f"{node}/list_parameters")
    gc = n.create_client(GetParameters, f"{node}/get_parameters")
    res = call(lc, ListParameters.Request(depth=0))  # depth 0 = all
    if res is None:
        print("  list_parameters: no answer")
        continue
    names = sorted(res.result.names)
    print(f"  {len(names)} parameters" + (f" (showing first {MAX_PARAMS})" if len(names) > MAX_PARAMS else ""))
    names = names[:MAX_PARAMS]
    for i in range(0, len(names), 50):
        chunk = names[i:i + 50]
        got = call(gc, GetParameters.Request(names=chunk))
        if got is None:
            print("  get_parameters: no answer")
            break
        for name, value in zip(chunk, got.values):
            print(f"  {name} = {fmt(value)}")
    n.destroy_client(lc)
    n.destroy_client(gc)

n.destroy_node()
rclpy.shutdown()
