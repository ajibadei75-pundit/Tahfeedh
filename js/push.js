/* Call alerts: registers this phone so a call can ring with the app closed. Uses the standard Web Push API. */
const urlB64 = s => { const pad = '='.repeat((4 - s.length % 4) % 4), b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...b].map(c => c.charCodeAt(0))); };
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!window.NH_PUSH_KEY;
async function enableCallAlerts(askUser = true) {
  if (!pushSupported()) { if (askUser) toast('Call alerts are not supported in this browser. Use Chrome on Android, or install the app.', true); return false; }
  if (!session) return false;
  if (Notification.permission === 'default' && askUser) await Notification.requestPermission();
  if (Notification.permission !== 'granted') { if (askUser) toast('Allow notifications to receive call alerts', true); return false; }
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(window.NH_PUSH_KEY) });
    const j = sub.toJSON();
    await api('push_subscribe', { p_token: tk(), p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    localStorage.setItem('nh_push_endpoint', j.endpoint);
    if (askUser) toast('Call alerts are on');
    return true;
  } catch (e) { if (askUser) toast('Could not turn on call alerts. Try again.', true); return false; }
}
async function disableCallAlerts() {
  try {
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) { await api('push_unsubscribe', { p_token: tk(), p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
    localStorage.removeItem('nh_push_endpoint'); toast('Call alerts are off');
  } catch (e) { toast('Could not turn off call alerts', true); }
}
/* Ask the server to alert the callee's phones. Fire-and-forget: the call still rings in the app if this fails. */
async function sendCallAlert(callId) {
  try { await fetch(window.NH_PUSH_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: tk(), call_id: callId }) }); } catch (e) { }
}
