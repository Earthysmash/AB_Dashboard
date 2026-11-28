#!/bin/bash
# READ-ONLY inspection #4: which path planner / controller the X2 navigation stack really uses.
# Lists processes, reads config files, reads ROS parameters (list/get only - never set).
# Creates no files, changes no config, starts/stops nothing, publishes nothing, sends no commands.
exec 2>&1
sec(){ echo; echo "=================== $1"; }
KEYS='plugin|planner|controller|astar|hybrid|mppi|dwb|dwa|teb|navfn|smac|theta|regulated|pure_pursuit|max_vel|vx_max|vy_max|wz_max|max_speed|speed|inflation|tolerance|allow_unknown|motion_model|time_steps|batch_size|model_dt'
NAVRE='pnc|planning|planner|navi|costmap|controller|behavior'

sec HOST
hostname; ip -4 -o addr show | awk '{print $2, $4}'

sec "NAVIGATION PROCESSES"
ps -eo pid,user,args --no-headers | grep -iE "$NAVRE" | grep -v -e grep -e base64 | cut -c1-400 | head -40

sec "CONFIG FILES named on those command lines"
CFGS=$(ps -eo args --no-headers | grep -iE "$NAVRE" | grep -v -e grep -e base64 | grep -oE '[^ =:"]+\.(yaml|yml|json|xml)' | sort -u | head -20)
[ -z "$CFGS" ] && echo "(none on the command lines)"
for f in $CFGS; do
  [ -r "$f" ] || { echo "(not readable) $f"; continue; }
  echo "----- $f"; grep -niE "$KEYS" "$f" | cut -c1-220 | head -80
done

sec "CONFIG FILES by name (pnc / planner / planning / navigation / mppi / costmap)"
FILES=$(timeout 90 find /agibot /opt \( -path /agibot/data/var -o -path /opt/ros -o -name log -o -name logs -o -name .git \) -prune -o \
  -type f \( -iname '*pnc*' -o -iname '*planner*' -o -iname '*planning*' -o -iname '*nav2*' -o -iname '*navigation*' -o -iname '*mppi*' -o -iname '*costmap*' \) \
  \( -name '*.yaml' -o -name '*.yml' -o -name '*.json' -o -name '*.xml' \) -print 2>/dev/null | grep -v '\.bak' | head -40)
[ -z "$FILES" ] && echo "(none found or not readable)"
echo "$FILES"
for f in $(echo "$FILES" | head -12); do
  echo; echo "----- $f"; grep -niE "$KEYS" "$f" | cut -c1-220 | head -60
done

sec "ROS PARAMETERS of planner / controller nodes (read-only: list + get)"
[ -r /opt/ros/humble/setup.bash ] && source /opt/ros/humble/setup.bash
AIMA_ENV=/agibot/data/home/agi/.aima/env/bashrc
[ -r "$AIMA_ENV" ] && source "$AIMA_ENV" >/dev/null 2>&1
timeout 240 python3 -u -c "$(echo __PYB64__ | base64 -d)"

sec DONE
