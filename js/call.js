/* Noor Hifz — live voice calls
   Audio-only WebRTC. Who may call whom is decided by the database (same gender, student <-> assigned staff).
   Signalling travels over a Supabase Realtime channel whose name is an unguessable room id known only to the two people.
   Audio is peer-to-peer and encrypted by WebRTC; nothing is recorded or stored. */
/* ICE servers: free STUN first, then TURN relay credentials minted by the server (short-lived, secret never in the page).
   If the relay is not configured or unreachable, calls use STUN alone, as before. */
const STUN_FB = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
async function iceFor() {
  const base = STUN_FB.concat(window.NH_TURN || []);
  if (!window.NH_TURN_URL || !session) return base;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 4000);
  try {
    const r = await fetch(window.NH_TURN_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: tk() }), signal: ac.signal });
    if (r.ok) { const j = await r.json(); if (Array.isArray(j.iceServers) && j.iceServers.length) return base.concat(j.iceServers); }
  } catch (e) { } finally { clearTimeout(t); }
  return base;
}
let CALL = null, callPollBusy = false, ringTimer = null, ringCtx = null, ONL = [], PREMODE = null, PRENOTES = '';
const callsOn = () => !!(window.isSecureContext && session && ['user', 'teacher', 'scholar', 'madrasah_admin'].includes(session.role) && window.RTCPeerConnection && navigator.mediaDevices);
const callMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });

/* ---------- polling: incoming calls and call state ---------- */
async function callTick() {
  if (!session || callPollBusy || !window.RTCPeerConnection) return; callPollBusy = true;
  try { handlePoll(await api('call_poll', { p_token: tk() })); } catch (e) { } finally { callPollBusy = false; }
}
let callTimer = null;
function scheduleCallTick() {
  clearTimeout(callTimer);
  callTimer = setTimeout(async () => { await callTick(); scheduleCallTick(); }, document.hidden && !CALL ? 15000 : 3500);
}
scheduleCallTick();
document.addEventListener('visibilitychange', () => { scheduleCallTick(); });
/* Lock-screen and notification controls for a live call (where the phone supports them). */
function setCallMediaSession(live) {
  if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
  if (!live) { navigator.mediaSession.metadata = null; return; }
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'Call: ' + (CALL && CALL.peer ? CALL.peer.name : 'Noor Hifz'), artist: 'Noor Hifz', album: 'Live call' });
  navigator.mediaSession.setActionHandler('pause', () => callMute());
  navigator.mediaSession.setActionHandler('play', () => callMute());
  navigator.mediaSession.setActionHandler('stop', () => callHangup());
}
function handlePoll(p) {
  if (!CALL) { if (p && p.status === 'ringing' && p.direction === 'in') showRinging(p); return; }
  if (!p || p.id !== CALL.id) { if (CALL.state === 'ringing-in') { stopRing(); toast('Missed call'); callCleanup(); } return; }
  if (CALL.state === 'ringing-in' && p.status !== 'ringing') { stopRing(); callCleanup(); return; }          // the caller hung up first
  if (CALL.state === 'ringing-out') {
    if (p.status === 'declined' || p.status === 'missed') { toast(p.status === 'declined' ? `${CALL.peer.name} declined the call` : 'No answer', true); callCleanup(); }
    else if (p.status === 'active') setState('Connecting…');
  }
  if ((CALL.state === 'connecting' || CALL.state === 'live') && p.status === 'ended') { toast('The call has ended'); callFinish(false); }
}

