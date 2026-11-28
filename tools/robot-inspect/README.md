# Robot inspection tools (read-only)

Scripts used to learn how the AgiBot X2 Ultra works (firmware v1.0.0.31) without changing anything on it.
Every script only lists, reads or subscribes — nothing is written, started, stopped or published on the robot.

| Script | What it reads |
|---|---|
| `x2-inspect.ps1 -Target agi@10.0.1.41 -Stage N` | Runs `inspectN.sh` (and `probeN.py` if present) over SSH; **you type the robot password**. Output → `output\` (git-ignored) |
| `inspect.sh` / `probe.py` | ROS 2 topics, services, nodes; a few topics subscribed for a moment |
| `inspect2.sh` / `probe2.py` | Full graph listing (needs the vendor DDS discovery environment) + publisher QoS |
| `inspect3.sh` | Network interfaces and listening ports per board |
| `inspect4.sh` / `probe4.py` | Navigation processes, planner/controller config files, ROS parameters (list/get only) |
| `inspect5.sh`, `inspect6.sh` | Which navigation config and behaviour tree the X2 loads (`vectorflux`) |
| `inspect7.sh` | Uptime, ports, map/SLAM processes, recent nav log errors |
| `inspect8.sh` / `probe8.py` | Protobuf definitions compiled into the robot software (relocalize-with-pose, current pose, navigation) — **not run yet** |
| `getter-probe.ps1` | Which HTTP port serves each AimDK *getter* (Get… calls only) |
| `mqtt_probe.py` | Subscribes to the robot's MQTT (`/channel/#`) and saves samples |
| `pb_dump.py` | Offline: dump the protobuf structure of saved MQTT samples |

The outputs contain the robot's internal addresses, process list and serial number, so they stay on this PC.
