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
  callTimer = setTimeout(async () => { await callTick(); scheduleCallTick(); }, CALL ? 3500 : (document.hidden ? 15000 : 8000));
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
    openChannel(); showDock(); setState('Ringing…'); sendCallAlert(r.id); pingRing(id); watchSetup();
    CALL.ringTimeout = setTimeout(() => { if (CALL && CALL.state === 'ringing-out') { api('call_end', { p_token: tk(), p_id: CALL.id }).catch(() => { }); toast('No answer', true); callCleanup(); } }, 55000);
  } catch (e) { stream.getTracks().forEach(t => t.stop()); toast(e.message, true); }
}

/* ---------- incoming call ---------- */
function showRinging(p) {
  CALL = { id: p.id, room: p.room, role: 'callee', state: 'ringing-in', peer: { id: p.peer_id, name: p.peer_name, code: p.peer_code, role: p.peer_role }, notes: '', iceQ: [], muted: false };
  const d = document.createElement('div'); d.id = 'callRing'; d.className = 'callring'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-label', 'Incoming call');
  d.innerHTML = `<div class="ringbox"><div class="ringavatar">${esc(initials(p.peer_name))}</div><div class="ring-kicker">Incoming call · Noor Hifz</div><h2 style="margin:4px 0 16px">${esc(p.peer_name)}</h2><div class="slide-answer"><div class="sa-track" id="slideTrack"><span class="sa-hint">Slide to allow</span><button class="sa-thumb" id="slideThumb" aria-label="Slide right to allow the call">Allow</button></div><button class="ring-btn decline" onclick="callDecline()" aria-label="Decline call">Decline</button></div></div>`;
  document.body.appendChild(d); startRing();
  bindSlide();
  if (window.NH_AUTO_ANSWER) { window.NH_AUTO_ANSWER = false; setTimeout(() => callAccept(), 400); }   // came from the notification's Answer button
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker && navigator.serviceWorker.getRegistration().then(r => r && r.showNotification('Incoming call', { body: p.peer_name + ' is calling you on Noor Hifz', tag: 'nh-call', icon: '/icons/icon-192.png' })).catch(() => { });
}
async function callAccept() {
  if (!CALL || CALL.state !== 'ringing-in') return;
  let stream; try { stream = await callMic(); } catch (e) { toast('Allow microphone access to answer', true); return; }
  try {
    await api('call_respond', { p_token: tk(), p_id: CALL.id, p_accept: true });
    stopRing(); CALL.stream = stream; CALL.state = 'connecting'; openChannel(); showDock(); setState('Connecting…'); watchSetup();
  } catch (e) { stream.getTracks().forEach(t => t.stop()); toast(e.message, true); stopRing(); callCleanup(); }
}
async function callDecline() { const id = CALL && CALL.id; stopRing(); callCleanup(); if (id) api('call_respond', { p_token: tk(), p_id: id, p_accept: false }).catch(() => { }); }
let CALL_RING_AUDIO = null, ringSched = null;
/* Continuous ring: a two-tone pattern that repeats every few seconds until the call is answered or declined. */
function ringTone() {
  try {
    ringCtx = ringCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (ringCtx.state === 'suspended') ringCtx.resume();
    const schedule = () => {
      const t0 = ringCtx.currentTime + 0.05;
      for (let k = 0; k < 3; k++) {
        const s = t0 + k * 2.2;
        [[0, 660], [0.45, 880]].forEach(([off, f]) => {
          const o = ringCtx.createOscillator(), g = ringCtx.createGain();
          o.type = 'sine'; o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, s + off);
          g.gain.exponentialRampToValueAtTime(0.6, s + off + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, s + off + 0.4);
          o.connect(g); g.connect(ringCtx.destination);
          o.start(s + off); o.stop(s + off + 0.45);
        });
      }
    };
    schedule(); ringSched = setInterval(schedule, 6600);
  } catch (e) { }
}
function startRing() {
  try {
    CALL_RING_AUDIO = new Audio('/audio/ringtone.mp3');
    CALL_RING_AUDIO.loop = true; CALL_RING_AUDIO.volume = 1;
    CALL_RING_AUDIO.onerror = () => { CALL_RING_AUDIO = null; ringTone(); };
    CALL_RING_AUDIO.play().catch(() => { CALL_RING_AUDIO = null; ringTone(); });
  } catch (e) { ringTone(); }
  if (navigator.vibrate) ringTimer = setInterval(() => navigator.vibrate([500, 250, 500, 1200]), 2200);
  document.title = 'Incoming call · Noor Hifz';
}
function stopRing() { clearInterval(ringTimer); ringTimer = null; clearInterval(ringSched); ringSched = null; try { if (CALL_RING_AUDIO) CALL_RING_AUDIO.pause(); } catch (e) { } CALL_RING_AUDIO = null; try { ringCtx && ringCtx.close(); } catch (e) { } ringCtx = null; document.title = "Noor Hifz — Qur'an Memorization & Madrasah Tahfidh"; const r = $('#callRing'); if (r) r.remove(); }

