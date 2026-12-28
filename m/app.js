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
// Id aleatorio de este móvil: la TV lo usa para recordar que ya lo aceptaste (no identifica a nadie).
// Al pasar del mando por internet al de la Wi-Fi (otra dirección), el id viaja en el enlace para que sea el mismo móvil.
(() => { const d = new URLSearchParams(location.search).get('dev'); if (d && /^d[0-9a-z]{8,40}$/.test(d)) store.set('sc_dev', d); })();
const devId = store.get('sc_dev', null) || (() => {
  const id = 'd' + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  store.set('sc_dev', id); return id;
})();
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
  if (b.dataset.tab === 'channels') { if (!channels.length) $('list').innerHTML = '<div class="muted">' + L('Cargando lista de la TV…') + '</div>'; send({ t: 'list' }); }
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
    await this.pollOnce();
    setTimeout(() => this.poll(), this.label === 'Wi-Fi' ? 2000 : 3000);
  }
  /** «Reintentar ahora». */
  retry() { this.pollOnce(); }
  async pollOnce() {
    try {
      const r = await this.request('GET', '/api/state');
      setApproval(r);
      setOffline(r.ok || r.status === 401 || (r.json && r.json.denied) ? null : r.status === 403 ? 'pin' : 'off');
      if (r.ok) {
        setConn('on', this.label === 'Wi-Fi' ? 'Conectado · Wi-Fi' : 'Conectado · internet'); onMessage(r.json);
        // Recién aceptado en la TV: se saluda y se pide la lista.
        if (this.waiting) { this.waiting = false; this.send({ t: 'hello' }); }
      }
      else if (r.status === 401) { this.waiting = true; setConn('wait', 'Acepta este móvil en la TV'); }
      else if (r.status === 403 && r.json && r.json.denied) setConn('', 'La TV no aceptó este móvil');
      else if (r.status === 403) setConn('', 'PIN incorrecto');
      else if (r.status === 429) setConn('', 'Bloqueado 5 min');
    } catch (e) { setConn('', this.tvOn === false ? 'La TV no está conectada' : 'TV no responde'); setOffline('off'); }
  }
  async send(msg) {
    const full = Object.assign({ mid: Math.random().toString(36).slice(2), dev: devId, name: devName }, msg);
    try {
      const r = await this.request('POST', '/api/cmd', {}, full);
      setApproval(r);
      if (r.status === 401) { this.waiting = true; if (msg.t !== 'hello') toast('Primero acepta este móvil en la TV'); return; }
      if (r.status === 403 && r.json && r.json.denied) { toast('La TV no aceptó este móvil'); return; }
      if (r.status === 403) { setOffline('pin'); toast('El PIN cambió: toca «Conectar con PIN»'); }
      else if (!r.ok) toast('Error ' + r.status);
      if (msg.t === 'list' || msg.t === 'hello' || msg.t === 'remind') {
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
    const qs = new URLSearchParams(Object.assign({ pin: this.pin, dev: devId, name: devName }, askAgain ? { ask: '1' } : {}, q)).toString();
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
      if (s.sys === 'tv') { this.tvOn = s.on; if (!s.on) { setConn('', 'La TV no está conectada'); setOffline('off'); } }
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
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(JSON.stringify({ q, m, p, a, b: body, d: devId, n: devName, ask: askAgain ? 1 : 0 }))));
    const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
    const enc = b64e(all), size = 200000, n = Math.ceil(enc.length / size), id = rid();
    for (let i = 0; i < n; i++) this.ws.send(id + '|' + i + '|' + n + '|' + enc.slice(i * size, (i + 1) * size));
    return new Promise((res, rej) => {
      this.pending.set(q, res);
      setTimeout(() => { if (this.pending.delete(q)) rej(new Error('timeout')); }, 15000);
    });
  }
  /** Enlace para abrir el mando por Wi-Fi (videos y fotos), si la TV lo incluyó en el QR. */
  lanUrl() { return this.host && this.pin ? 'http://' + this.host + '/?pin=' + encodeURIComponent(this.pin) + '&dev=' + devId : null; }
  retry() {
    if (this.ws) { try { this.ws.onclose = null; this.ws.close(); } catch (e) {} }
    this.ws = null; this.connect(); this.pollOnce();
  }
}

