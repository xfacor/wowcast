/* wowcast Remote — control del móvil para la app de TV.
 * Dos formas de conectar:
 *  - Por internet: el QR abre https://wowcast.app/m/#r=SALA&k=CLAVE. Los mensajes van cifrados de extremo
 *    a extremo (AES-GCM) y el servidor solo los reenvía; la clave va tras el «#», que nunca se envía.
 *  - Por Wi-Fi: la propia TV sirve esta página en http://IP:8765/?pin=XXXXXX (necesario para videos y fotos).
 */
'use strict';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};

let state = {};
let channels = [];
let editMode = false;
let editing = null;
let group = '';
let transport = null;
let pendingShare = null;
const devId = store.get('sc_dev', null) || (() => { const id = 'd' + Math.random().toString(36).slice(2, 10); store.set('sc_dev', id); return id; })();
let devName = store.get('sc_name', null) || guessName();

function guessName() {
  const ua = navigator.userAgent;
  const m = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/);
  if (m && m[1] && m[1] !== 'K') return m[1];
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  return L('Móvil');
}
if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
  navigator.userAgentData.getHighEntropyValues(['model']).then((v) => {
    if (v.model) { devName = v.model; store.set('sc_name', devName); }
  }).catch(() => {});
}

// ---------------------------------------------------------------- UI helpers
function toast(msg) {
  const t = $('toast'); t.textContent = tx(msg); t.style.display = 'block';
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.style.display = 'none'; }, 2600);
}
function buzz() { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} }
function setConn(kind, text) {
  $('dot').className = 'dot ' + (kind === 'on' ? 'on' : kind === 'wait' ? 'wait' : '');
  $('connText').textContent = tx(text);
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 't-' + b.dataset.tab));
  if (b.dataset.tab === 'channels') send({ t: 'list' });
  window.scrollTo(0, 0);
}));

// ---------------------------------------------------------------- transportes
// Las dos formas de conectar usan las mismas peticiones: request(método, ruta, parámetros, cuerpo).
class BaseTransport {
  async start() {
    setConn('wait', this.label === 'Wi-Fi' ? 'Conectando (Wi-Fi)…' : 'Conectando (internet)…');
    await this.send({ t: 'hello' });
    this.poll();
  }
  async poll() {
    try {
      const r = await this.request('GET', '/api/state');
      if (r.ok) { setConn('on', this.label === 'Wi-Fi' ? 'Conectado · Wi-Fi' : 'Conectado · internet'); onMessage(r.json); }
      else if (r.status === 403) setConn('', 'PIN incorrecto');
      else if (r.status === 429) setConn('', 'Bloqueado 5 min');
    } catch (e) { setConn('', this.tvOn === false ? 'La TV no está conectada' : 'TV no responde'); }
    setTimeout(() => this.poll(), this.label === 'Wi-Fi' ? 2000 : 3000);
  }
  async send(msg) {
    const full = Object.assign({ mid: Math.random().toString(36).slice(2), dev: devId, name: devName }, msg);
    try {
      const r = await this.request('POST', '/api/cmd', {}, full);
      if (!r.ok) toast(r.status === 403 ? 'PIN incorrecto: vuelve a escanear el QR' : 'Error ' + r.status);
      if (msg.t === 'list' || msg.t === 'hello') {
        const l = await this.request('GET', '/api/list');
        if (l.ok) onMessage(l.json);
      }
    } catch (e) { toast('No se pudo contactar la TV'); }
  }
  stop() {}
}

// Por Wi-Fi: la página la sirve la propia TV.
class LocalTransport extends BaseTransport {
  constructor(pin) { super(); this.pin = pin; this.label = 'Wi-Fi'; this.lan = true; }
  async request(m, p, q = {}, body = null) {
    const qs = new URLSearchParams(Object.assign({ pin: this.pin }, q)).toString();
    const opt = { method: m, cache: 'no-store' };
    if (body != null) { opt.headers = { 'Content-Type': 'application/json' }; opt.body = typeof body === 'string' ? body : JSON.stringify(body); }
    const r = await fetch(p + '?' + qs, opt);
    let json = null; try { json = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, json };
  }
}