/* ---------- signalling + WebRTC ---------- */
function openChannel() {
  const ch = sb.channel('call:' + CALL.room, { config: { broadcast: { self: false } } }); CALL.ch = ch;
  ch.on('broadcast', { event: 'sig' }, m => onSig(m.payload)).subscribe(st => {
    if (st === 'SUBSCRIBED' && CALL && CALL.role === 'callee') { sig({ t: 'ready' }); let n = 0; CALL.readyT = setInterval(() => { if (!CALL || CALL.answered || n++ > 40) clearInterval(CALL && CALL.readyT); else sig({ t: 'ready' }); }, 500); }
    if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') toast('Could not set up the call connection', true);
  });
}
const sig = o => { if (CALL && CALL.ch) return CALL.ch.send({ type: 'broadcast', event: 'sig', payload: o }).catch(() => { }); };
async function makePc() {
  const pc = new RTCPeerConnection({ iceServers: await iceFor() }); CALL.pc = pc;
  CALL.stream.getTracks().forEach(t => pc.addTrack(t, CALL.stream));
  pc.onicecandidate = e => { if (e.candidate) sig({ t: 'ice', c: e.candidate }); };
  pc.ontrack = e => { if (e.track.kind === 'video') showRemoteVideo(e.streams[0]); else attachRemote(e.streams[0]); };
  pc.onconnectionstatechange = () => {
    if (!CALL) return; const s = pc.connectionState; console.info('[call] connection:', s, 'ICE:', pc.iceConnectionState);
    if (s === 'connected') setLive();
    else if (s === 'disconnected') setState('Reconnecting…');
    else if (s === 'failed') { toast('The connection failed. Please try calling again.', true); callFinish(true); }
  };
  CALL.polite = CALL.role === 'callee'; CALL.makingOffer = false; CALL.ignoreOffer = false;
  pc.onnegotiationneeded = async () => {
    if (!CALL || !CALL.ready) return;             // the first offer/answer is handled by the setup steps above
    try { CALL.makingOffer = true; await pc.setLocalDescription(); sig({ t: 'desc', description: pc.localDescription }); }
    catch (e) { } finally { CALL.makingOffer = false; }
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
    } else if (m.t === 'muted') { CALL.peerMuted = !!m.on; updateDockState();
    } else if (m.t === 'force') { CALL.forced = !!m.on; applyMic(); toast(CALL.forced ? 'Your teacher muted your microphone' : 'Your teacher unmuted your microphone');
    } else if (m.t === 'desc') { await handleDesc(m.description);
    } else if (m.t === 'cam') { CALL.remoteCam = !!m.on; if (m.on) showVideoWindow(); updateCamLabels(); if (!m.on && !CALL.vTrack && !CALL.rVideoOn) hideVideoWindow();
    } else if (m.t === 'recite') { setRecite(!!m.on);
    } else if (m.t === 'share') { CALL.shared = m.doc || null; updateDockState(); if (CALL.shared) toast('The teacher shared a document: ' + CALL.shared.title);
    } else if (m.t === 'away') { if (m.on) toast('Warning: the student left the app during recitation', true); else toast('The student is back in the app');
    } else if (m.t === 'bye') { toast('The call has ended'); callFinish(false); }
  } catch (e) { toast('Call setup problem — please try again', true); }
}
function attachRemote(stream) {
  if (!CALL || CALL.audio) return;
  const a = document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); a.srcObject = stream; CALL.audio = a; a.volume = AUDIO_LEVELS[CALL.audioMode || 'speaker'];
  const d = $('#callDock'); if (d) d.appendChild(a);
  const p = a.play && a.play(); if (p && p.catch) p.catch(() => toast('Tap the screen to hear the call'));
  try {   // level meter so the listener can see the other person speaking
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(); an.fftSize = 256; src.connect(an);
    const buf = new Uint8Array(an.frequencyBinCount); CALL.meterCtx = ctx;
    CALL.meterT = setInterval(() => { an.getByteFrequencyData(buf); let s = 0; for (const v of buf) s += v; const m = $('#cdMeter'); if (m) m.style.width = Math.min(100, Math.round(s / buf.length / 90 * 100)) + '%'; }, 100);
  } catch (e) { }
}
function setLive() {
  clearTimeout(CALL.watchT); clearTimeout(CALL.failT);
  setCallMediaSession(true); CALL.ready = true; capAudio();
  if (!CALL || CALL.state === 'live') return; CALL.state = 'live'; CALL.t0 = Date.now(); setState('Connected');
  CALL.clockT = setInterval(() => { const s = Math.floor((Date.now() - CALL.t0) / 1000), el = $('#cdTime'); if (el) el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }, 1000);
  CALL.statT = setInterval(async () => {
    try {
      const st = await CALL.pc.getStats(); let rtt = null, lost = 0, recv = 0;
      st.forEach(r => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.currentRoundTripTime != null) rtt = r.currentRoundTripTime; if (r.type === 'inbound-rtp' && r.kind === 'audio') { lost = r.packetsLost || 0; recv = r.packetsReceived || 0; } });
      const loss = recv ? lost / (lost + recv) : 0, q = el => { const e = $('#cdQ'); if (e) e.textContent = el; };
      q(rtt !== null && rtt > .5 || loss > .1 ? 'Poor connection' : rtt !== null && rtt > .25 || loss > .03 ? 'Fair connection' : 'Good connection');
      const poor = rtt !== null && rtt > .5 || loss > .1; CALL.poorCount = poor ? (CALL.poorCount || 0) + 1 : 0;
      if (CALL.poorCount === 4 && CALL.vTrack) toast('Weak connection. Turn your camera off to keep the audio clear.', true);
    } catch (e) { }
  }, 3000);
}