// ---------------------------------------------------------------- mensajes de la TV
function onMessage(m) {
  if (m.t === 'state') { state = m; renderState(); }
  else if (m.t === 'list') { channels = m.items || []; events = m.ev || []; renderGroups(); renderList(); renderRecents(); renderEvents(); }
}

// Aviso «acepta este móvil en la TV» (cada móvil nuevo se acepta una vez).
// askAgain: este móvil pide permiso a propósito (al abrir el enlace del QR o con «Pedir permiso otra vez»);
// si la TV lo rechazó, solo así vuelve a salir la pregunta en la TV.
let askAgain = true, askWait = 0;
function setApproval(r) {
  const box = $('approveNote'); if (!box || !r) return;
  const denied = r.status === 403 && r.json && r.json.denied;
  if (r.ok || r.status === 401 || denied) askAgain = false;
  box.style.display = r.status === 401 || denied ? '' : 'none';
  $('askBtn').style.display = denied ? '' : 'none';
  if (r.status === 401) box.querySelector('span').textContent = L('En la TV aparece un aviso: pulsa «Permitir» para usar este móvil como mando.');
  if (denied) {
    askWait = Date.now() + (r.json.wait || 0) * 1000;
    box.querySelector('span').textContent = L('La TV no aceptó este móvil. Si fue un error, vuelve a pedir permiso.');
  }
}
function askPermission() {
  const left = Math.ceil((askWait - Date.now()) / 1000);
  if (left > 0) { toast(tx('Podrás pedirlo otra vez en ' + left + ' s')); return; }
  askAgain = true; buzz(); toast('Mira la TV: aparecerá la pregunta');
  if (transport) transport.send({ t: 'hello' });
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
  renderStore();
  renderLists();
  renderList(true);
  renderPlay();
  renderHealth();
}

// La versión de Amazon de la TV no trae World IPTV: se oculta su tarjeta (con las demás TVs no cambia nada).
function renderStore() {
  const amz = state.store === 'amazon';
  if (amz || renderStore._amz) { $('iptvCard').style.display = amz ? 'none' : ''; renderStore._amz = amz; }
  // Aviso que la TV manda al móvil (p. ej. una opción que esa versión no tiene).
  if (state.note && state.note.id !== renderStore._note) { renderStore._note = state.note.id; toast(state.note.text); }
}

// Listas de la TV (solo las TVs que lo permiten las mandan): tocar una le cambia el nombre.
function renderLists() {
  const lists = Array.isArray(state.lists) ? state.lists : [];
  const key = JSON.stringify(lists);
  if (key === renderLists._k) return;
  renderLists._k = key;
  $('listsBox').style.display = lists.length ? '' : 'none';
  $('listsChips').innerHTML = lists.map((l) => `<button class="chip" data-id="${esc(l.id)}" data-name="${esc(l.name)}">✏️ ${esc(l.name)}</button>`).join('');
}
$('listsChips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  const name = prompt(L('Nuevo nombre de la lista'), b.dataset.name || '');
  if (name == null || !name.trim()) return;
  buzz(); send({ t: 'renameList', id: b.dataset.id, name: name.trim().slice(0, 60) });
});

