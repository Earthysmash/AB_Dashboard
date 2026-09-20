# A2 Ultra receptionist — AimDK v2.1

## เพิ่มห้องง่าย ๆ / Easy room setup

**ไทย:** ในหน้า Navigation เปิด **＋ Rooms & hotwords** → โหลด `config.local.json` ของคุณ (ครั้งแรกใช้ `config.countries.example.json`) → ใส่ชื่อ เช่น Hong Kong หรือ Singapore → ใส่ map ID และ waypoint ID ที่บันทึกไว้จริง → กด Add room → Download config ชื่อห้องจะถูกเพิ่มเป็น hotword อัตโนมัติ ช่องชื่อเรียกอื่นใส่ภาษาไทยได้ เช่น ฮ่องกง หรือ สิงคโปร์ คั่นหลายชื่อด้วยจุลภาค

คัดลอกไฟล์ที่ดาวน์โหลดไปเป็น `config.local.json` บน Orin แล้วเริ่ม supervisor ใหม่ตอนไม่มีงานนำทางค้างอยู่ ไม่ต้องแก้ Python dictionary เอง โปรแกรมสร้าง dictionary จากรายการ rooms เมื่อเริ่มทำงาน เพิ่มชื่อเดิมอีกครั้งเพื่อแก้ waypoint การแก้ในเว็บยังไม่เปลี่ยนค่าบนหุ่นยนต์จนกว่าจะคัดลอกไฟล์และเริ่มโปรแกรมใหม่

**English:** In Navigation, expand **＋ Rooms & hotwords**, load your `config.local.json` (or `config.countries.example.json` for first setup), enter a room name and its actual saved map/waypoint IDs, then click **Add room → Download config**. The name automatically becomes a hotword. Optional comma-separated aliases can include Thai. Adding the same room name updates its waypoint.

Copy the downloaded configuration to Orin as `config.local.json`, then restart the supervisor with no unfinished navigation task. Python builds the hotword dictionary automatically at startup; no code editing is needed. Browser edits do not modify the running robot configuration.

```text
Hong Kong / Hongkong / ฮ่องกง → configured map ID + Hong Kong waypoint ID
Singapore / สิงคโปร์         → configured map ID + Singapore waypoint ID
```

IDs in the country example are placeholders: replace them with actual saved IDs. A room name alone cannot determine coordinates. AimDK plans the route to the configured waypoint after confirmation and readiness checks. Microphone/ASR integration is still required; these hotwords match recognized text, not raw microphone audio. Reserved commands such as stop/confirm/resume cannot be room names or aliases.

## GitHub

The `receptionist/` folder is part of this project; include it along with `navigation.html`, `js/`, `css/`, and the other required dashboard assets when committing. It is not automatically pushed by these edits. `.gitignore` excludes local configs, `.env`, virtual environments, caches and task journals. Keep example configs in Git; keep real tokens/local deployment settings out. GitHub Pages can host static UI but cannot run this Python supervisor or ROS. Run the supervisor on Orin and access it using the documented SSH tunnel.

Python 3.10+ supervisory navigation prototype. Core uses only the standard library; the AimDK SDK download is not required for its documented HTTP navigation and map calls. This package has not been tested on physical hardware.

Implemented: room aliases (English/Thai text), destination confirmation, saved-map/waypoint validation, planned navigation, obstacle pause, visitor-distance/identity pause, explicit resume after stable observations, measured-stop checks, cancellation, stale-input handling, and persisted task ownership. Restarting with an unfinished task enters FAULT and attempts to pause that task; it never automatically restarts a trip.

Not yet connected: microphone/ASR, spoken TTS, actual robot health/localization feedback, obstacle sensing, visitor detection/tracking, and measured motion. Announcements currently appear as JSON on stdout. The authenticated event input and Python client are provided for these integrations. This is a runnable supervisor and offline demo, not a complete autonomous receptionist ready for public operation. Do not fabricate readiness observations to make it walk.

## Test locally

```bash
python3 receptionist.py demo
python3 -m unittest discover -s tests -v
```

The demo uses simulated observations and a mock navigator only. It walks through room selection, obstacle pause, visitor loss, resume and arrival, with no robot network calls.

## Copy from Windows to Orin using rsync