/* ---------- starting a call ---------- */
async function callByCode(code) {
  try { const s = await api('teacher_lookup_student', { p_token: tk(), p_code: code }); return callUser(s.id, s.name, s.code); } catch (e) { toast(e.message, true); }
}
function callOnline(i) { const x = ONL[i]; if (x) callUser(x.id, x.name); }
async function callUser(id, name, code) {
  if (CALL) { toast('You are already in a call', true); return; }
  if (!callsOn()) { toast(!window.isSecureContext ? 'Calls need a secure (https) connection' : 'Voice calls are not supported in this browser', true); return; }
  let stream; try { stream = await callMic(); } catch (e) { toast('Allow microphone access to make a call', true); return; }
  try {
    const r = await api('call_start', { p_token: tk(), p_target_id: id });
    CALL = { id: r.id, room: r.room, role: 'caller', state: 'ringing-out', peer: { id, name, code: code || null }, stream, notes: '', iceQ: [], muted: false };
    openChannel(); showDock(); setState('Calling…'); sendCallAlert(r.id);
    CALL.ringTimeout = setTimeout(() => { if (CALL && CALL.state === 'ringing-out') { api('call_end', { p_token: tk(), p_id: CALL.id }).catch(() => { }); toast('No answer', true); callCleanup(); } }, 55000);
  } catch (e) { stream.getTracks().forEach(t => t.stop()); toast(e.message, true); }
}

/* ---------- incoming call ---------- */
function showRinging(p) {
  CALL = { id: p.id, room: p.room, role: 'callee', state: 'ringing-in', peer: { id: p.peer_id, name: p.peer_name, code: p.peer_code, role: p.peer_role }, notes: '', iceQ: [], muted: false };
  const d = document.createElement('div'); d.id = 'callRing'; d.className = 'callring'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-label', 'Incoming call');
  d.innerHTML = `<div class="ringbox"><div class="ringavatar">${esc(initials(p.peer_name))}</div><div class="meta">Incoming call</div><h2 style="margin:4px 0 16px">${esc(p.peer_name)}</h2><div class="row" style="justify-content:center"><button class="btn" onclick="callAccept()">Answer</button><button class="btn danger" onclick="callDecline()">Decline</button></div></div>`;
  document.body.appendChild(d); startRing();
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker && navigator.serviceWorker.getRegistration().then(r => r && r.showNotification('Incoming call', { body: p.peer_name + ' is calling you on Noor Hifz', tag: 'nh-call', icon: '/icons/icon-192.png' })).catch(() => { });
}
async function callAccept() {
  if (!CALL || CALL.state !== 'ringing-in') return;
  let stream; try { stream = await callMic(); } catch (e) { toast('Allow microphone access to answer', true); return; }
  try {
    await api('call_respond', { p_token: tk(), p_id: CALL.id, p_accept: true });
    stopRing(); CALL.stream = stream; CALL.state = 'connecting'; openChannel(); showDock(); setState('Connecting…');
  } catch (e) { stream.getTracks().forEach(t => t.stop()); toast(e.message, true); stopRing(); callCleanup(); }
}
async function callDecline() { const id = CALL && CALL.id; stopRing(); callCleanup(); if (id) api('call_respond', { p_token: tk(), p_id: id, p_accept: false }).catch(() => { }); }
function startRing() {
  const beep = () => { try { ringCtx = ringCtx || new (window.AudioContext || window.webkitAudioContext)(); const o = ringCtx.createOscillator(), g = ringCtx.createGain(); o.frequency.value = 440; g.gain.value = .15; o.connect(g); g.connect(ringCtx.destination); o.start(); o.stop(ringCtx.currentTime + .6); } catch (e) { } if (navigator.vibrate) navigator.vibrate([400, 200, 400]); };
  beep(); ringTimer = setInterval(beep, 2400); document.title = 'Incoming call · Noor Hifz';
}
function stopRing() { clearInterval(ringTimer); ringTimer = null; try { ringCtx && ringCtx.close(); } catch (e) { } ringCtx = null; document.title = "Noor Hifz — Qur'an Memorization & Madrasah Tahfidh"; const r = $('#callRing'); if (r) r.remove(); }

