#!/bin/bash
# READ-ONLY inspection #2 of the AgiBot X2.
# Creates no files, changes no config, starts/stops no services, publishes nothing, calls no services.
exec 2>&1
sec(){ echo; echo "=================== $1"; }

source /opt/ros/humble/setup.bash
AIMA_ENV=/agibot/data/home/agi/.aima/env/bashrc
[ -r "$AIMA_ENV" ] && source "$AIMA_ENV" >/dev/null 2>&1

sec "RosRpcWrapper INTERFACE"
ros2 interface list | grep -i plugin_proto
ros2 interface show ros2_plugin_proto/srv/RosRpcWrapper

sec "PACKAGES"
for p in ros2_plugin_proto aimdk_msgs rosbridge_server rosapi; do printf '%s: ' "$p"; ros2 pkg prefix "$p" 2>&1 | tail -1; done
python3 -c "import ros2_plugin_proto, os; print('python ros2_plugin_proto at', os.path.dirname(ros2_plugin_proto.__file__))"

sec "DDS DISCOVERY PROFILE ($FASTRTPS_DEFAULT_PROFILES_FILE)"
cat "$FASTRTPS_DEFAULT_PROFILES_FILE"

sec "LISTENING TCP PORTS"
ss -ltn

sec "AIMDK DIRS (names only)"
find /agibot/data/home/agi -maxdepth 4 -iname '*aimdk*' 2>/dev/null | grep -v '\.bak' | head -20

sec "PROTO FILES defining Mapping/SLAM/Localization services"
PROTOS=$(timeout 90 grep -rlE --include='*.proto' 'service +(MappingService|SLAMLocalizationService|RelocalizationService|LocalizationService)' /agibot /opt /usr/local 2>/dev/null | grep -v '\.bak' | head -6)
echo "$PROTOS"
for f in $PROTOS; do
  echo; echo "----- $f"; head -500 "$f"
done
# Print the files they import (same tree), capped.
IMPORTS=$(for f in $PROTOS; do grep -hoE '^import +"[^"]+"' "$f" | sed -E 's/import +"([^"]+)"/\1/'; done | sort -u | grep -v '^google/' | head -10)
for imp in $IMPORTS; do
  base=$(basename "$imp")
  for f in $PROTOS; do root=$(dirname "$f"); done
  hit=$(find "$(dirname "$root")" -maxdepth 6 -name "$base" 2>/dev/null | grep -v '\.bak' | head -1)
  [ -n "$hit" ] && { echo; echo "----- import $imp -> $hit"; head -250 "$hit"; }
done
if [ -z "$PROTOS" ]; then
  echo "no .proto found; searching text files for MappingCommand_ (names only)"
  timeout 60 grep -rlE 'MappingCommand_|StartMappingRequest' /agibot --include='*.json' --include='*.py' --include='*.md' --include='*.txt' --include='*.yaml' 2>/dev/null | grep -v '\.bak' | head -20
fi

sec "GRAPH PROBE (read-only)"
timeout 120 python3 -u -c "$(echo __PYB64__ | base64 -d)"

sec DONE
