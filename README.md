# AgiBot Dashboard — เริ่มต้น / Quick start

นำเข้าแผนที่ผ่าน SSH/LAN และเปลี่ยนธีม Navigation / Map import over SSH/LAN and Navigation themes: [MAP_IMPORT.md — ไทย / English](MAP_IMPORT.md).

## ภาษาไทย

1. ต่อคอมพิวเตอร์กับ LAN หรือ Wi-Fi AP ของหุ่นยนต์ **ไม่ต้องมีอินเทอร์เน็ต ถ้าติดตั้งแพ็กเกจไว้แล้ว**
2. ทำตาม [คู่มือเชื่อมต่อ](CONNECTIONS.md): SSH → ตรวจ topic → เปิด rosbridge
3. เปิด `x2_command_center.html` สำหรับกล้อง/Depth/ข้อมูลหุ่นยนต์ หรือ `navigation.html` สำหรับ LiDAR/แผนที่
4. เลือก **Robot** ให้ตรงรุ่น กด **Connection** ใส่ `ws://ROBOT_IP:9090` โดยใช้ IP จริง
5. กด **Topics** เลือก topic และ SOC ให้ตรงกับแต่ละช่อง

หากเปิด HTML โดยตรงไม่ได้ ให้เปิด PowerShell ในโฟลเดอร์นี้แล้วรันคำสั่งด้านล่าง จากนั้นเปิด **http://127.0.0.1:8777/x2_command_center.html** ต้องมี Python บนคอมพิวเตอร์ คำสั่งนี้เปิดเว็บเท่านั้น ไม่ได้เปิด ROS

```powershell
python -m http.server 8777 --bind 127.0.0.1
```

### เลือกคู่มือ

| งาน | คู่มือ |
|---|---|
| LAN/AP, offline และ topic list | [CONNECTIONS.md — ไทย / English](CONNECTIONS.md) |
| ลดขนาด image_raw และเพิ่ม Hz | [Sensor relay](sensor_bridge/README.md) |
| A2 นำทางไปห้องต่าง ๆ | [Receptionist](receptionist/README.md) |
| โมเดล X2 และข้อต่อ | [MODEL.md](MODEL.md) |

### การทำงานปัจจุบัน

- กล้อง: รัน relay บนหุ่นยนต์ เลือก output topic แล้วตั้ง throttle **50 ms** เพื่อเป้าหมายสูงสุด **20 Hz** ค่าเก่าที่บันทึกไว้อาจยังเป็น 100 ms อัตราจริงขึ้นกับกล้องและเครือข่าย
- Depth: raw `16UC1` หรือ `32FC1` ช่วงสีเริ่มต้น 0.2–5 เมตร ปรับได้ จุดไม่มีข้อมูลเป็นสีมืด
- LiDAR: +X ขึ้น / +Y ซ้าย รวมทุกความสูงในกรอบเซนเซอร์ ไม่ได้แปลงเข้า map frame
- แผนที่: แสดง `OccupancyGrid` จากหุ่นยนต์ เว็บไม่ได้ทำ SLAM เอง
- A2 receptionist: ปุ่มนำทางส่งคำขอผ่าน Python supervisor ต้องใช้เซิร์ฟเวอร์และ SSH tunnel ตามคู่มือ ไม่ใช่พอร์ต 8777 ยังต้องเชื่อมต่อเซนเซอร์และเสียงจริง
- คำสั่ง X2 เดิมและ A2 AimDK v2.1 ใช้คนละส่วน ไม่ใช้ payload แทนกัน
- ทดสอบแบบ offline แล้ว แต่ยังไม่ได้ยืนยันกับหุ่นยนต์จริง ปุ่มหยุดบนเว็บไม่แทนระบบหยุดอิสระของหุ่นยนต์

## English

1. Join the robot's LAN or Wi-Fi AP. **Internet is unnecessary once required packages are installed.**
2. Follow [CONNECTIONS.md](CONNECTIONS.md): SSH → check topics → start rosbridge.
3. Open `x2_command_center.html` for cameras/depth/telemetry, or `navigation.html` for LiDAR/maps.
4. Select **Robot**, open **Connection**, and enter `ws://ROBOT_IP:9090` using the real address.
5. In **Topics**, select the correct topic and SOC for each panel.

If direct HTML access fails, run the PowerShell command above from this folder and open **http://127.0.0.1:8777/x2_command_center.html**. Python must be installed locally. This serves the website only, not ROS.

### Guides

- [LAN/AP and offline topic discovery — Thai / English](CONNECTIONS.md)
- [Raw camera compression and sensor relay](sensor_bridge/README.md)
- [A2 receptionist and SSH tunnel](receptionist/README.md)
- [X2 model and joint synchronization](MODEL.md)

### Current behavior

- Camera: run the relay, select its output and set throttle to **50 ms** for a target up to **20 Hz**. Saved settings may remain at 100 ms. Actual FPS depends on hardware and network.
- Depth: raw `16UC1` or `32FC1`; adjustable colors default to 0.2–5 m. Invalid returns are dark.
- LiDAR: +X up / +Y left, all heights, in the sensor frame; no map transform is assumed.
- Map: displays a robot-generated `OccupancyGrid`; no browser SLAM.
- A2 receptionist: can request navigation through its Python supervisor. Use its server/SSH tunnel, not port 8777. Real sensor/audio integration is still required.
- Existing X2 commands and A2 AimDK v2.1 use separate interfaces; payloads are not interchangeable.
- Offline tests passed; physical operation and performance remain unverified. Browser stop controls do not replace the robot's independent stop.