/* ---------- in-call UI ---------- */
const isStaffRole = () => ['teacher', 'scholar', 'madrasah_admin'].includes(session.role);
function showDock() {
  if ($('#callDock')) return;
  const staff = isStaffRole(), student = !!CALL.peer.code;
  const ini = esc(initials(CALL.peer.name)), nm = esc(CALL.peer.name);
  const I = {
    mic: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    cam: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="3" y="7" width="13" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M16 10.5l5-3v9l-5-3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    ear: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M5 14v-2a7 7 0 0 1 14 0v2" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="4" y="13" width="4" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="16" y="13" width="4" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
    doc: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M7 3h7l5 5v13H7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 3v5h5M10 13h6M10 17h6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    rec: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="5.5" fill="currentColor"/><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    share: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M5 19L19 5M10 5h9v9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    notes: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    spk: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    end: '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M3 14c4.5-4.5 13.5-4.5 18 0l-2.4 3.2c-.3.4-.8.5-1.2.3l-3-1.4a1 1 0 0 1-.6-.9v-2.2c-1.6-.5-3.2-.7-4.8-.7s-3.2.2-4.8.7v2.2a1 1 0 0 1-.6.9l-3 1.4c-.4.2-.9.1-1.2-.3z" fill="currentColor"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  const btn = (id, icon, cap, fn, extra = '') => `<div class="cd-ctl"><button class="cd-circle" ${id ? `id="${id}"` : ''} onclick="${fn}" aria-pressed="false" aria-label="${cap}" ${extra}>${icon}</button><span class="cd-cap">${cap}</span></div>`;
  const row1 = btn('cdMute', I.mic, 'Mute', 'callMute()') + btn('cdVideo', I.cam, 'Camera', 'callVideo()') + btn('cdSelf', I.ear, 'Hear me', 'callSelfHear()', 'title="Hear your own voice (use headphones)"');
  const row2 = btn('', I.doc, 'Documents', 'openLibrary()') + (staff && student ? btn('cdRecite', I.rec, 'Recite', 'callRecite()') : '<div class="cd-ctl"></div>') + (staff && student ? btn('', I.share, 'Share', 'callShareDoc()') : '<div class="cd-ctl"></div>');
  const bottomL = btn('cdSpeaker', I.spk, 'Speaker', 'callAudioMode()');
  const bottomR = staff && student ? btn('', I.rec, 'Record', 'callRecord()') : '<div class="cd-ctl"></div>';
  const d = document.createElement('div');
  d.id = 'callDock'; d.className = 'calldock'; d.setAttribute('role', 'region'); d.setAttribute('aria-label', 'Live call');
  d.innerHTML = `
    <div class="cd-top">
      <button class="cd-icon" id="cdMinBtn" onclick="callToggleMin()" aria-label="Minimise call" title="Minimise">${I.down}</button>
      <span class="cd-live"><i aria-hidden="true"></i>Live</span>
    </div>
    <video id="cdStageVideo" class="cd-stagevideo" autoplay playsinline style="display:none"></video>
    <div class="cd-avatar-lg" aria-hidden="true">${ini}</div>
    <div class="cd-name">${nm}</div>
    <div class="cd-state"><span id="cdState">Calling…</span></div>
    <div class="cd-timer" id="cdTime">00:00</div>
    <span class="cd-q" id="cdQ"></span>
    <div class="cd-body">
      <div class="cd-meter" aria-hidden="true"><i id="cdMeter"></i></div>
      <div class="cd-grid3" role="group" aria-label="Call controls">${row1}${row2}</div>
      <div class="cd-bottom">${bottomL}<div class="cd-ctl cd-endwrap"><button class="cd-circle cd-endc" onclick="callHangup()" aria-label="End call">${I.end}</button><span class="cd-cap">End</span></div>${bottomR}</div>
      ${staff ? `<div class="cd-extra">${student ? '<button class="cd-pill" id="cdForce" onclick="callForce()" aria-pressed="false">Mute student</button>' : ''}<button class="cd-pill" onclick="callNotes()">Notes</button>${student ? '<button class="cd-pill" onclick="callRecord()">Record</button>' : ''}</div>` : ''}
    </div>
    <div class="cd-minbar">
      <button class="cd-mini" onclick="callToggleMin()" aria-label="Show call">${ini}</button>
      <div class="cd-minmeta"><span class="cd-minname">${nm}</span><span class="cd-mintime" id="cdMinTime">00:00</span></div>
      <button class="cd-minend" onclick="callHangup()" aria-label="End call">${I.end}</button>
    </div>`;
  document.body.appendChild(d);
  document.body.classList.add('in-call');
  placeDock(d);
  makeDockDraggable(d);
  updateDockState();
  CALL.mirrorT = setInterval(() => { const x = $('#cdTime'), y = $('#cdMinTime'); if (x && y) y.textContent = x.textContent; }, 1000);
}
function placeDock(d) { d.style.left = ''; d.style.top = ''; }   // the open call is centred by CSS
function makeDockDraggable(d) {
  let ox = 0, oy = 0, drag = false;
  const canDrag = e => d.classList.contains('min') && !e.target.closest('button');   // only the minimised card moves
  d.addEventListener('pointerdown', e => {
    if (!canDrag(e)) return;
    drag = true; ox = e.clientX - d.offsetLeft; oy = e.clientY - d.offsetTop; d.setPointerCapture(e.pointerId);
  });
  d.addEventListener('pointermove', e => {
    if (!drag) return;
    const w = d.offsetWidth, h = d.offsetHeight;
    d.style.left = Math.min(Math.max(8, e.clientX - ox), innerWidth - w - 8) + 'px';
    d.style.top = Math.min(Math.max(8, e.clientY - oy), innerHeight - h - 8) + 'px';
  });
  const stop = () => {
    if (!drag) return; drag = false;
    const w = d.offsetWidth, h = d.offsetHeight;
    const toLeft = d.offsetLeft + w / 2 < innerWidth / 2;               // land on the nearer side
    d.style.left = (toLeft ? 8 : Math.max(8, innerWidth - w - 8)) + 'px';
    d.style.top = Math.min(Math.max(8, d.offsetTop), Math.max(8, innerHeight - h - 8)) + 'px';
    try { localStorage.setItem('nh_dock', JSON.stringify({ x: d.offsetLeft, y: d.offsetTop })); } catch (e) { }
  };
  d.addEventListener('pointerup', stop); d.addEventListener('pointercancel', stop);
  window.addEventListener('resize', () => { const el = $('#callDock'); if (el) placeDock(el); });
}
function callToggleMin() {
  const d = $('#callDock'); if (!d) return;
  const min = d.classList.toggle('min');
  d.style.left = ''; d.style.top = '';
  const b = $('#cdMinBtn'); if (b) { b.textContent = '–'; b.setAttribute('aria-label', 'Minimise call'); }
  d.setAttribute('aria-label', min ? 'Call minimised' : 'Live call');
}
function setState(t) { const e = $('#cdState'); if (e) e.textContent = t; }
function applyMic() {
  if (!CALL || !CALL.stream) return;
  const on = !(CALL.selfMuted || CALL.forced);
  CALL.stream.getAudioTracks().forEach(t => { t.enabled = on; });
  updateDockState();
}
function callMute() {
  if (!CALL || !CALL.stream) return;
  if (CALL.forced && !CALL.selfMuted) { toast('Your teacher has muted you', true); return; }
  CALL.selfMuted = !CALL.selfMuted; applyMic(); sig({ t: 'muted', on: CALL.selfMuted });
}
function callForce() {
  if (!CALL || !CALL.peer.code) return;
  CALL.forceOn = !CALL.forceOn; sig({ t: 'force', on: CALL.forceOn });
  toast(CALL.forceOn ? 'Student microphone muted' : 'Student microphone unmuted'); updateDockState();
}
function callSelfHear() {
  if (!CALL || !CALL.stream) return;
  if (CALL.self) { try { CALL.self.pause(); } catch (e) { } CALL.self = null; }
  else { const a = new Audio(); a.srcObject = CALL.stream; a.volume = 0.35; a.play().catch(() => toast('Tap the screen to hear yourself', false)); CALL.self = a; }
  updateDockState();
}
function updateDockState() {
  if (!CALL) return;
  const sp = $('#cdSpeaker'); if (sp) { const md = CALL.audioMode || 'speaker'; sp.textContent = AUDIO_NAMES[md]; sp.setAttribute('aria-pressed', md !== 'speaker'); sp.setAttribute('aria-label', 'Sound level: ' + AUDIO_NAMES[md]); }
  const m = $('#cdMute'); if (m) { m.textContent = CALL.selfMuted ? 'Unmute me' : 'Mute me'; m.setAttribute('aria-pressed', !!CALL.selfMuted); m.disabled = !!CALL.forced && !CALL.selfMuted; }
  const s = $('#cdSelf'); if (s) { s.textContent = CALL.self ? 'Stop hearing myself' : 'Hear myself'; s.setAttribute('aria-pressed', !!CALL.self); }
  const f = $('#cdForce'); if (f) { f.textContent = CALL.forceOn ? 'Unmute student' : 'Mute student'; f.setAttribute('aria-pressed', !!CALL.forceOn); }
  const st = $('#cdState');
  if (st && CALL.state === 'live') st.textContent = (CALL.forced ? 'Muted by your teacher' : CALL.selfMuted ? 'You are muted' : 'Connected') + (CALL.peerMuted ? ' · other person muted' : '');
}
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
  if (c.vTrack) { try { c.vTrack.stop(); } catch (e) { } }   // release the camera when the call ends
  hideVideoWindow();
  [c.ringTimeout, c.readyT, c.clockT, c.statT, c.meterT, c.mirrorT, c.watchT, c.failT].forEach(t => { clearTimeout(t); clearInterval(t); });
  try { c.self && c.self.pause(); } catch (e) { }
  try { c.stream && c.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
  try { c.pc && c.pc.close(); } catch (e) { }
  try { c.meterCtx && c.meterCtx.close(); } catch (e) { }
  try { c.ch && sb.removeChannel(c.ch); } catch (e) { }
  const d = $('#callDock'); if (d) d.remove(); const r = $('#callRing'); if (r) r.remove();
  document.body.classList.remove('in-call');
  setCallMediaSession(false);
  document.body.classList.remove('recite-lock'); const rb = $('#reciteBanner'); if (rb) rb.remove();
}

/* ---- Recitation mode: teacher-started. The student's Qur'an and other pages are locked until it ends. ---- */
const RECITE_LOCKED = ['quran', 'practice', 'library', 'notices'];
function callRecite() {
  if (!CALL || !CALL.peer.code) return;
  CALL.reciteOn = !CALL.reciteOn; sig({ t: 'recite', on: CALL.reciteOn }); setRecite(CALL.reciteOn);
  toast(CALL.reciteOn ? 'Recitation started. The student’s pages are locked.' : 'Recitation ended');
}
function setRecite(on) {
  if (!CALL) return;
  CALL.recite = on;
  document.body.classList.toggle('recite-lock', on);
  if (!isStaffRole()) {
    if (on && typeof view !== 'undefined' && RECITE_LOCKED.indexOf(view) >= 0 && typeof go === 'function') go('progress');
    let b = $('#reciteBanner');
    if (on && !b) { b = document.createElement('div'); b.id = 'reciteBanner'; b.className = 'recite-banner'; b.setAttribute('role', 'status'); b.textContent = 'Recitation in progress. The Qur’an and other pages are paused until your teacher ends it.'; document.body.appendChild(b); }
    if (!on && b) b.remove();
  }
  const r = $('#cdRecite'); if (r) { r.textContent = on ? 'End recitation' : 'Start recitation'; r.setAttribute('aria-pressed', !!on); }
  updateDockState();
}
function callShareDoc() {
  if (!CALL || !CALL.peer.code) return;
  openLibrary(d => { CALL.sharedOut = d; sig({ t: 'share', doc: d }); toast('Shared with the student: ' + d.title); });
}
function callStopShare() { if (!CALL) return; CALL.sharedOut = null; sig({ t: 'share', doc: null }); toast('Sharing stopped'); }
/* A student who leaves the app during recitation is reported to the teacher. */
document.addEventListener('visibilitychange', () => {
  if (CALL && CALL.recite && !isStaffRole()) sig({ t: 'away', on: document.hidden });
});

/* ---- Video: asked for, allowed, then added to the live call. Either side may ask; the other may decline. ---- */
async function handleDesc(desc) {
  if (!CALL || !CALL.pc) return;
  const pc = CALL.pc;
  const collision = desc.type === 'offer' && (CALL.makingOffer || pc.signalingState !== 'stable');
  CALL.ignoreOffer = !CALL.polite && collision;
  if (CALL.ignoreOffer) return;
  try {
    await pc.setRemoteDescription(desc);
    if (desc.type === 'offer') { await pc.setLocalDescription(); sig({ t: 'desc', description: pc.localDescription }); }
  } catch (e) { }
}
function callVideo() {
  if (!CALL || !CALL.ready) { toast('Connect the call first, then turn on your camera', true); return; }
  if (CALL.vTrack) { stopVideo(true); return; }
  startVideo();
}
function lowData() {
  try { if (localStorage.getItem('nh_lowdata') === '1') return true; } catch (e) { }
  const c = navigator.connection; return !!(c && (c.saveData || ['slow-2g', '2g', '3g'].indexOf(c.effectiveType) >= 0));
}
/* Speech needs little data: cap the audio bitrate once the call is connected. */
async function capAudio() {
  try { const s = CALL && CALL.pc && CALL.pc.getSenders().find(x => x.track && x.track.kind === 'audio'); if (!s) return; const p = s.getParameters(); p.encodings = [{ maxBitrate: lowData() ? 16000 : 32000 }]; await s.setParameters(p); } catch (e) { }
}
async function startVideo(confirmed) {
  if (!CALL || !CALL.pc || CALL.vTrack) return;
  if (!confirmed) {
    let state = 'prompt';
    try { if (navigator.permissions && navigator.permissions.query) state = (await navigator.permissions.query({ name: 'camera' })).state; } catch (e) { }
    if (state === 'denied') { openModal(`<h3>Camera is blocked</h3><p class="hint">Open your browser’s site settings for Noor Hifz and set Camera to Allow. Then press Camera on again.</p><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" onclick="closeModal()">OK</button></div>`); return; }
  }
  const low = lowData();
  const size = low ? { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 12, max: 15 } } : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20, max: 24 } };
  let cam;
  try { cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', ...size } }); }
  catch (e) { toast(e && e.name === 'NotAllowedError' ? 'Camera is blocked. Allow it in the browser’s site settings.' : 'Your camera could not start. Check it is not used by another app.', true); return; }
  const track = cam.getVideoTracks()[0];
  CALL.vTrack = track; CALL.vSender = CALL.pc.addTrack(track, cam);
  try { const p = CALL.vSender.getParameters(); p.encodings = [{ maxBitrate: low ? 150000 : 450000 }]; await CALL.vSender.setParameters(p); } catch (e) { }
  sig({ t: 'cam', on: true });
  showVideoWindow(); const l = $('#cvLocal'); if (l) l.srcObject = cam; updateCamLabels();
  const b = $('#cdVideo'); if (b) { b.textContent = 'Stop video'; b.setAttribute('aria-pressed', 'true'); }
}
function stopVideo(tellOther) {
  if (!CALL) return;
  if (CALL.vSender && CALL.pc) { try { CALL.pc.removeTrack(CALL.vSender); } catch (e) { } }
  if (CALL.vTrack) { try { CALL.vTrack.stop(); } catch (e) { } }
  CALL.vTrack = null; CALL.vSender = null;
  if (tellOther) sig({ t: 'cam', on: false });
  const l = $('#cvLocal'); if (l) l.srcObject = null;
  const b = $('#cdVideo'); if (b) { b.textContent = 'Video'; b.setAttribute('aria-pressed', 'false'); }
  updateCamLabels(); if (!CALL.rVideoOn) hideVideoWindow();
}
function showRemoteVideo(stream) {
  if (!CALL) return;
  CALL.rVideoOn = true; showVideoWindow(); updateCamLabels();
  const r = $('#cvRemote'); if (r) r.srcObject = stream;
  const sv = $('#cdStageVideo'); if (sv) sv.srcObject = stream;
  stream.onremovetrack = () => { if (!stream.getVideoTracks().length) { CALL.rVideoOn = false; const x = $('#cvRemote'); if (x) x.srcObject = null; const y = $('#cdStageVideo'); if (y) y.srcObject = null; updateCamLabels(); if (!CALL.vTrack) hideVideoWindow(); } };
}
function showVideoWindow() {
  let w = $('#callVideo');
  if (!w) {
    w = document.createElement('div'); w.id = 'callVideo'; w.className = 'callvideo'; w.setAttribute('role', 'region'); w.setAttribute('aria-label', 'Video call');
    w.innerHTML = `<div class="cv-head"><span class="cd-grip" aria-hidden="true">⋮⋮</span><span class="cv-title">Video</span><button class="cv-btn" onclick="popOutVideo()" aria-label="Pop out video">Pop out</button></div>
      <div class="cv-stage"><video id="cvRemote" autoplay playsinline></video><div class="cv-off" id="cvOff">${esc(CALL ? CALL.peer.name : '')}<br><span>Camera off</span></div><video id="cvLocal" autoplay playsinline muted></video><span class="cv-you" id="cvYou">You: camera off</span><span class="cv-muted" id="cvMuted" style="display:none">Muted</span></div>`;
    document.body.appendChild(w);
    if (typeof makeDraggable === 'function') makeDraggable(w, w.querySelector('.cv-head'));
  }
  w.style.display = 'block';
}
function hideVideoWindow() { const w = $('#callVideo'); if (w) w.remove(); }
/* Each side sees the other's camera, or a tile when it is off. Audio keeps working either way. */
function updateCamLabels() {
  if (!CALL) return;
  const off = $('#cvOff'), you = $('#cvYou'), r = $('#cvRemote'), l = $('#cvLocal');
  if (off) off.style.display = (CALL.rVideoOn && CALL.remoteCam !== false) ? 'none' : 'flex';
  if (you) you.textContent = CALL.vTrack ? 'You: camera on' : 'You: camera off';
  if (l) l.style.display = CALL.vTrack ? 'block' : 'none';
  if (r) r.style.display = CALL.rVideoOn ? 'block' : 'none';
  const b = $('#cdVideo'); if (b) { b.textContent = CALL.vTrack ? 'Camera off' : 'Camera on'; b.setAttribute('aria-pressed', !!CALL.vTrack); }
  const av = document.querySelector('#callDock .cd-avatar-lg'), sv = $('#cdStageVideo');
  if (av) av.style.display = CALL.rVideoOn ? 'none' : '';
  if (sv) sv.style.display = CALL.rVideoOn ? 'block' : 'none';
  const mu = $('#cvMuted'); if (mu) mu.style.display = CALL.peerMuted ? 'block' : 'none';
}
/* Pop out: the other person's video floats above other apps (Picture-in-Picture), where the device supports it. */
function popOutVideo() {
  const r = $('#cvRemote'), l = $('#cvLocal');
  const v = r && r.srcObject && r.style.display !== 'none' ? r : (l && l.srcObject && l.style.display !== 'none' ? l : null);
  if (!v || !document.pictureInPictureEnabled || !v.requestPictureInPicture) { toast('Floating video is not supported on this device or browser', true); return; }
  v.requestPictureInPicture().catch(() => toast('Floating video could not start. Try again with the video on.', true));
}