// ---------------------------------------------------------------- reproducción: barra, audio, subtítulos, episodios
let seekDrag = false, posBase = 0, posAt = 0;
const fmt = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
};
function curPos() { return Math.min(state.dur || 0, posBase + (state.playing ? Date.now() - posAt : 0)); }
function renderPlay() {
  const hasSeek = state.dur > 0, aud = state.aud || [], sub = state.sub || [];
  const show = !!state.title && (hasSeek || aud.length > 1 || sub.length || state.ep);
  $('playCard').style.display = show ? '' : 'none';
  if (!show) return;
  $('seekBox').style.display = hasSeek ? '' : 'none';
  if (hasSeek) { posBase = state.pos || 0; posAt = Date.now(); tickSeek(); }
  $('epRow').style.display = state.ep ? '' : 'none';
  $('epsBtn').style.display = state.eps ? '' : 'none';
  $('audBox').style.display = aud.length > 1 ? '' : 'none';
  $('audChips').innerHTML = aud.map((a, i) => `<button class="chip${a.s ? ' on' : ''}" data-k="a" data-i="${i}">${esc(a.l)}</button>`).join('');
  $('subBox').style.display = sub.length ? '' : 'none';
  $('subChips').innerHTML = `<button class="chip${state.subOn ? '' : ' on'}" data-k="s" data-i="-1">${L('Desactivados')}</button>` +
    sub.map((a, i) => `<button class="chip${a.s && state.subOn ? ' on' : ''}" data-k="s" data-i="${i}">${esc(a.l)}</button>`).join('');
}
function tickSeek() {
  if (seekDrag || !(state.dur > 0)) return;
  const p = curPos();
  $('seek').value = Math.round((p / state.dur) * 1000);
  $('posT').textContent = fmt(p); $('durT').textContent = '-' + fmt(state.dur - p);
}
setInterval(() => { if (state.playing && $('playCard').style.display !== 'none') tickSeek(); }, 500);
$('seek').addEventListener('input', () => {
  seekDrag = true;
  const p = ($('seek').value / 1000) * (state.dur || 0);
  $('posT').textContent = fmt(p); $('durT').textContent = '-' + fmt((state.dur || 0) - p);
});
$('seek').addEventListener('change', () => {
  const to = Math.round(($('seek').value / 1000) * (state.dur || 0));
  seekDrag = false; posBase = to; posAt = Date.now();
  buzz(); send({ t: 'seek', to }); toast('⏩ ' + fmt(to));
});
function seekBy(sec) {
  if (!(state.dur > 0)) return;
  buzz(); send({ t: 'seek', by: sec * 1000 });
  posBase = Math.max(0, Math.min(state.dur, curPos() + sec * 1000)); posAt = Date.now(); tickSeek();
}
['audChips', 'subChips'].forEach((id) => $(id).addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  buzz(); send({ t: 'track', k: b.dataset.k, i: +b.dataset.i });
  b.parentNode.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
}));
function nextEp() { buzz(); send({ t: 'ctl', a: 'next' }); toast('⏭ Siguiente episodio'); }

let eps = [], epSeason = null;
async function openEps() {
  if (!transport) return;
  $('epsModal').classList.add('on');
  $('epsList').innerHTML = '<div class="muted">' + L('Cargando episodios…') + '</div>';
  try {
    const r = await transport.request('GET', '/api/eps');
    const j = (r.ok && r.json) || {};
    eps = j.items || [];
    $('epsTitle').textContent = j.name || L('Episodios');
    const cur = eps.find((e) => e.c);
    epSeason = cur ? cur.s : (eps[0] ? eps[0].s : null);
    renderEps();
  } catch (e) { $('epsList').innerHTML = '<div class="muted">' + L('No se pudo contactar la TV') + '</div>'; }
}
function renderEps() {
  const seasons = [...new Set(eps.map((e) => e.s))];
  $('epsSeasons').innerHTML = seasons.length > 1 ? seasons.map((s) =>
    `<button class="chip${s === epSeason ? ' on' : ''}" data-s="${s}">${esc(tx('Temporada ' + s))}</button>`).join('') : '';
  const list = eps.filter((e) => e.s === epSeason);
  $('epsList').innerHTML = list.length ? list.map((e) =>
    `<button class="item${e.c ? ' cur' : ''}" data-u="${esc(e.u)}"><span class="n">${e.n}</span>` +
    `<span style="flex:1;min-width:0"><div class="nm">${esc(e.t || tx('Episodio ' + e.n))}</div>` +
    (e.w ? `<div class="g">✓ ${L('Visto')}</div>` : '') + `</span><span>${e.c ? '▶' : ''}</span></button>`).join('')
    : '<div class="muted">' + L('No hay episodios para mostrar.') + '</div>';
}
$('epsSeasons').addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (!b) return; epSeason = +b.dataset.s; renderEps(); });
$('epsList').addEventListener('click', (e) => {
  const b = e.target.closest('.item'); if (!b) return;
  buzz(); send({ t: 'ep', u: b.dataset.u }); toast('▶ Reproduciendo en la TV'); closeEps();
});
function closeEps() { $('epsModal').classList.remove('on'); }

