#!/bin/bash
# READ-ONLY inspection #6: which behaviour tree PlanningNaviToPose2D runs on the X2, and which planner/controller it calls.
# Only lists names and reads text files. Creates nothing, changes nothing, sends no commands.
exec 2>&1
sec(){ echo; echo "=================== $1"; }
NAV=/agibot/software/nav
C=$NAV/config/vectorflux_common

sec "a2w behaviour trees (names)"
find "$C/a2w/bt_tree" -maxdepth 2 2>/dev/null | sort

sec "How task types map to trees"
timeout 60 grep -rnE 'PlanningNaviToPose2D|PLANNING_NAVI|planning_navi|PlanningNaviToGoal|bt_tree_name|bt_tree_path|tree_file|bt_xml' \
  "$NAV/config/vectorflux" "$C/a2/app2.yaml" "$NAV/modules/task_worker/config" 2>/dev/null | grep -v '\.bak' | cut -c1-220 | head -60

sec "Planner / controller / speed calls inside the a2w trees"
for f in $(find "$C/a2w/bt_tree" -name '*.xml' 2>/dev/null | sort); do
  echo "----- $f"
  grep -noE '(planner_id|controller_id|traj_controller_id)="[^"]+"|target_speed="[^"]+"|<SubTree ID="[^"]+"|<BehaviorTree ID="[^"]+"' "$f" | sort -t: -k2 -u | head -40
done

sec "Planner definitions in app2.yaml (GridBased / Global / Ego)"
awk '/^  (GridBased|GridBasedAstar|Global|Ego|SmacHybrid):/{p=1;n=0} p{print FNR": "$0; n++} n>14{p=0}' "$C/a2/app2.yaml" | cut -c1-200 | head -90

sec DONE
