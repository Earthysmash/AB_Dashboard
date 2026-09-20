/* Offline configuration editor: never sends a goal or changes a running task. */
(() => {
  const host=document.querySelector('.receptionist .body');
  const panel=document.createElement('details');panel.style.marginTop='18px';
  panel.innerHTML=`<summary>＋ Rooms &amp; hotwords / เพิ่มชื่อห้อง</summary>
  <p class="note">Load your config.local.json (or config.example.json for first setup). Add a country name and its saved waypoint. Download the updated config, copy it to Orin, then restart the supervisor while idle. This does not change a running trip.</p>
  <label>1. Load configuration / เปิดไฟล์ config <input id="roomConfig" type="file" accept=".json"></label>
  <div class="rec-layout"><label>Room name / ชื่อห้อง<input id="roomName" placeholder="Hong Kong"></label><label>Other hotwords, comma-separated / ชื่อเรียกอื่น<input id="roomAliases" placeholder="ฮ่องกง, Hongkong"></label><label>Map ID<input id="roomMap" inputmode="numeric" placeholder="Saved map ID"></label><label>Waypoint ID / จุดหมาย<input id="roomPoint" inputmode="numeric" placeholder="Saved point ID"></label></div>
  <div class="rec-actions"><button id="roomAdd" class="pb" disabled>Add room / เพิ่มห้อง</button><button id="roomSave" class="pb g" disabled>↓ Download config</button></div>
  <p id="roomFeedback" role="status"></p><ul id="roomList"></ul>
  <p class="note">The name automatically becomes a hotword. Use Add room with the same name to update its waypoint. Map import alone cannot provide a valid waypoint. Speech recognition must still be connected.</p>`;
  host.append(panel);
  const el=id=>document.getElementById(id);
  let config=null;
  const normalize=text=>text.normalize('NFKC').toLowerCase().replace(/^[ .!?ฯ]+|[ .!?ฯ]+$/g,'').replace(/\s+/g,' ');
  const reserved=new Set(['stop','cancel','หยุด','ยกเลิก','confirm','yes','ยืนยัน','ใช่','continue','resume','ไปต่อ','เดินต่อ']);
  function validate(rooms){
    const seen=new Set();
    for(const room of rooms){
      if(typeof room.name!=='string'||!room.name.trim()||!Array.isArray(room.aliases||[]))throw Error('Invalid room name or aliases');
      if(!Number.isSafeInteger(room.map_id)||!Number.isSafeInteger(room.point_id)||room.map_id<0||room.point_id<0)throw Error('Map and waypoint IDs must be nonnegative safe integers');
      for(const text of [room.name,...(room.aliases||[])]){
        if(typeof text!=='string')throw Error('Hotwords must be text');
        const key=normalize(text);
        if(!key||reserved.has(key)||seen.has(key))throw Error('Duplicate or reserved hotword: '+text);
        seen.add(key);
      }
    }
  }
  function render(){
    el('roomList').replaceChildren();
    for(const room of config.rooms){const li=document.createElement('li');li.textContent=`${room.name} → map ${room.map_id}, point ${room.point_id} · hotwords: ${[room.name,...(room.aliases||[])].join(', ')}`;el('roomList').append(li);}
    el('roomAdd').disabled=false;el('roomSave').disabled=false;
  }
  el('roomConfig').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    try{
      if(file.size>1000000)throw Error('Configuration file too large');
      const value=JSON.parse(await file.text());
      if(!Array.isArray(value.rooms)||typeof value.pnc_url!=='string'||typeof value.map_url!=='string')throw Error('Select a receptionist configuration file');
      validate(value.rooms);config=value;render();el('roomFeedback').textContent='Loaded. Existing connection settings will be preserved.';
    }catch(error){el('roomFeedback').textContent=error.message;}
  };
  el('roomAdd').onclick=()=>{
    try{
      const name=el('roomName').value.trim();
      const ids=['roomMap','roomPoint'].map(id=>{const s=el(id).value.trim();if(!/^\d+$/.test(s))throw Error('Enter the saved map ID and waypoint ID');return Number(s);});
      const aliases=[...new Map(el('roomAliases').value.split(',').map(s=>s.trim()).filter(s=>s&&normalize(s)!==normalize(name)).map(s=>[normalize(s),s])).values()];
      const room={name,aliases,map_id:ids[0],point_id:ids[1]};
      const rooms=config.rooms.filter(r=>normalize(r.name)!==normalize(name));rooms.push(room);validate(rooms);
      config.rooms=rooms;render();el('roomFeedback').textContent='Added to configuration. Download it to apply on the robot; no motion was requested.';
    }catch(error){el('roomFeedback').textContent=error.message;}
  };
  el('roomSave').onclick=()=>{
    validate(config.rooms);
    const url=URL.createObjectURL(new Blob([JSON.stringify(config,null,2)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='config.local.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
})();