/* Incoming call: slide the Allow button to the end to answer. Keyboard users press Enter. */
function bindSlide() {
  const t = $('#slideThumb'), tr = $('#slideTrack');
  if (!t || !tr) return;
  const max = () => Math.max(0, tr.clientWidth - t.offsetWidth - 8);
  let sx = 0, drag = false, start = 0;
  t.addEventListener('pointerdown', e => { drag = true; start = e.clientX; t.setPointerCapture(e.pointerId); t.style.transition = ''; });
  t.addEventListener('pointermove', e => { if (!drag) return; sx = Math.min(max(), Math.max(0, e.clientX - start)); t.style.transform = 'translateX(' + sx + 'px)'; });
  const end = () => {
    if (!drag) return; drag = false;
    if (sx >= max() * 0.8) { t.style.transform = 'translateX(' + max() + 'px)'; callAccept(); }
    else { t.style.transition = 'transform .2s'; t.style.transform = 'translateX(0)'; sx = 0; }
  };
  t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end);
  t.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); callAccept(); } });
}

/* Instant ring: the callee listens on a channel for their own user; the caller pings it when calling. */
function listenRing() {
  if (!session || !sb || window.__ringCh) return;
  const c = sb.channel('user:' + session.id);
  c.on('broadcast', { event: 'ring' }, () => { callTick(); });
  c.subscribe(); window.__ringCh = c;
}
function pingRing(userId) {
  try {
    const c = sb.channel('user:' + userId);
    c.subscribe(s => { if (s === 'SUBSCRIBED') { c.send({ type: 'broadcast', event: 'ring', payload: {} }).finally(() => setTimeout(() => sb.removeChannel(c), 800)); } });
  } catch (e) { }
}

