# LAN / AP — วิธีเชื่อมต่อ / Connection guide

## ภาษาไทย

### 1. เข้าเครื่องหุ่นยนต์

ต่อ LAN หรือ Wi-Fi AP แล้วเปิด **PowerShell บนคอมพิวเตอร์** ใช้บัญชีและ IP ที่ผู้ดูแลให้มา IP ของ AP อาจต่างจาก LAN แทน USER และ ROBOT_IP ด้วยค่าจริง:

```powershell
ssh USER@ROBOT_IP
```

### 2. ตรวจ topic

รันใน **หน้าต่าง SSH ของหุ่นยนต์** หลังเปิด environment ของผู้ผลิต ตัวอย่างสำหรับ Humble:

```bash
source /opt/ros/humble/setup.bash
ros2 topic list -t
```

ใช้ ROS_DOMAIN_ID, DDS และ workspace ให้ตรงกับหุ่นยนต์ **คำสั่งดู topic ไม่ต้องใช้ rosbridge หรืออินเทอร์เน็ต**

### 3. ตรวจ rosbridge ก่อนติดตั้ง

```bash
ros2 pkg prefix rosbridge_server
ros2 pkg prefix rosapi
```

ถ้าได้ตำแหน่งทั้งสองแพ็กเกจ ไปขั้น 4 ได้แม้ไม่มีอินเทอร์เน็ต ถ้าขึ้น package not found ให้ตรวจ environment ก่อน หากยังไม่มี ให้ติดตั้งขณะ online หรือเตรียมแพ็กเกจ offline รวม dependencies ให้ตรง Ubuntu / ROS / CPU ของหุ่นยนต์

**คำสั่งติดตั้งสำหรับ Humble ขณะมีอินเทอร์เน็ตเท่านั้น:**

```bash
sudo apt update
sudo apt install ros-humble-rosbridge-suite
```

ติดตั้งครั้งเดียว ไม่ต้องติดตั้งซ้ำทุกครั้งที่ต่อ AP การคัดลอก Python ไม่ได้ติดตั้ง rosbridge ให้

### 4. เปิด bridge แล้วต่อเว็บ

รันใน SSH และเปิดหน้าต่างค้างไว้:

```bash
ros2 launch rosbridge_server rosbridge_websocket_launch.xml
```

ในเว็บเลือก **Robot → Connection → `ws://ROBOT_IP:9090` → Connect → Topics**

เริ่มด้วยช่อง primary/SOC1 ช่องเดียว ถ้าเห็น topic ครบ ให้เว้น SOC0 ว่าง ถ้าอยู่คนละ ROS graph จึงเปิด bridge อีกตัวและกรอก SOC0 ป้าย SOC ไม่ได้ยืนยันตำแหน่งจริงของเซนเซอร์

### ไม่ใช้ rosbridge ได้ไหม?

| วิธี | สถานะ |
|---|---|
| `ros2 topic list -t` ผ่าน SSH | ใช้ได้ถ้า ROS พร้อม แต่แสดงใน terminal |
| rosbridge ที่ติดตั้งแล้วผ่าน AP | ใช้ได้ offline และรองรับในเว็บปัจจุบัน |
| Python/rclpy ส่ง topic list ผ่าน HTTP | ทำได้ แต่ **ยังไม่ได้เพิ่มในเว็บนี้** |
| sensor relay ที่เพิ่มไว้ | ลดขนาดภาพ/จุด แต่ยังส่ง ROS topic จึงยังต้องใช้ rosbridge สำหรับเว็บปัจจุบัน |

ทางเลือก HTTP ต้องมี Python/rclpy ส่วนการบีบอัดภาพต้องมี OpenCV/NumPy ด้วย HTTP ของ receptionist มีไว้ควบคุมงานนำทาง **ไม่ได้ให้รายการ ROS topic หรือสตรีมเซนเซอร์**

### แก้ปัญหา

