# Efficient dashboard sensor streams

Run this read-only ROS 2 relay on the robot computer that can receive the selected topics. It accepts standard `sensor_msgs/Image` for color/depth and `PointCloud2` for LiDAR. Select actual topics for your X2 or A2; no A2 topic names are assumed. It does not need the proprietary SDK for these standard messages.

The relay publishes separate visualization topics. It never changes the camera driver, map, controller or original sensor streams. Do not feed these downsampled outputs into navigation, obstacle avoidance or calibrated perception: no resized CameraInfo is published.

## Configure on the robot

Install the packages for your ROS distribution if missing (Humble example):

```bash
sudo apt install python3-opencv python3-numpy ros-humble-cv-bridge ros-humble-sensor-msgs-py
source /opt/ros/humble/setup.bash
```

Use the robot's correct ROS_DOMAIN_ID and DDS configuration, as in CONNECTIONS.md or the vendor's instructions. Run `ros2 topic list -t` and `ros2 topic info -v YOUR_TOPIC` to check the actual type and publisher QoS. Do not guess an `image_raw` path from a compressed topic name.

Copy `streams.example.json` to `streams.local.json`. Replace the camera input placeholder with a real raw **color** Image topic. Set depth and LiDAR inputs to their real topics to enable them; empty inputs disable those streams. Each output must be a different topic from every input. For another camera, run another instance with a different output topic via a separate config/process; the supplied instance has one color camera slot.

```bash
python3 sensor_bridge.py --config streams.local.json
```

- Camera defaults: maximum width 640 pixels, preserve aspect ratio, JPEG quality 75, target 20 Hz. Lower width to 480 or quality to 60 if bandwidth is limited. Resolution reduction happens BEFORE network transport to the browser.
- Depth defaults: width 320, 10 Hz. Retains 16UC1 millimetres or 32FC1 metres, using nearest-neighbor resizing. Depth is not passed through lossy JPEG; numeric distances remain available in the dashboard.
- LiDAR defaults: at most 4,000 sampled XYZ points, 10 Hz. Handles field offsets, row padding and endianness. Drops nonfinite XYZ and strips other fields from this visualization output.
- Each subscription retains only the latest sample; timers do not republish a cached frame. Original header stamps/frame IDs are preserved. Output is reliable, volatile, queue depth 1 for rosbridge compatibility. Input defaults to best-effort, volatile, depth 1; set `reliable` only if supported by the publisher.

The configured FPS is an upper bound, not a promise. It cannot exceed incoming sensor frequency or available CPU/network capacity. This relay uses a single ROS executor, so heavy encoding can lower other stream rates. Keep resolution low, disable unused streams, or split them into separate processes if measurements show contention.

## Select the streams in the website

1. Connect rosbridge as usual. Open **Topics**, then refresh.
2. Bind Front RGB to `/dashboard/front/image/compressed` on the appropriate SOC.
3. Bind Depth to `/dashboard/depth/image` and, on Navigation, LiDAR to `/dashboard/lidar/points` when enabled.
4. In **Connection**, set image throttle to **50 ms** for up to 20 camera messages/sec, then reconnect. Older saved settings may still be 100 ms. Camera role limits formerly capped rates at 2.5–3.3 Hz; they now allow up to about 30 Hz before the user throttle is applied. Depth allows up to 10 Hz through its browser subscription.
5. Disable unused camera bindings to save bandwidth. Confirm the displayed delivered Hz and compare against `ros2 topic hz /dashboard/front/image/compressed`.

The live depth palette defaults to 0.2–5 m; choose another upper range in its panel. Invalid returns remain dark. LiDAR top-view axes are +X up and +Y left, with all heights included; coordinates remain in the incoming sensor frame, not automatically transformed into a map frame. The 3D view no longer applies an artificial vertical flattening factor.

## Transfer files

From Windows WSL, replace ROBOT_IP with the confirmed robot address:

```bash
ssh agi@ROBOT_IP 'mkdir -p /agibot/data/home/agi/Desktop/AgiBot_Dash/sensor_bridge'
rsync -avz --exclude '__pycache__/' --exclude 'streams.local.json' \
  /mnt/c/Users/UsEr/Desktop/AgiBot_Dash/sensor_bridge/ \
  agi@ROBOT_IP:/agibot/data/home/agi/Desktop/AgiBot_Dash/sensor_bridge/
```

Start manually from that directory. Refresh the updated local website, or also copy the updated `js/`, `navigation.html` and `x2_command_center.html` if the site itself is hosted on the robot. No robot deployment or live rate measurement has been performed during development.