/* ---------- signalling + WebRTC ---------- */
function openChannel() {
  const ch = sb.channel('call:' + CALL.room, { config: { broadcast: { self: false } } }); CALL.ch = ch;
  ch.on('broadcast', { event: 'sig' }, m => onSig(m.payload)).subscribe(st => {
    if (st === 'SUBSCRIBED' && CALL && CALL.role === 'callee') { sig({ t: 'ready' }); let n = 0; CALL.readyT = setInterval(() => { if (!CALL || CALL.answered || n++ > 20) clearInterval(CALL && CALL.readyT); else sig({ t: 'ready' }); }, 1500); }
    if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') toast('Could not set up the call connection', true);
  });
}
const sig = o => { if (CALL && CALL.ch) return CALL.ch.send({ type: 'broadcast', event: 'sig', payload: o }).catch(() => { }); };
async function makePc() {
  const pc = new RTCPeerConnection({ iceServers: await iceFor() }); CALL.pc = pc;
  CALL.stream.getTracks().forEach(t => pc.addTrack(t, CALL.stream));
  pc.onicecandidate = e => { if (e.candidate) sig({ t: 'ice', c: e.candidate }); };
  pc.ontrack = e => attachRemote(e.streams[0]);
  pc.onconnectionstatechange = () => {
    if (!CALL) return; const s = pc.connectionState;
    if (s === 'connected') setLive();
    else if (s === 'disconnected') setState('Reconnecting…');
    else if (s === 'failed') { toast('The connection failed. Please try calling again.', true); callFinish(true); }
  };
  return pc;
}
async function flushIce() { const q = CALL.iceQ.splice(0); for (const c of q) { try { await CALL.pc.addIceCandidate(c); } catch (e) { } } }
async function onSig(m) {
  if (!CALL || !m) return;
  try {
    if (m.t === 'ready' && CALL.role === 'caller') {
      if (CALL.pc) { if (!CALL.gotAnswer && CALL.pc.localDescription) sig({ t: 'offer', sdp: CALL.pc.localDescription }); return; }   // resend if the first offer was missed
      const pc = await makePc(), o = await pc.createOffer(); await pc.setLocalDescription(o); sig({ t: 'offer', sdp: pc.localDescription });
    } else if (m.t === 'offer' && CALL.role === 'callee') {
      if (CALL.answered) return; CALL.answered = true; clearInterval(CALL.readyT);
      const pc = await makePc(); await pc.setRemoteDescription(m.sdp); await flushIce();
      const a = await pc.createAnswer(); await pc.setLocalDescription(a); sig({ t: 'answer', sdp: pc.localDescription });
    } else if (m.t === 'answer' && CALL.role === 'caller' && !CALL.gotAnswer) {
      CALL.gotAnswer = true; await CALL.pc.setRemoteDescription(m.sdp); await flushIce();
    } else if (m.t === 'ice') {
      if (CALL.pc && CALL.pc.remoteDescription) { try { await CALL.pc.addIceCandidate(m.c); } catch (e) { } } else CALL.iceQ.push(m.c);
    } else if (m.t === 'bye') { toast('The call has ended'); callFinish(false); }
  } catch (e) { toast('Call setup problem — please try again', true); }
}
function attachRemote(stream) {
  if (!CALL || CALL.audio) return;
  const a = document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); a.srcObject = stream; CALL.audio = a;
  const d = $('#callDock'); if (d) d.appendChild(a);
  const p = a.play && a.play(); if (p && p.catch) p.catch(() => toast('Tap the screen to hear the call'));
  try {   // level meter so the listener can see the other person speaking
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(); an.fftSize = 256; src.connect(an);
    const buf = new Uint8Array(an.frequencyBinCount); CALL.meterCtx = ctx;
    CALL.meterT = setInterval(() => { an.getByteFrequencyData(buf); let s = 0; for (const v of buf) s += v; const m = $('#cdMeter'); if (m) m.style.width = Math.min(100, Math.round(s / buf.length / 90 * 100)) + '%'; }, 100);
  } catch (e) { }
}
function setLive() {
  setCallMediaSession(true);
  if (!CALL || CALL.state === 'live') return; CALL.state = 'live'; CALL.t0 = Date.now(); setState('Connected');
  CALL.clockT = setInterval(() => { const s = Math.floor((Date.now() - CALL.t0) / 1000), el = $('#cdTime'); if (el) el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }, 1000);
  CALL.statT = setInterval(async () => {
    try {
      const st = await CALL.pc.getStats(); let rtt = null, lost = 0, recv = 0;
      st.forEach(r => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.currentRoundTripTime != null) rtt = r.currentRoundTripTime; if (r.type === 'inbound-rtp' && r.kind === 'audio') { lost = r.packetsLost || 0; recv = r.packetsReceived || 0; } });
      const loss = recv ? lost / (lost + recv) : 0, q = el => { const e = $('#cdQ'); if (e) e.textContent = el; };
      q(rtt !== null && rtt > .5 || loss > .1 ? 'Poor connection' : rtt !== null && rtt > .25 || loss > .03 ? 'Fair connection' : 'Good connection');
    } catch (e) { }
  }, 3000);
}

