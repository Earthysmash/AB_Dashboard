# นำเข้าแผนที่ / Import a map

## ภาษาไทย

**A2 AimDK v2.1 มี API สำหรับดึงแผนที่** ใช้ผ่าน SSH บน Orin หรือ LAN ที่เข้าถึง map service ได้ ไม่ใช่คำสั่ง grep (grep ใช้ค้นข้อความ) ไม่มีอินเทอร์เน็ตก็ใช้ได้เมื่ออยู่เครือข่ายหุ่นยนต์

1. ต่อ LAN/AP และตรวจ topic ตาม [CONNECTIONS.md](CONNECTIONS.md) การ export แผนที่ด้วย HTTP ไม่ต้องใช้ rosbridge
2. เปิด PowerShell ในโฟลเดอร์โครงการ แทน ROBOT_IP ด้วย IP ของ Orin ที่เข้าถึงได้ และเปลี่ยนบัญชี agi หากเครื่องใช้ชื่ออื่น:

```powershell
scp tools/export-a2-map.py agi@ROBOT_IP:/agibot/data/home/agi/Desktop/export-a2-map.py
ssh agi@ROBOT_IP
```

3. ใน SSH บน Orin:

```bash
cd /agibot/data/home/agi/Desktop
python3 export-a2-map.py --output a2-map.json
exit
```

สคริปต์ใช้ Python standard library ไม่ต้องดาวน์โหลด SDK ค่าเริ่มต้น service คือ `http://192.168.100.110:50807` ตามเอกสารผู้ผลิต ถ้าของคุณต่าง ให้ระบุ `--url http://ACTUAL_HOST:50807` ถ้าต้องการแผนที่อื่นให้ระบุ `--map-id ACTUAL_ID` ถ้าไฟล์ปลายทางมีแล้วให้ใช้ชื่อใหม่ สคริปต์ไม่เขียนทับ

4. กลับมาที่ PowerShell:

```powershell
scp agi@ROBOT_IP:/agibot/data/home/agi/Desktop/a2-map.json .
```

5. เปิด Navigation → ช่องแผนที่ → **↥ Import map / นำเข้า** → เลือก `a2-map.json` หรือภาพ `.png` กด **Live map** เพื่อกลับไปดู topic สด เปลี่ยนธีมด้วยปุ่ม ☀/☾ ด้านบน

ไฟล์นำเข้าเป็น **ภาพตัวอย่างเท่านั้น** ไม่เปลี่ยนแผนที่ในหุ่นยนต์ ไม่สร้าง waypoint และไม่รับรองสเกล/พิกัดของหุ่นยนต์ จำกัดไฟล์ 32 MB และภาพ 16 ล้านพิกเซล รองรับ PNG หรือ JSON จาก Get2DWholeMap ที่มี map_data เป็น base64 PNG ไม่รองรับ YAML/PGM ในรุ่นนี้

**X2:** อย่าใช้ API A2 โดยเดาว่าเหมือนกัน หากมี PNG จากเครื่องมือผู้ผลิตสามารถนำเข้าดูได้ ส่วนการ export ต้องตรวจอินเทอร์เฟซของ X2 รุ่นที่ติดตั้งก่อน

## English

**A2 AimDK v2.1 exposes a read-only map API.** Call it from an SSH session on Orin or a LAN host that can reach the service. `grep` searches text; it does not export a map. Internet and rosbridge are unnecessary for this HTTP export.

1. Join the robot LAN/AP. For live topics, follow [CONNECTIONS.md](CONNECTIONS.md).
2. From PowerShell in the project folder, use the scp/ssh commands above to copy `tools/export-a2-map.py` to Orin. Replace ROBOT_IP and the account with actual values.
3. In SSH, run the Python export command above. It exports the current working map by default using only Python's standard library. Use `--map-id ACTUAL_ID` for another map, or `--url http://ACTUAL_HOST:50807` if the vendor default address differs. Existing output files are not overwritten.
4. Exit SSH and copy `a2-map.json` back with the second scp command.
5. In Navigation, click **↥ Import map**, choose JSON or PNG, and use **Live map** to return to ROS data. The ☀/☾ header button switches dark/light themes and saves the preference.

Imports are **display-only previews**, separate from live map messages. They do not upload maps to the robot, create goals or establish localization/scale. Limits: 32 MB file, 16 million pixels. Supported: PNG and Get2DWholeMap JSON containing base64 PNG map_data. YAML/PGM is not supported in this version.

For X2, import a vendor-exported PNG if available. The A2 API is not assumed compatible with X2. Export and hardware behavior remain unverified on your physical robot.

Reference: [AgiBot A2 v2.1 Map Management](https://open-eu.agibot.com/docs/en/aimdk/a2/v2_1/dev_guide/07-07-map).