Use WSL Ubuntu for these commands. `rsync` and SSH must be available on both ends; use your actual robot address and authorized account. The documentation lists `192.168.2.50` for wired Orin access, `192.168.88.88` for the robot AP, and `192.168.100.110` for internal Orin. Verify your network rather than assuming those addresses.

```bash
ROBOT_HOST=192.168.2.50
ssh agi@"$ROBOT_HOST" 'mkdir -p /agibot/data/home/agi/Desktop/a2-receptionist'
rsync -avz --exclude '__pycache__/' --exclude 'runtime/' --exclude '.venv/' --exclude 'config.local.json' \
  /mnt/c/Users/UsEr/Desktop/AgiBot_Dash/receptionist/ \
  agi@"$ROBOT_HOST":/agibot/data/home/agi/Desktop/a2-receptionist/
```

This copies files only and preserves robot-side configuration/runtime. No `--delete` is used. If accessing Orin through the x86 Wi-Fi address, use `ssh -J agi@X86_IP agi@192.168.100.110` and rsync's `-e 'ssh -J agi@X86_IP'` option. Substitute your actual x86 IP.

On Orin:

```bash
cd /agibot/data/home/agi/Desktop/a2-receptionist
python3 -m venv .venv
source .venv/bin/activate
python receptionist.py demo
cp -n config.example.json config.local.json
python receptionist.py inspect --config config.local.json
```

`inspect` only reads the current working map and saved topology points. Configure the actual map ID and point IDs in `config.local.json`; example room IDs are demo values. Create the map, save room waypoints and relocalize in AimMaster. Navigation requires the appropriate locomotion mode (`RL_LOCOMOTION_DEFAULT` per vendor documentation). This program does not switch the robot's motion mode automatically.

## Input contract for the robot integration

The server binds only to `127.0.0.1:8766`. POST `/events` with `Authorization: Bearer TOKEN`. GET `/status` requires the same token. Each observation includes `sent_at` (UNIX acquisition timestamp, seconds) and a monotonically increasing `seq`. Feed each stream independently at a suitable rate; the example requires fresh data within 1.5 seconds. Transport accepts samples at most 1 second old. Do not refresh timestamps on cached observations. Run adapters on the same Orin clock. A 202 response means queued, not that a motion command was accepted; check status/logs.

| type | Required additional fields | Real source needed |
|---|---|---|
| health | localized, locomotion_ready, healthy: booleans; map_id | Verified localization, control mode and robot diagnostics |
| obstacle | blocked: boolean | Valid, fresh safety-zone sensing; invalid scans must not mean clear |
| guest | visible: boolean; track_id: string and distance_m when visible | Stable visitor tracking and calibrated depth/range; cover the visitor behind the robot |
| motion | stopped: boolean | Actual measured body motion, not commanded velocity or task acknowledgement |
| speech | text: string; no seq required | ASR final transcript or local operator input |

Import `EventClient` from `event_client.py` in your adapters. Use `client.send(kind, sampled_at=acquisition_timestamp, **fields)`. Each observation type must have one producer. Track IDs must remain stable, include an adapter-session identity, and never be recycled onto a different person. Another person's detection cannot resume an existing trip. If the original identity cannot be recovered, cancel and enroll a new trip while stopped.

Only exact configured room names/aliases select a destination. Say `confirm` / `ยืนยัน`, `stop` / `หยุด`, or `resume` / `ไปต่อ`. The program pauses for a blocked path or missing/too-close/too-distant visitor and requires an explicit resume after the clear hold. It waits at the destination; automatic return is not implemented.

Use the vendor planner's onboard obstacle avoidance throughout. A person/object detector can supplement sensing but cannot replace geometric obstacle checks. No detector or camera calibration is bundled here because the actual sensor topics and SDK interfaces have not been supplied. The adapter contract above is application-specific, not a claim that these are native A2 topic names.

## Live supervisor (after sensor integration and controlled commissioning)

```bash
export RECEPTIONIST_TOKEN="$(python -c 'import secrets; print(secrets.token_hex(32))')"
python receptionist.py run --config config.local.json --enable-motion
```

Share that token securely with local adapters. In another terminal using the same token, `python event_client.py Alpha` sends a transcript; it cannot bypass fresh sensor checks. Keep only one navigation controller active on the robot; do not run AimMaster navigation and this supervisor concurrently. Local file locking prevents duplicate instances sharing the journal, but does not lock out other robot clients.