// ---------------------------------------------------------------- salud de canales (avance en vivo)
let healthAsked = 0;
function renderHealth() {
  const h = state.health, info = $('healthInfo'), btn = $('healthBtn'), bar = $('healthBar');
  if (h) {
    info.textContent = h.n ? tx('Revisando ' + h.d + ' de ' + h.n + ' canales…') : L('Revisando canales…');
    bar.parentNode.style.display = ''; bar.style.width = (h.n ? Math.round((h.d / h.n) * 100) : 0) + '%';
    btn.disabled = true; btn.style.opacity = .5;
    return;
  }
  bar.parentNode.style.display = 'none';
  btn.disabled = false; btn.style.opacity = '';
  if (Date.now() - healthAsked < 8000) { info.textContent = L('Empezando la revisión…'); return; }
  info.textContent = state.healthMsg ? L('Última revisión:') + ' ' + state.healthMsg : '';
}
function checkHealth() {
  if (state.health) { toast('La TV ya está revisando los canales'); return; }
  buzz(); send({ t: 'health' }); healthAsked = Date.now();
  toast('🩺 La TV está revisando los canales…'); renderHealth();
}

// ---------------------------------------------------------------- recientes y destacados
let events = [];
function renderRecents() {
  const rec = channels.filter((c) => c.r).sort((a, b) => a.r - b.r).slice(0, 8);
  $('recentBox').style.display = rec.length ? '' : 'none';
  $('recentChips').innerHTML = rec.map((c) => `<button class="chip" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join('');
}
$('recentChips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  buzz(); send({ t: 'play', id: b.dataset.id }); toast('▶ Cambiando de canal');
});
function renderEvents() {
  $('evBox').style.display = events.length ? '' : 'none';
  $('evList').innerHTML = events.map((v) =>
    `<div class="ecard" data-id="${esc(v.id)}"><div class="ei" style="${v.img ? `background-image:url('${esc(v.img).replace(/'/g, '%27')}')` : ''}">` +
    (v.live ? `<span class="eb live">● ${L('EN VIVO')}</span>` : v.when ? `<span class="eb">${esc(v.when)}</span>` : '') +
    (v.sp ? `<span class="eb sp">${esc(v.spn ? tx('Patrocinado · ' + v.spn) : L('Patrocinado'))}</span>` : '') + `</div>` +
    `<div class="et">${esc(v.name)}</div><div class="ea"><button class="chip p" data-a="play">▶ ${L('Ver en TV')}</button>` +
    (v.soon ? `<button class="chip${v.rem ? ' on' : ''}" data-a="rem">${v.rem ? '🔔' : '🔕'}</button>` : '') + `</div></div>`
  ).join('');
}
$('evList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]'); const c = e.target.closest('.ecard'); if (!c) return;
  const id = c.dataset.id;
  if (b && b.dataset.a === 'rem') {
    buzz(); send({ t: 'remind', id });
    const ev = events.find((x) => x.id === id);
    toast(ev && ev.rem ? '🔕 Recordatorio quitado' : '🔔 La TV te avisará cuando empiece');
    return;
  }
  buzz(); send({ t: 'play', id }); toast('▶ Reproduciendo en la TV');
});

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
  if (channels.some((c) => c.r)) mk(L('🕘 Recientes'), '__recent');
  groups.forEach((g) => mk(g, g));
  renderGroupNow();
}
// Mientras se busca, las categorías se esconden; si había una elegida, queda una sola píldora para quitarla.
function renderGroupNow() {
  const box = $('groupNow');
  const label = group === '__fav' ? L('⭐ Favoritos') : group === '__recent' ? L('🕘 Recientes') : group;
  box.classList.toggle('has', !!group);
  box.innerHTML = group ? `<button class="chip on" type="button" aria-label="${esc(L('Quitar filtro'))}">${esc(label)} ✕</button>` : '';
}
$('groupNow').addEventListener('pointerdown', (e) => e.preventDefault()); // que el teclado no se cierre
$('groupNow').addEventListener('click', (e) => { if (!e.target.closest('.chip')) return; group = ''; renderGroups(); renderList(); });
function setSearching() {
  const q = $('q');
  $('qClear').style.display = q.value ? '' : 'none';
  $('t-channels').classList.toggle('searching', document.activeElement === q || q.value.trim() !== '');
}
$('q').addEventListener('focus', setSearching);
$('q').addEventListener('blur', () => setTimeout(setSearching, 0));
$('q').addEventListener('input', setSearching);
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('q').blur(); });
$('qClear').addEventListener('pointerdown', (e) => e.preventDefault());
$('qClear').addEventListener('click', () => { $('q').value = ''; renderList(); searchVod(); setSearching(); });

// Vista de canales: lista o cuadrícula (se recuerda en este móvil).
let view = store.get('sc_view', 'list') === 'grid' ? 'grid' : 'list';
function paintViewBtn() {
  const b = $('viewBtn'); const t = L(view === 'grid' ? 'Ver en lista' : 'Ver en cuadrícula');
  b.querySelector('use').setAttribute('href', view === 'grid' ? '#i-list' : '#i-grid');
  b.setAttribute('aria-label', t); b.title = t;
}
$('viewBtn').addEventListener('click', () => { buzz(); view = view === 'grid' ? 'list' : 'grid'; store.set('sc_view', view); paintViewBtn(); renderList(); });
paintViewBtn();

// Cuadrícula: se pinta por tandas al bajar, y cada logo se descarga solo cuando aparece en pantalla.
const GRID_STEP = 120;
let gridItems = [], gridShown = 0, gridObs = null;
function initials(name) {
  const w = String(name || '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  if (!w.length) return '?';
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase();
}
function hue(s) { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.codePointAt(0)) % 360; return h; }
function tileHtml(c) {
  const lg = /^https?:\/\//i.test(c.lg || '') ? c.lg : '';
  const badge = (c.f ? '⭐' : '') + (c.l ? '🔒' : '') + (editMode && c.e ? '✎' : '');
  return `<button class="tile${c.id === state.id ? ' cur' : ''}${editMode && !c.e ? ' ro' : ''}" data-id="${esc(c.id)}" title="${esc(c.name)}">` +
    `<span class="lg" style="--h:${hue(c.name)}"><b>${esc(initials(c.name))}</b>` +
    (lg ? `<img src="${esc(lg)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '') + `</span>` +
    (c.n ? `<span class="tn">${c.n}</span>` : '') + (badge ? `<span class="tb">${badge}</span>` : '') +
    `<span class="tt">${esc(c.name)}</span></button>`;
}
function moreGrid() {
  const box = $('list');
  const old = box.querySelector('.gmore'); if (old) old.remove();
  const next = gridItems.slice(gridShown, gridShown + GRID_STEP);
  gridShown += next.length;
  box.insertAdjacentHTML('beforeend', next.map(tileHtml).join(''));
  if (gridShown >= gridItems.length) return;
  const s = document.createElement('div'); s.className = 'gmore'; box.appendChild(s);
  if (!('IntersectionObserver' in window)) { moreGrid(); return; }
  if (!gridObs) gridObs = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) moreGrid(); }, { rootMargin: '800px 0px' });
  gridObs.disconnect(); gridObs.observe(s);
}
// Logo cargado: se tapa la inicial. Logo roto: se quita y quedan las iniciales.
$('list').addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.parentNode.classList.add('ok'); }, true);
$('list').addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