| อาการ | ตรวจอะไร |
|---|---|
| SSH ไม่ได้ | AP/LAN, IP และบัญชี |
| SSH ได้ ไม่มี topic | ROS environment, domain, DDS และ sensor nodes |
| terminal มี topic เว็บไม่มี | bridge/rosapi, URL/พอร์ต และ environment ของ bridge |
| เห็นชื่อแต่ไม่มีภาพ | ชนิดข้อความ, source, publisher และ QoS |
| ภาพช้า | relay ลดขนาด, throttle 50 ms, ปิดกล้องที่ไม่ใช้ |
| แผนที่ไม่มา | ต้องมี full `nav_msgs/msg/OccupancyGrid`; เว็บไม่สร้าง SLAM เอง |

แทน YOUR_TOPIC ด้วย topic จริงแล้วตรวจบนหุ่นยนต์:

```bash
ros2 topic info /YOUR_TOPIC --verbose
ros2 topic hz /YOUR_TOPIC
```

Hz บนเว็บเป็นอัตราหลัง throttle การลด max points ในเว็บลดงานวาด แต่ไม่ลดข้อมูลบนเครือข่าย ต้องลดที่ relay จึงช่วย bandwidth

## English

### 1. SSH into the robot

Join its LAN or Wi-Fi AP. In **Windows PowerShell**, run `ssh USER@ROBOT_IP` with the actual account/address. AP and LAN addresses may differ.

### 2. Check topics

Inside the **robot's SSH session**, load its vendor ROS environment. For Humble, use the source command in Thai step 2, then `ros2 topic list -t`. Keep the correct domain, DDS and workspace settings. **Topic listing requires neither rosbridge nor internet.**

### 3. Check before installing

Run `ros2 pkg prefix rosbridge_server` and `ros2 pkg prefix rosapi`.

- Both return paths: continue to step 4, even on an offline AP.
- Package not found: check the environment first. If missing, install while online or prepare an offline bundle with dependencies matching Ubuntu, ROS and CPU architecture.

The apt commands above are for **online Humble installation only**. Install once; switching to AP does not require reinstalling. Copying Python scripts does not install rosbridge.

### 4. Start and connect

Run `ros2 launch rosbridge_server rosbridge_websocket_launch.xml` in SSH and keep it running. In the website choose **Robot → Connection → `ws://ROBOT_IP:9090` → Connect → Topics**.

Start with primary/SOC1 only. Leave SOC0 empty if it sees all topics; add another bridge only for another ROS graph. SOC labels identify connections, not verified sensor locations.

### Alternatives

| Method | Status |
|---|---|
| `ros2 topic list -t` over SSH | Available with ROS configured; terminal only |
| Installed rosbridge over AP | Supported offline by the current website |
| Python/rclpy topic list over HTTP | Feasible, **not implemented here yet** |
| Included sensor relay | Reduces payloads but publishes ROS topics; browser delivery still needs rosbridge |

An HTTP alternative needs existing Python/rclpy; compression additionally needs OpenCV/NumPy. The receptionist HTTP server handles navigation supervision, **not ROS discovery or sensor streaming**.

### Troubleshooting

| Symptom | Check |
|---|---|
| SSH fails | AP/LAN, address and account |
| SSH works, no topics | Environment, domain, DDS and publishers |
| Terminal sees topics, browser does not | Bridge/rosapi, endpoint and bridge environment |
| Names but no data | Type, source, publisher and QoS compatibility |
| Slow images | Robot-side resizing, 50 ms throttle, fewer cameras |
| No map | A full `OccupancyGrid` must exist; the browser does not create SLAM |

Use the topic info/hz commands above with a real topic. Browser Hz measures delivered messages after throttling. Browser max-points reduces rendering work; the robot relay reduces network traffic.

## ต่อไป / Next

- [Camera relay](sensor_bridge/README.md)
- [A2 receptionist and SSH tunnel](receptionist/README.md)
- [Quick start / เริ่มต้น](README.md)
