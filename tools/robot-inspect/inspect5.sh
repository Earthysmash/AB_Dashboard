#!/bin/bash
# READ-ONLY inspection #5: which navigation config the X2 actually loads (planner types, controller, speeds).
# Only lists names and reads text files. Creates nothing, changes nothing, sends no commands.
exec 2>&1
sec(){ echo; echo "=================== $1"; }
NAV=/agibot/software/nav

sec "NAV CONFIG TREE (names only, depth 3)"
find "$NAV/config" -maxdepth 3 2>/dev/null | sort | head -150

sec "PncServiceModule runtime config (first 150 lines)"
head -150 "$NAV/config/vectorflux/tmp/temp_cfg_file_for_PncServiceModule.yaml"

sec "Where the planners / controllers are defined (excluding behaviour trees)"
timeout 60 grep -rnE 'GridBased|Ego[:"]|MPPIController|planner_plugins|controller_plugins|use_astar|[Nn]av[Ff]n|[Aa][Ss]tar|[Hh]ybrid|[Ss]mac|[Dd]ijkstra|[Tt]heta|type: *"' "$NAV/config" 2>/dev/null \
  | grep -v -e '\.bak' -e '/bt_tree/' -e 'mppi::critics' | cut -c1-220 | head -120

sec "Costmap / footprint / inflation"
timeout 60 grep -rnE 'inflation_radius|cost_scaling_factor|robot_radius|footprint|resolution' "$NAV/config" 2>/dev/null \
  | grep -v -e '\.bak' -e '/bt_tree/' -e '^ *#' | cut -c1-200 | head -40

sec "Which behaviour tree / robot config the X2 build points at"
timeout 60 grep -rnE 'bt_tree|\.xml|mppi_controller|vectorflux_common|robot_type|robot_model' "$NAV/config/vectorflux" 2>/dev/null | cut -c1-220 | head -60

sec "Nav processes (command lines)"
ps -eo pid,user,args --no-headers | grep -E 'agibot/software|aimrt|em_run' | grep -v -e grep -e base64 | cut -c1-300 | head -30

sec DONE