// Por internet: relé de wowcast, cifrado de extremo a extremo.
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const b64e = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const rid = () => Math.random().toString(36).slice(2, 12);
class CloudTransport extends BaseTransport {
  constructor(room, key, host, pin) {
    super(); this.room = room; this.keyText = key; this.host = host; this.pin = pin;
    this.label = 'internet'; this.lan = false; this.pending = new Map(); this.parts = new Map(); this.tvOn = null;
  }
  async start() {
    this.key = await crypto.subtle.importKey('raw', b64u(this.keyText), 'AES-GCM', false, ['encrypt', 'decrypt']);
    this.connect();
    await super.start();
  }
  connect() {
    const ws = new WebSocket('wss://api.wowcast.app/v1/relay/' + this.room + '?role=phone');
    this.ws = ws;
    this.opened = new Promise((res) => { ws.onopen = res; });
    ws.onmessage = (e) => this.onFrame(String(e.data)).catch(() => {});
    ws.onclose = () => { if (this.ws === ws) this.ws = null; setTimeout(() => { if (!this.ws) this.connect(); }, 2000); };
  }
  async onFrame(t) {
    if (t[0] === '{') {
      const s = JSON.parse(t);
      if (s.sys === 'tv') { this.tvOn = s.on; if (!s.on) setConn('', 'La TV no está conectada'); }
      return;
    }
    const f = t.split('|'); if (f.length < 4) return;
    const id = f[0], i = +f[1], n = +f[2], data = f.slice(3).join('|');
    let arr = this.parts.get(id); if (!arr) { arr = new Array(n); this.parts.set(id, arr); }
    arr[i] = data;
    if (arr.filter((x) => x != null).length < n) return;
    this.parts.delete(id);
    const raw = b64u(arr.join('').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, this.key, raw.slice(12));
    const msg = JSON.parse(new TextDecoder().decode(plain));
    const cb = this.pending.get(msg.q);
    if (cb) { this.pending.delete(msg.q); cb({ ok: msg.s < 400, status: msg.s, json: msg.b }); }
  }
  async request(m, p, a = {}, b = null) {
    if (!this.ws || this.ws.readyState !== 1) {
      await Promise.race([this.opened, new Promise((r) => setTimeout(r, 4000))]);
      if (!this.ws || this.ws.readyState !== 1) throw new Error('offline');
    }
    const q = rid();
    const body = typeof b === 'string' ? JSON.parse(b) : b;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(JSON.stringify({ q, m, p, a, b: body }))));
    const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
    const enc = b64e(all), size = 200000, n = Math.ceil(enc.length / size), id = rid();
    for (let i = 0; i < n; i++) this.ws.send(id + '|' + i + '|' + n + '|' + enc.slice(i * size, (i + 1) * size));
    return new Promise((res, rej) => {
      this.pending.set(q, res);
      setTimeout(() => { if (this.pending.delete(q)) rej(new Error('timeout')); }, 15000);
    });
  }
  /** Enlace para abrir el mando por Wi-Fi (videos y fotos), si la TV lo incluyó en el QR. */
  lanUrl() { return this.host && this.pin ? 'http://' + this.host + '/?pin=' + encodeURIComponent(this.pin) : null; }
}

// ---------------------------------------------------------------- mensajes de la TV
function onMessage(m) {
  if (m.t === 'state') { state = m; renderState(); }
  else if (m.t === 'list') { channels = m.items || []; renderGroups(); renderList(); }
}