function renderList(onlyHighlight) {
  const box = $('list');
  if (onlyHighlight) {
    box.querySelectorAll('.item,.tile').forEach((el) => el.classList.toggle('cur', el.dataset.id === state.id));
    return;
  }
  const q = norm($('q').value);
  let items = channels;
  if (group === '__fav') items = items.filter((c) => c.f);
  else if (group === '__recent') items = items.filter((c) => c.r).sort((a, b) => a.r - b.r);
  else if (group) items = items.filter((c) => c.g === group);
  if (q) items = items.filter((c) => norm(c.name).includes(q) || String(c.n) === q);
  if (gridObs) gridObs.disconnect();
  box.className = view === 'grid' && channels.length ? 'cgrid' : 'list';
  if (!channels.length) { box.innerHTML = '<div class="muted">' + L(state.store === 'amazon' ? 'La TV aún no tiene canales. Envía tu lista M3U desde aquí.' : 'La TV aún no tiene canales. Agrega desde World IPTV o envía una lista.') + '</div>'; return; }
  if (view === 'grid') { gridItems = items; gridShown = 0; box.innerHTML = ''; moreGrid(); return; }
  box.innerHTML = items.slice(0, 400).map((c) =>
    `<button class="item${c.id === state.id ? ' cur' : ''}${editMode && !c.e ? ' ro' : ''}" data-id="${esc(c.id)}"><span class="n">${c.n || '★'}</span>` +
    `<span style="flex:1;min-width:0"><div class="nm">${esc(c.name)}${c.f ? ' ⭐' : ''}${c.l ? ' 🔒' : ''}</div>` +
    (c.now ? `<div class="now">${L('Ahora:')} ${esc(c.now)}</div>` : '') +
    `<div class="g">${esc(c.g)}</div></span><span>${editMode ? (c.e ? '✎' : '') : '▶'}</span></button>`
  ).join('') + (items.length > 400 ? `<div class="muted">${tx('… y ' + (items.length - 400) + ' más. Usa la búsqueda.')}</div>` : '');
}
$('list').addEventListener('click', (e) => {
  const el = e.target.closest('.item,.tile');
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

// Touchpad: una superficie grande; deslizar mueve (un paso cada poco recorrido), tocar = OK, mantener = Atrás.
(function setupTouchpad() {
  const tp = $('tpad');
  let ax = 0, ay = 0, moved = false, t0 = 0, longT = null, done = false;
  const STEP = 46;
  tp.addEventListener('pointerdown', (e) => {
    try { tp.setPointerCapture(e.pointerId); } catch (err) {}
    ax = e.clientX; ay = e.clientY; moved = false; done = false; t0 = Date.now();
    tp.classList.add('on');
    longT = setTimeout(() => { if (!moved) { done = true; key('back'); } }, 650);
  });
  tp.addEventListener('pointermove', (e) => {
    if (done || !tp.classList.contains('on')) return;
    const dx = e.clientX - ax, dy = e.clientY - ay;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < STEP) return;
    moved = true; clearTimeout(longT);
    if (Math.abs(dx) > Math.abs(dy)) key(dx > 0 ? 'right' : 'left'); else key(dy > 0 ? 'down' : 'up');
    ax = e.clientX; ay = e.clientY;
  });
  const end = () => {
    clearTimeout(longT); tp.classList.remove('on');
    if (!moved && !done && Date.now() - t0 < 600) key('ok');
    done = true;
  };
  tp.addEventListener('pointerup', end);
  tp.addEventListener('pointercancel', () => { clearTimeout(longT); tp.classList.remove('on'); done = true; });
})();
function setPadMode(m) {
  store.set('sc_pad', m);
  $('pad').style.display = m === 'touch' ? 'none' : '';
  $('tpad').style.display = m === 'touch' ? '' : 'none';
  document.querySelectorAll('#padMode .chip').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
}
setPadMode(store.get('sc_pad', 'dpad'));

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
  const nm = $('m3uName').value.trim().slice(0, 60);
  send({ t: 'm3u', url, name: nm || url.split('/')[2] || L('Lista') });
  toast('📥 La TV está descargando la lista'); $('m3uUrl').value = ''; $('m3uName').value = '';
}
function sendM3uFile(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  // Los brokers públicos limitan el tamaño de mensaje; por Wi-Fi local no hay límite práctico.
  const max = 5 * 1024 * 1024;
  if (f.size > max) { toast('Archivo muy grande (máx. 5 MB).'); return; }
  const r = new FileReader();
  const nm = $('m3uName').value.trim().slice(0, 60);
  r.onload = () => { send({ t: 'm3u', text: String(r.result), name: nm || f.name.replace(/\.(m3u8?|txt)$/i, '') }); toast('📤 Lista enviada a la TV'); $('m3uName').value = ''; };
  r.readAsText(f);
  input.value = '';
}

