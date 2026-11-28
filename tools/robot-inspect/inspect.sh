#!/bin/bash
# READ-ONLY inspection of the AgiBot X2.
# Creates no files, changes no config, starts/stops no services, publishes nothing.
exec 2>&1
sec(){ echo; echo "=================== $1"; }

sec HOST
hostname; uname -m; grep PRETTY_NAME /etc/os-release; whoami; ls /opt/ros 2>/dev/null
for f in /opt/ros/humble/setup.bash /opt/ros/*/setup.bash; do
  if [ -r "$f" ]; then source "$f"; echo "sourced $f"; break; fi
done
AIMA_ENV=/agibot/data/home/agi/.aima/env/bashrc
if [ -r "$AIMA_ENV" ]; then source "$AIMA_ENV" >/dev/null 2>&1; echo "sourced $AIMA_ENV"
else echo "missing $AIMA_ENV"; ls -d /agibot/data/home/*/.aima/env 2>/dev/null; fi
env | grep -E '^(ROS_|RMW_|CYCLONEDDS|FASTRTPS|FASTDDS)' | cut -c1-200

sec "TOPICS (name [type])"
timeout 40 ros2 topic list -t --no-daemon | sort

sec "SERVICES matching slam|map|nav|loc|lidar|pose"
timeout 40 ros2 service list -t --no-daemon | grep -iE 'slam|map|nav|loc|lidar|pose' | sort

sec NODES
timeout 40 ros2 node list --no-daemon | sort

sec "PROCESSES matching slam/lidar/nav"
ps -eo pid,etime,args | grep -iE 'slam|lio|locali|mapping|navi|livox|lidar|hesai|rslidar|rosbridge|planner' | grep -v grep | cut -c1-240

sec "PROCESS NAMES (count)"
ps -eo comm | sort | uniq -c | sort -rn | head -90

sec "INTERFACES matching map|slam|nav|locali|lidar"
timeout 40 ros2 interface list | grep -iE 'map|slam|nav|locali|lidar'

sec "LIDAR/SLAM FILES (names only)"
timeout 40 find /agibot /opt -maxdepth 8 \( -iname '*livox*' -o -iname '*mid360*' -o -iname '*mid_360*' -o -iname '*hesai*' -o -iname '*rslidar*' -o -iname '*lidar*.yaml' -o -iname '*lidar*.json' -o -iname '*slam*.yaml' -o -iname '*slam*.json' \) 2>/dev/null | grep -v '\.bak' | head -60

sec "PROBE (subscribe-only)"
timeout 180 python3 -c "$(echo __PYB64__ | base64 -d)"

sec DONE