function renderState() {
  $('nowTitle').textContent = state.title || (state.tv ? state.tv + L(' · en el inicio') : L('Conectado'));
  $('nowSub').textContent = [state.group, state.playing === false && state.title ? L('⏸ En pausa') : '', state.count ? tx(state.count + ' canales') : ''].filter(Boolean).join(' · ');
  $('nowNum').textContent = state.num || '–';
  const img = $('nowLogo');
  if (state.logo) { img.src = state.logo; img.style.display = ''; } else img.style.display = 'none';
  $('nowFav').textContent = state.fav ? '⭐' : '☆';
  $('nowFav').style.visibility = state.title ? 'visible' : 'hidden';
  $('sleepInfo').textContent = state.sleepAt ? tx('Se apagará a las ' + new Date(state.sleepAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : L('Sin temporizador');
  $('ver').textContent = state.version ? tx('App de TV v' + state.version) : '';
  renderList(true);
}

function renderGroups() {
  const groups = [...new Set(channels.map((c) => c.g))].slice(0, 40);
  const box = $('groupChips');
  box.innerHTML = '';
  const mk = (label, val) => {
    const b = document.createElement('button');
    b.className = 'chip' + (group === val ? ' on' : '');
    b.textContent = label;
    b.onclick = () => { group = val; renderGroups(); renderList(); };
    box.appendChild(b);
  };
  mk(L('Todos'), ''); mk(L('⭐ Favoritos'), '__fav');
  groups.forEach((g) => mk(g, g));
}

function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

function renderList(onlyHighlight) {
  const box = $('list');
  if (onlyHighlight) {
    box.querySelectorAll('.item').forEach((el) => el.classList.toggle('cur', el.dataset.id === state.id));
    return;
  }
  const q = norm($('q').value);
  let items = channels;
  if (group === '__fav') items = items.filter((c) => c.f);
  else if (group) items = items.filter((c) => c.g === group);
  if (q) items = items.filter((c) => norm(c.name).includes(q) || String(c.n) === q);
  if (!channels.length) { box.innerHTML = '<div class="muted">' + L('La TV aún no tiene canales. Agrega desde World IPTV o envía una lista.') + '</div>'; return; }
  box.innerHTML = items.slice(0, 400).map((c) =>
    `<button class="item${c.id === state.id ? ' cur' : ''}${editMode && !c.e ? ' ro' : ''}" data-id="${esc(c.id)}"><span class="n">${c.n || '★'}</span>` +
    `<span style="flex:1;min-width:0"><div class="nm">${esc(c.name)}${c.f ? ' ⭐' : ''}${c.l ? ' 🔒' : ''}</div>` +
    (c.now ? `<div class="now">${L('Ahora:')} ${esc(c.now)}</div>` : '') +
    `<div class="g">${esc(c.g)}</div></span><span>${editMode ? (c.e ? '✎' : '') : '▶'}</span></button>`
  ).join('') + (items.length > 400 ? `<div class="muted">${tx('… y ' + (items.length - 400) + ' más. Usa la búsqueda.')}</div>` : '');
}
$('list').addEventListener('click', (e) => {
  const el = e.target.closest('.item');
  if (!el) return;
  if (editMode) { openEdit(el.dataset.id); return; }
  buzz(); send({ t: 'play', id: el.dataset.id }); toast('▶ Cambiando de canal');
});

// ---------------------------------------------------------------- películas y series (búsqueda en la TV)
let vodTimer = null;
function searchVod() {
  clearTimeout(vodTimer);
  const q = $('q').value.trim();
  const box = $('vodBox');
  if (!transport || !state.vod || q.length < 2) { box.style.display = 'none'; return; }
  vodTimer = setTimeout(async () => {
    try {
      const r = await transport.request('GET', '/api/vod', { q });
      if (!r.ok) return;
      const j = r.json || {};
      if ($('q').value.trim() !== q) return;
      const items = j.items || [];
      if (!items.length) {
        if (j.loading) { box.style.display = ''; $('vodList').innerHTML = '<div class="muted">' + L('La TV está cargando el catálogo…') + '</div>'; setTimeout(searchVod, 2500); }
        else box.style.display = 'none';
        return;
      }
      box.style.display = '';
      $('vodList').innerHTML = items.map((v) =>
        `<button class="vcard" data-key="${esc(v.key)}" data-type="${v.type}"><div class="p" style="${v.img ? `background-image:url('${esc(v.img).replace(/'/g, '%27')}')` : ''}">` +
        (v.type === 'm' ? '<span data-play="1">▶</span>' : '') + `</div><div class="t">${esc(v.name)}</div>` +
        `<div class="s">${esc([v.year, v.type === 's' ? L('Serie') : L('Película')].filter(Boolean).join(' · '))}</div></button>`
      ).join('');
    } catch (e) {}
  }, 300);
}
$('vodList').addEventListener('click', (e) => {
  const el = e.target.closest('.vcard');
  if (!el) return;
  const play = !!e.target.closest('[data-play]');
  buzz(); send({ t: 'vod', key: el.dataset.key, play });
  toast(play ? L('▶ Reproduciendo en la TV') : L('Abriendo en la TV'));
});

// ---------------------------------------------------------------- acciones
function send(msg) { if (transport) transport.send(msg); else toast('Primero vincula tu TV'); }
function key(k) { buzz(); send({ t: 'key', k }); }
function ctl(a) { buzz(); send({ t: 'ctl', a }); }
function sleepIn(min) { send({ t: 'sleep', min }); toast(min ? `⏾ Apagado en ${min} min` : 'Temporizador cancelado'); }

// D-pad con pulsación sostenida (repite) y gestos de deslizamiento (touchpad).
(function setupPad() {
  const pad = $('pad');
  let hold = null, rep = null, repeated = false, sx = 0, sy = 0, moved = false, startBtn = null;
  const stop = () => { clearTimeout(hold); clearInterval(rep); hold = rep = null; };
  pad.addEventListener('pointerdown', (e) => {
    try { pad.setPointerCapture(e.pointerId); } catch (err) {}
    sx = e.clientX; sy = e.clientY; moved = false; repeated = false;
    startBtn = e.target.closest('button');
    if (startBtn && startBtn.dataset.k !== 'ok') {
      const k = startBtn.dataset.k;
      hold = setTimeout(() => { repeated = true; key(k); rep = setInterval(() => key(k), 140); }, 450);
    }
  });
  pad.addEventListener('pointermove', (e) => {
    if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) > 30) { moved = true; stop(); }
  });
  pad.addEventListener('pointerup', (e) => {
    stop();
    if (repeated) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (moved) {
      if (Math.abs(dx) > Math.abs(dy)) key(dx > 0 ? 'right' : 'left'); else key(dy > 0 ? 'down' : 'up');
    } else if (startBtn) {
      key(startBtn.dataset.k);
    } else {
      key('ok');
    }
  });
  pad.addEventListener('pointercancel', stop);
})();

