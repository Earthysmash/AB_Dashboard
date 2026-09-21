/* Same-origin supervisor controls. Never publishes ROS movement or fake sensor observations. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let token = '', connected = false, busy = false, timer, generation = 0, state = null;
  const a2 = () => $('robotModel').value === 'a2';
  function controls() {
    const ready = connected && !busy && a2();
    $('recConnect').disabled = connected || busy || !a2();
    $('recDisconnect').disabled = !connected && !token;
    $('recText').disabled = !ready;
    $('recTextSend').disabled = !ready;
    $('recRoom').disabled = !ready || state?.state !== 'IDLE';
    $('recSelect').disabled = !ready || state?.state !== 'IDLE' || !$('recRoom').value;
    $('recConfirm').disabled = !ready || state?.state !== 'CONFIRMING';
    $('recResume').disabled = !ready || !['BLOCKED','WAITING_FOR_VISITOR','PAUSED'].includes(state?.state);
    // Keep cancellation accessible even if the robot picker changes during a trip.
    $('recStop').disabled = !connected || busy;
    $('recModelNote').textContent = a2() ? 'A2 receptionist · saved map waypoints' : 'Select A2 Ultra to start a trip. Existing A2 tasks are not cancelled by switching models.';
  }
  async function api(path, body) {
    const response = await fetch(path, {method: body ? 'POST' : 'GET', cache:'no-store',
      headers:{Authorization:`Bearer ${token}`, ...(body ? {'Content-Type':'application/json'} : {})},
      body: body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(4000)});
    if (!response.ok) {
      const payload = await response.json().catch(()=>({}));
      const error = new Error(payload.error || `Supervisor HTTP ${response.status}`);
      error.status = response.status; throw error;
    }
    return response.json();
  }
  function render(s) {
    state = s;
    $('recState').textContent = s.state.replaceAll('_',' ');
    $('recReason').textContent = s.reason || 'Waiting for a command.';
    $('recDestination').textContent = s.room?.name || '—';
    $('recNav').textContent = s.navigation || '—';
    $('recGuest').textContent = s.guest_id || '—';
    $('recBadge').textContent = 'Live supervisor';
    controls();
  }
  function lost(error) {
    connected = false; clearTimeout(timer);
    $('recBadge').textContent = 'Status unavailable';
    $('recState').textContent = 'Connection lost';
    $('recMessage').textContent = `${error.message}. Robot state is unknown. Check the robot and use its independent stop if needed. Reconnect to refresh.`;
    controls();
  }
  async function poll(epoch) {
    try { const s = await api('/status'); if (epoch !== generation) return; render(s); }
    catch(e) { if (epoch === generation) lost(e); return; }
    timer = setTimeout(() => poll(epoch), 700);
  }
  $('recConnect').onclick = async () => {
    if (!/^https?:$/.test(location.protocol)) { $('recMessage').textContent = 'Open http://127.0.0.1:8766/navigation.html through the SSH tunnel; file:// is not supported.'; return; }
    token = $('recToken').value.trim();
    if (!token) { $('recMessage').textContent = 'Enter the supervisor session token.'; return; }
    const epoch = ++generation; busy = true; controls();
    try {
      const [rooms, s] = await Promise.all([api('/rooms'), api('/status')]);
      if (epoch !== generation) return;
      if (!Array.isArray(rooms.rooms) || typeof s.state !== 'string') throw new Error('Invalid supervisor response');
      $('recRoom').replaceChildren(...rooms.rooms.map(room => new Option(room.name,room.name)));
      connected = true; $('recToken').value = ''; $('recMessage').textContent = 'Connected. Selecting a room does not start walking until you confirm.';
      render(s); timer = setTimeout(() => poll(epoch), 700);
    } catch(e) { if (epoch === generation) lost(e); }
    finally { busy = false; controls(); }
  };
  $('recDisconnect').onclick = () => {
    ++generation; clearTimeout(timer); connected = false; token = ''; state = null;
    $('recBadge').textContent = 'Offline'; $('recState').textContent = 'Panel disconnected';
    $('recMessage').textContent = 'Any active robot task continues. Reconnect to inspect or cancel it.'; controls();
  };
  async function command(action) {
    const epoch = generation; busy = true; controls();
    try {
      await api('/command', {action, ...(action === 'room' ? {name:$('recRoom').value} : {})});
      if (epoch === generation) $('recMessage').textContent = 'Command queued. Check the reported task state; acknowledgement does not confirm movement or stopping.';
    } catch(e) { if (epoch === generation) lost(e); }
    finally { busy = false; controls(); }
  }
  $('recTextForm').onsubmit = async event => {
    event.preventDefault();
    if (!connected || busy || !a2()) return;
    const text = $('recText').value.trim(); if (!text) return;
    const epoch = generation; busy = true; controls();
    try {
      const result = await api('/command', {action:'text', text});
      if (epoch === generation) {
        $('recText').value = '';
        $('recMessage').textContent = `เข้าคิวคำสั่ง: ${result.text} — ดูสถานะด้านบน การเข้าคิวไม่ได้ยืนยันว่าหุ่นทำงานสำเร็จ`;
      }
    } catch(e) {
      if (epoch === generation) {
        if (e.status === 400) $('recMessage').textContent = e.message;
        else lost(e);
      }
    } finally { busy = false; controls(); }
  };
  for (const [id,action] of [['recSelect','room'],['recConfirm','confirm'],['recResume','resume'],['recStop','stop']]) $(id).onclick = () => command(action);
  $('robotModel').addEventListener('change', controls); $('recRoom').addEventListener('change', controls); controls();
})();