/* ---------- in-call UI ---------- */
const isStaffRole = () => ['teacher', 'scholar', 'madrasah_admin'].includes(session.role);
function showDock() {
  if ($('#callDock')) return;
  const staff = isStaffRole();
  const d = document.createElement('div');
  d.id = 'callDock'; d.className = 'calldock'; d.setAttribute('role', 'region'); d.setAttribute('aria-label', 'Live call');
  d.innerHTML = `<div class="cd-head" id="cdHead" title="Drag to move">
      <span class="cd-grip" aria-hidden="true">⋮⋮</span>
      <div class="cd-id"><b>${esc(CALL.peer.name)}</b><span class="cd-sub"><span id="cdState">Calling…</span> · <span id="cdTime">00:00</span> · <span id="cdQ"></span></span></div>
      <button class="cd-icon" id="cdMinBtn" onclick="callToggleMin()" aria-label="Minimise call panel" title="Minimise">–</button>
    </div>
    <div class="cd-body">
      <div class="cd-meter" aria-hidden="true"><i id="cdMeter"></i></div>
      <div class="cd-actions">
        <button class="btn sm ghost" id="cdMute" onclick="callMute()">Mute</button>
        <button class="btn sm ghost" onclick="openLibrary()">Documents</button>
        ${staff ? '<button class="btn sm ghost" onclick="callNotes()">Notes</button>' : ''}
        ${staff && CALL.peer.code ? '<button class="btn sm ghost" onclick="callRecord()">Record session</button>' : ''}
        <button class="btn sm danger" onclick="callHangup()">End call</button>
      </div>
    </div>`;
  document.body.appendChild(d);
  document.body.classList.add('in-call');
  placeDock(d);
  makeDockDraggable(d);
}
function placeDock(d) {
  const saved = (() => { try { return JSON.parse(localStorage.getItem('nh_dock') || 'null'); } catch (e) { return null; } })();
  const w = d.offsetWidth || 300, h = d.offsetHeight || 120;
  const x = saved ? saved.x : Math.round((innerWidth - w) / 2), y = saved ? saved.y : Math.max(8, innerHeight - h - 16);
  d.style.left = Math.min(Math.max(8, x), innerWidth - w - 8) + 'px';
  d.style.top = Math.min(Math.max(8, y), innerHeight - h - 8) + 'px';
}
function makeDockDraggable(d) {
  const head = $('#cdHead'); let ox = 0, oy = 0, drag = false;
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    drag = true; ox = e.clientX - d.offsetLeft; oy = e.clientY - d.offsetTop; head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => {
    if (!drag) return;
    const w = d.offsetWidth, h = d.offsetHeight;
    d.style.left = Math.min(Math.max(8, e.clientX - ox), innerWidth - w - 8) + 'px';
    d.style.top = Math.min(Math.max(8, e.clientY - oy), innerHeight - h - 8) + 'px';
  });
  const stop = () => { if (!drag) return; drag = false; try { localStorage.setItem('nh_dock', JSON.stringify({ x: d.offsetLeft, y: d.offsetTop })); } catch (e) { } };
  head.addEventListener('pointerup', stop); head.addEventListener('pointercancel', stop);
  window.addEventListener('resize', () => { const el = $('#callDock'); if (el) placeDock(el); });
}
function callToggleMin() {
  const d = $('#callDock'); if (!d) return; const min = d.classList.toggle('min');
  const b = $('#cdMinBtn'); if (b) { b.textContent = min ? '+' : '–'; b.setAttribute('aria-label', min ? 'Show call panel' : 'Minimise call panel'); }
}
function setState(t) { const e = $('#cdState'); if (e) e.textContent = t; }
function callMute() { if (!CALL || !CALL.stream) return; CALL.muted = !CALL.muted; CALL.stream.getTracks().forEach(t => { t.enabled = !CALL.muted; }); const b = $('#cdMute'); if (b) b.textContent = CALL.muted ? 'Unmute' : 'Mute'; }
function callRecord() { if (!CALL || !CALL.peer.code) return; PRECODE = CALL.peer.code; PREMODE = 'online'; PRENOTES = CALL.notes; go('tdash'); }
const CALL_TAGS = ['Makhraj', 'Madd', 'Ghunnah', 'Waqf', 'Wrong word', 'Hesitation', 'Tashkeel'];
function callNotes() {
  openModal(`<h3>Notes for ${esc(CALL.peer.name)}</h3><p class="hint">These are added to the comment when you record the session.</p>
    <div class="field" style="margin-top:10px"><label for="cref">Ayah (optional)</label><input id="cref" placeholder="e.g. 67:3"></div>
    <div class="qchips" style="margin:0 0 10px">${CALL_TAGS.map(t => `<button type="button" onclick="callTag('${t}')">${t}</button>`).join('')}</div>
    <div class="field"><label for="cnotes">Notes</label><textarea id="cnotes" oninput="CALL.notes=this.value">${esc(CALL.notes)}</textarea></div><div class="row" style="justify-content:flex-end"><button class="btn" onclick="closeModal()">Done</button></div>`);
}
function callTag(t) { const ref = ($('#cref').value || '').trim(); CALL.notes += (CALL.notes ? '\n' : '') + (ref ? ref + ': ' : '') + t; $('#cnotes').value = CALL.notes; $('#cref').value = ''; }
function applyPre() {
  if (PREMODE) { const r = document.querySelector(`input[name=tmode][value=${PREMODE}]`); if (r) r.checked = true; PREMODE = null; }
  if (PRENOTES) { const c = $('#tcomment'); if (c) c.value = PRENOTES; PRENOTES = ''; }
}

