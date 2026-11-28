/* Recitation checker. Word-level comparison only: it never judges tajweed or pronunciation.
   Speech recognition is the browser's own (Chrome and Android Chrome work best). */
function chkNormalize(s) {
  return String(s || '').normalize('NFC')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')   // vowel marks, small marks, tatweel
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')             // alef variants -> alef
    .replace(/\u0629/g, '\u0647')                                  // ta marbuta -> ha
    .replace(/\u0649/g, '\u064A')                                  // alef maqsura -> ya
    .replace(/[^\u0621-\u064A\s]/g, ' ')                           // punctuation, digits, Latin letters
    .replace(/\s+/g, ' ').trim();
}
function chkTokens(s) { const n = chkNormalize(s); return n ? n.split(' ') : []; }
/* Edit-distance alignment: each expected word is ok, wrong (different word said), or missed; words said but not expected are extra. */
function chkCompare(expectedText, recitedText) {
  const E = chkTokens(expectedText), R = chkTokens(recitedText), n = E.length, m = R.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n; i >= 0; i--) for (let j = m; j >= 0; j--) {
    if (i === n && j === m) continue;
    const opts = [];
    if (i < n && j < m) opts.push(dp[i + 1][j + 1] + (E[i] === R[j] ? 0 : 1));
    if (i < n) opts.push(dp[i + 1][j] + 1);
    if (j < m) opts.push(dp[i][j + 1] + 1);
    dp[i][j] = Math.min(...opts);
  }
  const ops = []; let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && dp[i][j] === dp[i + 1][j + 1] + (E[i] === R[j] ? 0 : 1)) {
      ops.push(E[i] === R[j] ? { t: 'ok', e: E[i] } : { t: 'wrong', e: E[i], r: R[j] }); i++; j++;
    } else if (i < n && dp[i][j] === dp[i + 1][j] + 1) { ops.push({ t: 'missed', e: E[i] }); i++; }
    else { ops.push({ t: 'extra', r: R[j] }); j++; }
  }
  const ok = ops.filter(o => o.t === 'ok').length;
  return { ops, total: n, ok, score: n ? Math.round(ok / n * 100) : 0 };
}
const CHK = { rec: null, text: '', running: false };
const chkSR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
function chkStop() { if (CHK.rec) { try { CHK.rec.onend = null; CHK.rec.stop(); } catch (e) { } } CHK.rec = null; CHK.running = false; }
function chkStart() {
  const SR = chkSR();
  if (!SR) { toast('Speech recognition is not available in this browser. Try Chrome.', true); return; }
  if (!window.isSecureContext) { toast('Speech recognition needs a secure (https) connection', true); return; }
  chkStop(); CHK.text = '';
  const r = new SR(); r.lang = 'ar-SA'; r.interimResults = true; r.continuous = true;
  r.onresult = e => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript + ' '; CHK.text = t; chkRender(); };
  r.onerror = e => { CHK.running = false; toast(e.error === 'not-allowed' ? 'Allow microphone access to check your recitation' : 'Recognition stopped: ' + e.error, true); chkRender(); };
  r.onend = () => { CHK.running = false; chkRender(); };
  CHK.rec = r; CHK.running = true;
  try { r.start(); } catch (e) { CHK.running = false; toast('Could not start listening. Try again.', true); }
  chkRender();
}
function chkRender() {
  const el = $('#chkOut'); if (!el) return;
  const expected = (PR.rng || []).map(a => a.text).join(' ');
  if (!CHK.text.trim()) { el.innerHTML = `<p class="hint">${CHK.running ? 'Listening… recite the selected ayahs.' : 'Press Start, then recite the selected ayahs.'}</p>`; return; }
  const res = chkCompare(expected, CHK.text);
  const words = res.ops.map(o => o.t === 'extra' ? `<span class="chk extra" title="Extra word">${esc(o.r)}</span>`
    : o.t === 'wrong' ? `<span class="chk wrong" title="You said: ${esc(o.r)}">${esc(o.e)}</span>`
    : `<span class="chk ${o.t}">${esc(o.e)}</span>`).join(' ');
  el.innerHTML = `<div class="chk-words" dir="rtl" lang="ar">${words}</div>
    <p style="margin-top:10px"><b>${res.ok} of ${res.total} words correct (${res.score}%)</b></p>
    <p class="hint">Key: green = correct · underlined = missed · highlighted = different word · struck through = extra. Vowel marks are not compared.</p>`;
}