function toggleKeypad() {
  const k = $('keypad');
  if (!k.children.length) {
    let buf = '';
    const show = () => { k.querySelector('.disp').textContent = buf || 'Canal…'; };
    [1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, 'OK'].forEach((d) => {
      const b = document.createElement('button');
      b.textContent = d;
      b.onclick = () => {
        buzz();
        if (d === '⌫') buf = buf.slice(0, -1);
        else if (d === 'OK') { if (buf) { send({ t: 'num', n: buf }); toast('Canal ' + buf); } buf = ''; }
        else buf = (buf + d).slice(-4);
        show();
      };
      k.appendChild(b);
    });
    const disp = document.createElement('div');
    disp.className = 'disp muted'; disp.style.gridColumn = '1 / -1'; disp.style.textAlign = 'center'; disp.style.fontSize = '22px';
    k.prepend(disp); show();
  }
  k.style.display = k.style.display === 'none' ? 'grid' : 'none';
}

function voice() {
  // El dictado del navegador solo funciona en páginas https; por Wi-Fi (http) se usa el
  // micrófono del propio teclado del móvil (Gboard, Samsung, iOS), que siempre está disponible.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR && window.isSecureContext) {
    const r = new SR();
    r.lang = 'es-ES'; r.interimResults = false; r.maxAlternatives = 1;
    const mic = $('mic');
    mic.classList.add('rec'); $('micText').textContent = L('Escuchando…');
    r.onresult = (e) => { const text = e.results[0][0].transcript; toast('🎤 “' + text + '”'); send({ t: 'voice', q: text }); };
    r.onerror = () => openVoice();
    r.onend = () => { mic.classList.remove('rec'); $('micText').textContent = L('Di un canal: "pon noticias"'); };
    try { r.start(); return; } catch (e) { /* cae al teclado */ }
  }
  openVoice();
}
function openVoice() {
  $('voiceText').value = '';
  $('voiceModal').classList.add('on');
  setTimeout(() => $('voiceText').focus(), 50);
}
function closeVoice() { $('voiceText').blur(); $('voiceModal').classList.remove('on'); }
function sendVoice(ev) {
  ev.preventDefault();
  const q = $('voiceText').value.trim();
  if (!q) { toast('Di o escribe un canal'); return; }
  buzz();
  send({ t: 'voice', q });
  toast('📺 Buscando “' + q + '” en la TV');
  closeVoice();
}

