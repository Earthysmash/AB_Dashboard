#!/bin/bash
# READ-ONLY inspection #7: why the map / localization HTTP API stopped answering (404 / timeout).
# Reads uptime, processes, sockets and recent log lines. Creates nothing, changes nothing, restarts nothing.
exec 2>&1
sec(){ echo; echo "=================== $1"; }

sec HOST
hostname; echo "booted: $(uptime -s)"; uptime

sec "LISTENING TCP PORTS"
ss -ltn | head -60

sec "MAP / SLAM / NAV PROCESSES (start time)"
ps -eo pid,user,lstart,args --no-headers | grep -E 'map_manager|slam|vectorflux|auto_integrated|perception|app_proxy|task_master|aimrt' \
  | grep -v -e grep -e base64 | cut -c1-260 | head -40

sec "RECENT NAV LOG FILES (changed in the last 4 h, newest first)"
LOGS=$(timeout 60 find /agibot/data /agibot/software/nav /var/log -type f \( -name '*.log' -o -name '*.log.*' -o -name '*.txt' \) -mmin -240 \
  \( -ipath '*map_manager*' -o -ipath '*mapping*' -o -ipath '*slam*' -o -ipath '*app_proxy*' -o -ipath '*task_master*' -o -ipath '*nav*' \) \
  -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -12 | cut -d' ' -f2-)
[ -z "$LOGS" ] && echo "(none found or not readable)"
echo "$LOGS"
for f in $(echo "$LOGS" | head -5); do
  echo; echo "----- $f : last errors/warnings"
  grep -aiE 'error|fatal|fail|exception|abort|not found|timeout' "$f" | tail -12 | cut -c1-260
  echo "----- $f : last lines"
  tail -8 "$f" | cut -c1-260
done

sec DONE