// ---------------------------------------------------------------- sin conexión: reintentar o conectar con el PIN
// El PIN solo sirve en la misma Wi-Fi que la TV: el móvil habla con la TV por la red de casa, sin pasar por internet.
let offSince = 0, offKind = null;
function setOffline(kind) {
  const box = $('offNote'); if (!box) return;
  if (!kind) { offSince = 0; offKind = null; box.style.display = 'none'; return; }
  if (!offSince || offKind !== kind) offSince = Date.now();
  offKind = kind;
  // Se espera un poco antes de avisar (un corte de segundos se arregla solo).
  if (kind === 'off' && Date.now() - offSince < 6000) return;
  $('offText').textContent = L(kind === 'pin'
    ? 'El PIN de la TV cambió (se generó un código nuevo). Escribe el PIN que aparece en la TV, en «Vincular móvil».'
    : 'No hay conexión con la TV. Abre wowcast en la TV y revisa que tenga internet. Si en la TV se generó un código nuevo, conéctate con el PIN.');
  box.style.display = '';
}
function retryNow() {
  if (!transport) return;
  buzz(); toast('Reconectando…'); offSince = Date.now();
  transport.retry();
}
function tvHost() { return transport && (transport.lan ? location.host : transport.host); }
function openPin(err) {
  $('pinErr').textContent = err ? L(err) : '';
  $('pinErr').style.display = err ? '' : 'none';
  $('pinBox').value = '';
  $('pinModal').classList.add('on');
  setTimeout(() => $('pinBox').focus(), 150);
}
function closePin() { $('pinBox').blur(); $('pinModal').classList.remove('on'); }
function connectPin(ev) {
  if (ev) ev.preventDefault();
  const pin = $('pinBox').value.replace(/\D/g, '');
  if (!/^\d{6}$/.test(pin)) { openPin('El PIN tiene 6 números'); return; }
  const host = tvHost();
  if (!host || !/^[\w.-]+:\d+$/.test(host)) { openPin('No conozco la dirección de la TV en tu Wi-Fi. Escanea el código QR de la TV.'); return; }
  buzz();
  // En la Wi-Fi se abre el mando de la TV con el PIN nuevo; desde internet, además, se trae el enlace nuevo
  // (relink) y se vuelve a wowcast.app para seguir funcionando también fuera de casa.
  location.href = 'http://' + host + '/?pin=' + pin + '&dev=' + devId + (transport.lan ? '' : '&relink=1');
}
// Página de la TV abierta con «relink»: pide el enlace nuevo (cuando la TV acepte este móvil) y vuelve a wowcast.app.
async function relink() {
  toast('Conectando con la TV…');
  for (;;) {
    try {
      const r = await transport.request('GET', '/api/pair');
      if (r.ok && r.json && /^https:\/\/wowcast\.app\/m\/#r=[0-9a-f]{32}&/.test(r.json.url || '')) { location.replace(r.json.url); return; }
      if (r.status === 403 && !(r.json && r.json.denied)) { location.replace('https://wowcast.app/m/?pinerr=1'); return; }
    } catch (e) {}
    await new Promise((res) => setTimeout(res, 2000));
  }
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
      '&total=' + list.length + '&name=' + encodeURIComponent(f.name || '') + '&dev=' + encodeURIComponent(devId));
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
  if (params.has('pinerr')) { history.replaceState(null, '', location.pathname); setTimeout(() => openPin('PIN incorrecto. Revisa el que aparece en la TV.'), 300); }
  if (isLocal && params.has('relink')) relink();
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
