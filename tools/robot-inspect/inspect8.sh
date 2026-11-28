#!/bin/bash
# READ-ONLY inspection #8: the exact request/response fields of the relocalization, current-pose and navigation
# protocols, read from the protobuf descriptors compiled into the robot's software. Only reads files.
exec 2>&1
sec(){ echo; echo "=================== $1"; }

sec HOST
hostname

sec "Binaries that contain the protocol definitions"
FILES=$(timeout 150 grep -rlaF -e PubCurrentPose -e StartNormalRelocalization -e LocStatusHeartBeat \
  /agibot/software --include='*.so' --include='*.so.*' 2>/dev/null | head -12)
[ -z "$FILES" ] && FILES=$(timeout 150 grep -rlaF -e PubCurrentPose -e StartNormalRelocalization /agibot/software/nav/bin /agibot/software/nav/lib 2>/dev/null | head -12)
echo "$FILES"

sec "Protocol definitions (decoded)"
[ -n "$FILES" ] && timeout 120 python3 -u -c "$(echo __PYB64__ | base64 -d)" $FILES | head -2500

sec DONE