/* ---------- ending ---------- */
async function callHangup() { if (!CALL) return; const id = CALL.id; await sig({ t: 'bye' }); api('call_end', { p_token: tk(), p_id: id }).catch(() => { }); callFinish(false); }
function callFinish(notifyServer) {
  if (!CALL) return; const c = CALL, long = c.t0 && Date.now() - c.t0 > 20000;
  if (notifyServer) api('call_end', { p_token: tk(), p_id: c.id }).catch(() => { });
  callCleanup();
  if (long && session && isStaffRole() && c.peer.code) { PRECODE = c.peer.code; PREMODE = 'online'; PRENOTES = c.notes; toast('Call ended. Record the session now.'); go('tdash'); }
  else if (long) toast('Call ended');
}
function callCleanup() {
  const c = CALL; CALL = null; stopRing(); if (!c) return;
  [c.ringTimeout, c.readyT, c.clockT, c.statT, c.meterT].forEach(t => { clearTimeout(t); clearInterval(t); });
  try { c.stream && c.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
  try { c.pc && c.pc.close(); } catch (e) { }
  try { c.meterCtx && c.meterCtx.close(); } catch (e) { }
  try { c.ch && sb.removeChannel(c.ch); } catch (e) { }
  const d = $('#callDock'); if (d) d.remove(); const r = $('#callRing'); if (r) r.remove();
  document.body.classList.remove('in-call');
  setCallMediaSession(false);
}