/* Connection watchdog: tells the person what is happening instead of waiting silently. */
function watchSetup() {
  if (!CALL) return;
  clearTimeout(CALL.watchT); clearTimeout(CALL.failT);
  CALL.watchT = setTimeout(() => { if (CALL && CALL.state !== 'live') setState('Still connecting…'); }, 8000);
  CALL.failT = setTimeout(() => {
    if (!CALL || CALL.state === 'live') return;
    console.warn('[call] could not connect. ICE state:', CALL.pc && CALL.pc.iceConnectionState, 'signalling:', CALL.pc && CALL.pc.signalingState);
    toast('Could not connect. Check both phones have internet, then try again. On some networks a relay is needed.', true);
    callFinish(true);
  }, 30000);
}
/* Sound level for the other person: Speaker (full), Phone (quieter, for holding to the ear), Mute (silent). */
const AUDIO_LEVELS = { speaker: 1, phone: 0.5, mute: 0 };
const AUDIO_NAMES = { speaker: 'Speaker', phone: 'Phone', mute: 'Muted' };
function callAudioMode() {
  const order = ['speaker', 'phone', 'mute'];
  CALL.audioMode = order[(order.indexOf(CALL.audioMode || 'speaker') + 1) % order.length];
  if (CALL.audio) CALL.audio.volume = AUDIO_LEVELS[CALL.audioMode];
  updateDockState();
  toast('Sound: ' + AUDIO_NAMES[CALL.audioMode]);
}