function extractLink(t) { const m = String(t || '').match(/(https?|rtmp|rtsp):\/\/[^\s"'<>]+/i); return m ? m[0] : ''; }
async function pasteUrl() {
  // El portapapeles automático solo funciona en páginas https; el mando local es http,
  // así que abrimos una hoja donde el usuario pega con "mantener pulsado → Pegar".
  if (window.isSecureContext && navigator.clipboard && navigator.clipboard.readText) {
    try {
      const link = extractLink(await navigator.clipboard.readText());
      if (link) { $('url').value = link; toast('📋 Enlace pegado'); return; }
    } catch (e) { /* sin permiso: usamos la hoja */ }
  }
  const box = $('pasteBox');
  box.value = '';
  $('pasteModal').classList.add('on');
  setTimeout(() => box.focus(), 60);
}
function closePaste() { $('pasteModal').classList.remove('on'); $('pasteBox').blur(); }
function takePaste(text) {
  const link = extractLink(text);
  if (!link) return false;
  $('url').value = link;
  closePaste();
  buzz();
  toast('📋 Enlace pegado');
  return true;
}
$('pasteBox').addEventListener('paste', (e) => {
  const t = (e.clipboardData || window.clipboardData)?.getData('text');
  if (t && takePaste(t)) e.preventDefault();
});
$('pasteBox').addEventListener('input', () => takePaste($('pasteBox').value));
function pasteOk() { if (!takePaste($('pasteBox').value)) toast('No encontré un enlace en el texto'); }
function sendUrl(save) {
  const url = $('url').value.trim();
  if (!/^(https?|rtmp|rtsp):\/\//i.test(url)) { toast('Pega un enlace válido'); return; }
  send({ t: 'open', url, title: $('title').value.trim(), save });
  toast(save ? '💾 Guardado en la TV' : '▶ Enviado a la TV');
  $('url').value = ''; $('title').value = '';
}
function sendM3uUrl() {
  const url = $('m3uUrl').value.trim();
  if (!/^https?:\/\//i.test(url)) { toast('URL de lista no válida'); return; }
  send({ t: 'm3u', url, name: url.split('/')[2] || L('Lista') });
  toast('📥 La TV está descargando la lista'); $('m3uUrl').value = '';
}
function sendM3uFile(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  // Los brokers públicos limitan el tamaño de mensaje; por Wi-Fi local no hay límite práctico.
  const max = 5 * 1024 * 1024;
  if (f.size > max) { toast('Archivo muy grande (máx. 5 MB).'); return; }
  const r = new FileReader();
  r.onload = () => { send({ t: 'm3u', text: String(r.result), name: f.name.replace(/\.(m3u8?|txt)$/i, '') }); toast('📤 Lista enviada a la TV'); };
  r.readAsText(f);
  input.value = '';
}

// ---------------------------------------------------------------- videos y fotos del móvil (solo Wi-Fi)
let mediaBusy = false;
function sendMedia(input, kind) {
  const files = Array.from(input.files || []);
  input.value = '';
  if (!files.length) return;
  if (!transport) { toast('Primero vincula tu TV'); return; }
  if (!transport.lan) { showLanHint(); return; }
  if (mediaBusy) { toast('Espera a que termine el envío'); return; }
  const max = kind === 'video' ? 3 * 1024 * 1024 * 1024 : 40 * 1024 * 1024;
  let list = files.filter((f) => f.size > 0 && f.size <= max);
  if (list.length < files.length) toast('Archivo demasiado grande');
  list = kind === 'video' ? list.slice(0, 1) : list.slice(0, 60);
  if (!list.length) return;
  mediaBusy = true;
  const box = $('mediaBox'), bar = $('mediaBar'), txt = $('mediaText');
  box.style.display = '';
  const show = (i, pct) => {
    const total = list.length;
    const overall = kind === 'video' ? pct : Math.round(((i + pct / 100) / total) * 100);
    bar.style.width = overall + '%';
    txt.textContent = L('Enviando a la TV…') + ' ' + (total > 1 ? (i + 1) + '/' + total + ' · ' : '') + overall + '%';
  };
  const done = (msg) => { mediaBusy = false; box.style.display = 'none'; bar.style.width = '0'; if (msg) toast(msg); };
  let i = 0;
  const next = () => {
    if (i >= list.length) { done(kind === 'video' ? '▶ Reproduciendo en la TV' : '🖼️ Fotos en la TV'); return; }
    const f = list[i];
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media?pin=' + encodeURIComponent(transport.pin) + '&kind=' + kind + '&idx=' + i +
      '&total=' + list.length + '&name=' + encodeURIComponent(f.name || ''));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) show(i, Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      if (xhr.status === 200) { i++; next(); return; }
      let err = 'No se pudo enviar a la TV';
      try { err = JSON.parse(xhr.responseText).error || err; } catch (e) {}
      done(err);
    };
    xhr.onerror = () => done('No se pudo enviar a la TV');
    show(i, 0);
    xhr.send(f);
  };
  next();
}

// Por internet no se envían archivos: se ofrece abrir el mando por Wi-Fi (misma red que la TV).
function showLanHint() {
  const url = transport && transport.lanUrl && transport.lanUrl();
  if (url && confirm(L('Los videos y fotos se envían por Wi-Fi. ¿Abrir el mando por Wi-Fi? El móvil tiene que estar en la misma Wi-Fi que la TV.'))) location.href = url;
  else if (!url) toast('Conecta la TV a Wi-Fi y vuelve a escanear el código');
}

// ---------------------------------------------------------------- copia de seguridad
async function downloadBackup() {
  try {
    const r = await transport.request('GET', '/api/backup');
    if (!r.ok) { toast('No se pudo obtener la copia (' + r.status + ')'); return; }
    const blob = new Blob([JSON.stringify(r.json)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'wowcast-copia-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('💾 Copia guardada en Descargas');
  } catch (e) { toast('Error al descargar la copia'); }
}
let pendingBackup = null;
function restoreBackup(input) {
  const f = input.files && input.files[0];
  input.value = '';
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    let data;
    try { data = JSON.parse(String(r.result)); } catch (e) { toast('El archivo no es una copia de wowcast'); return; }
    const lib = data.library || data;
    const sources = (lib.sources || []).length;
    const channels = (lib.myLinks || []).length + (lib.sources || []).reduce((n, s) => n + ((s.channels || []).length), 0);
    const favs = (lib.favorites || []).length;
    if (!sources && !channels && !favs) { toast('El archivo no es una copia de wowcast'); return; }
    pendingBackup = String(r.result);
    $('restoreInfo').textContent = `${f.name}${data.created ? ' · ' + data.created.replace('T', ' ') : ''} — ` + (LANG_EN ? `${sources} playlists, ${channels} channels, ${favs} favorites.` : `${sources} listas, ${channels} canales, ${favs} favoritos.`);
    $('restoreModal').classList.add('on');
  };
  r.readAsText(f);
}
function closeRestore() { pendingBackup = null; $('restoreModal').classList.remove('on'); }
async function confirmRestore() {
  const body = pendingBackup;
  closeRestore();
  if (!body) return;
  try {
    const res = await transport.request('POST', '/api/restore', {}, body);
    toast(res.ok ? '✅ Copia restaurada en la TV' : 'Archivo de copia no válido');
    if (res.ok) send({ t: 'list' });
  } catch (e) { toast('No se pudo enviar la copia'); }
}

// ---------------------------------------------------------------- vinculación y arranque
async function boot() {
  const params = new URLSearchParams(location.search);
  // Compartir → wowcast (Web Share Target)
  const sharedText = [params.get('url'), params.get('text'), params.get('title')].filter(Boolean).join(' ');
  if (params.has('share') && sharedText) {
    const m = sharedText.match(/(https?|rtmp|rtsp):\/\/\S+/);
    if (m) pendingShare = { url: m[0], title: params.get('title') || '' };
    history.replaceState(null, '', location.pathname);
  }

  // Modo local (página servida por la propia TV)
  const pin = params.get('pin');
  const isLocal = location.protocol === 'http:' && !!pin;

  // Por internet: el enlace del QR (tras el #) se guarda en el móvil para volver a conectar sin escanear.
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('r') && hash.get('k')) {
    store.set('sc_link', location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
  }
  const link = new URLSearchParams(store.get('sc_link', '') || '');

  if (isLocal) transport = new LocalTransport(pin);
  else if (/^[0-9a-f]{32}$/.test(link.get('r') || '') && link.get('k') && window.crypto && crypto.subtle) {
    transport = new CloudTransport(link.get('r'), link.get('k'), link.get('h'), link.get('p'));
  }
  if (transport && !transport.lan) { const n = $('lanNote'); if (n) n.style.display = ''; }

  if (!transport) {
    $('welcome').style.display = '';
    setConn('', 'Sin vincular');
    return;
  }
  $('app').style.display = ''; $('nav').style.display = '';
  await transport.start();
  send({ t: 'list' });
  if (pendingShare) {
    send({ t: 'open', url: pendingShare.url, title: pendingShare.title, save: true });
    toast('📺 Enviado a la TV'); pendingShare = null;
  }
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();


// ---------------------------------------------------------------- editor de canales
function toggleEdit() {
  editMode = !editMode;
  $('editBtn').classList.toggle('on', editMode);
  $('editBtn').querySelector('span').textContent = editMode ? L('Listo') : L('Editar');
  $('editHint').style.display = editMode ? '' : 'none';
  renderList();
}
function openEdit(id) {
  const c = channels.find((x) => x.id === id);
  if (!c) return;
  if (!c.e) { toast('Los canales del catálogo no se pueden editar'); return; }
  editing = c;
  $('editTitle').textContent = L('Editar canal') + (c.n ? ' ' + c.n : '');
  $('editInfo').textContent = c.name;
  $('editName').value = c.name;
  $('editGroup').value = c.g || '';
  $('groupList').innerHTML = [...new Set(channels.map((x) => x.g).filter(Boolean))].map((g) => `<option value="${esc(g)}">`).join('');
  const d = $('delBtn'); d.classList.remove('sure'); d.textContent = L('Eliminar');
  $('editModal').classList.add('on');
}
function closeEdit() { editing = null; $('editModal').classList.remove('on'); }
function editOp(op) {
  if (!editing) return;
  buzz(); send({ t: 'edit', op, id: editing.id });
}
function editSave() {
  if (!editing) return;
  const name = $('editName').value.trim();
  const g = $('editGroup').value.trim();
  if (name && name !== editing.name) send({ t: 'edit', op: 'rename', id: editing.id, name });
  if (g && g !== editing.g) send({ t: 'edit', op: 'group', id: editing.id, group: g });
  closeEdit();
}
function editDelete() {
  if (!editing) return;
  const d = $('delBtn');
  if (!d.classList.contains('sure')) { d.classList.add('sure'); d.textContent = L('¿Seguro? Toca otra vez'); return; }
  send({ t: 'edit', op: 'delete', id: editing.id });
  closeEdit();
}