On a FAULT with a retained task, inspect the robot and use its independent stop if necessary. A `stop` event requests cancellation; the journal clears only after task termination and measured stop are confirmed. Never delete an unresolved task journal just to start another trip. Exit requests a pause and preserves ownership; service startup/restart is deliberately not automated.

Software RPC pause is not an emergency stop, and task PAUSED is not proof of physical stopping. Network failures, process death and loss of power can prevent this process from stopping motion. Commission independent onboard stop/watchdog behavior, clearances, speed, sensing coverage and visitor tracking with a qualified operator before live use. The example distances/timeouts are configuration examples, not validated safety limits for this humanoid.

## Planning and dashboard relationship

Use AimMaster's saved map and waypoint IDs as the shared source of truth. The dashboard can display those same resources, but a rendered map image alone does not provide localization, frame conventions or valid waypoint IDs. This application calls `PlanningNaviToGoal`; it does not replace the robot's locomotion controller or use precision/direct navigation modes. A* or Dijkstra can optimize a future high-level sequence of destinations, but cannot guarantee the shortest traversable route once obstacles, clearance and people change. Rosbridge is unnecessary for these HTTP calls; the existing web dashboard may still use it for ROS telemetry.

## Navigation page controls

Copy the complete dashboard folder when using the web panel: the Python server serves `navigation.html`, `js/`, `css/` and `assets/` from the parent of the `receptionist` directory. Keep that structure on Orin. From WSL, using the actual Orin address:

```bash
ssh agi@192.168.2.50 'mkdir -p /agibot/data/home/agi/Desktop/AgiBot_Dash'
rsync -avz --exclude '.git/' --exclude '__pycache__/' --exclude 'runtime/' --exclude '.venv/' --exclude 'config.local.json' \
  /mnt/c/Users/UsEr/Desktop/AgiBot_Dash/ \
  agi@192.168.2.50:/agibot/data/home/agi/Desktop/AgiBot_Dash/
```

On Orin, change to `/agibot/data/home/agi/Desktop/AgiBot_Dash/receptionist` and follow the configuration and live-supervisor steps above. The server listens only on loopback. Keep the token available to paste into the web panel; do not put it into URLs or commit it into files.

On your PC, keep this SSH tunnel running (PowerShell OpenSSH or WSL):

```bash
ssh -N -L 8766:127.0.0.1:8766 agi@192.168.2.50
```

Open **http://127.0.0.1:8766/navigation.html**, select **A2 Ultra**, paste the same `RECEPTIONIST_TOKEN`, then click **Connect supervisor**. Opening the HTML directly or through a different web server does not connect this panel; it uses same-origin authenticated HTTP, without opening the robot control port to the LAN.

1. Choose a configured destination and click **Select room**.
2. Check the room and click **Confirm trip**. Fresh sensor feedback and valid map/waypoint IDs remain mandatory.
3. Read live task state and reason. After an obstacle or visitor pause, click **Resume** only once the supervisor's checks allow it.
4. Click **Stop / cancel** to request cancellation. Wait for confirmed termination and measured stopping; a queued acknowledgement alone does not prove the robot stopped.

Disconnecting the panel, closing the browser or switching the robot picker does not cancel a trip. Switching to X2 disables A2 start/resume controls but keeps cancellation accessible while connected. If the supervisor connection fails, task status is unknown: inspect the robot and use its independent stop when needed. Tokens are held in browser memory only and cleared on disconnect/reload.

The panel loads rooms from `config.local.json` through `/rooms`, polls `/status`, and queues only allowlisted actions through `/command`. It cannot publish health or perception observations. Announcements remain supervisor log output until a TTS adapter is connected.

## Official references

- [AimDK v2.1 quick start: Orin, rsync and deployment directory](https://open-eu.agibot.com/docs/en/aimdk/a2/v2_1/dev_guide/06-second_develop_quick_start)
- [Planned navigation, task state, pause/resume/cancel](https://open-eu.agibot.com/docs/en/aimdk/a2/v2_1/dev_guide/07-08-navigation)
- [Maps and saved topology points](https://open-eu.agibot.com/docs/en/aimdk/a2/v2_1/dev_guide/07-07-map)
- [Interactive development and audio integration](https://open-eu.agibot.com/docs/en/aimdk/a2/v2_1/dev_guide/09-interactive_guide)
