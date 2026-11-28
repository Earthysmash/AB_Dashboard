#!/bin/bash
# READ-ONLY inspection #3: find which port/board exposes AimDK HTTP RPC (MappingService etc.).
# Only reads config files and lists sockets. Changes nothing.
exec 2>&1
sec(){ echo; echo "=================== $1"; }

sec HOST
hostname; ip -4 -o addr show | awk '{print $2, $4}'

sec "LISTENING TCP PORTS"
ss -ltn

sec "AimRT net/http config lines (listen ports, backends)"
timeout 90 grep -rnE --include='*.yaml' --include='*.yml' --include='*.json' \
  'listen_port|listen_ip|http_options|net_plugin|enable_backends|grpc_plugin|mqtt_plugin|broker_addr' \
  /agibot 2>/dev/null | grep -v '\.bak' | cut -c1-220 | head -150

sec "Config files mentioning MappingService / SLAMLocalizationService / PncService"
timeout 90 grep -rlE --include='*.yaml' --include='*.yml' --include='*.json' \
  'MappingService|SLAMLocalizationService|PncService' /agibot 2>/dev/null | grep -v '\.bak' | head -20

sec DONE
