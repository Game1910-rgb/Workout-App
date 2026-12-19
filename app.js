'use strict';
/* ---------- Helfer ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clone = o => JSON.parse(JSON.stringify(o));
const num = v => { if (v === null || v === undefined || v === '') return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
const fmtNum = n => n == null ? '' : (Math.round(n * 10) / 10).toLocaleString('de-DE');
const DAY = 86400000;
const fmtDate = (t, o = { day: '2-digit', month: '2-digit', year: '2-digit' }) => new Date(t).toLocaleDateString('de-DE', o);
const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const e1rm = (w, r) => (!w || !r) ? 0 : (r === 1 ? w : w * (1 + r / 30));

/* ---------- Speicher (IndexedDB) ---------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('workout-db', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  get(k) {
    return new Promise((res, rej) => {
      const q = this.db.transaction('kv').objectStore('kv').get(k);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
  },
  set(k, v) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, k);
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  },
};

const S = { exercises: [], templates: [], sessions: [], settings: {}, active: null, tab: 'train', weekOffset: 0, progEx: null, progMetric: 'e1rm' };
const save = (...keys) => Promise.all(keys.map(k => DB.set(k, k === 'active' && !S.active ? null : clone(S[k])))).catch(e => toast('Speichern fehlgeschlagen: ' + e.message));
let exMap = new Map();
const rebuildEx = () => { exMap = new Map(S.exercises.map(e => [e.id, e])); };
const ex = id => exMap.get(id) || { id, name: 'Unbekannte Übung', primary: [], secondary: [], type: 'w' };

async function load() {
  await DB.open();
  S.exercises = (await DB.get('exercises')) || [];
  for (const d of DEFAULT_EXERCISES) if (!S.exercises.some(e => e.id === d.id)) S.exercises.push(clone(d));
  S.templates = (await DB.get('templates')) || [];
  S.sessions = (await DB.get('sessions')) || [];
  S.settings = Object.assign({}, DEFAULT_SETTINGS, (await DB.get('settings')) || {});
  S.active = (await DB.get('active')) || null;
  rebuildEx();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

/* ---------- UI-Grundlagen ---------- */
function setTitle(t, actionHtml = '') { $('#title').textContent = t; $('#topaction').innerHTML = actionHtml; }
let toastT;
function toast(msg, ms = 2500) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms); }
function openSheet(html) { $('#sheet').innerHTML = html; $('#modal').classList.remove('hidden'); $('#sheet').scrollTop = 0; }
function closeSheet() { $('#modal').classList.add('hidden'); $('#sheet').innerHTML = ''; sheetCtx = {}; }
let sheetCtx = {};
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeSheet(); });

function confirmBox(text, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    openSheet(`<h2>${esc(text)}</h2><div class="row" style="margin-top:16px">
      <button class="btn sec grow" id="cf-no">Abbrechen</button>
      <button class="btn ${danger ? 'danger' : ''} grow" id="cf-yes">${esc(okLabel)}</button></div>`);
    $('#cf-no').onclick = () => { closeSheet(); res(false); };
    $('#cf-yes').onclick = () => { closeSheet(); res(true); };
  });
}

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  const v = { train: renderTrain, plans: renderPlans, week: renderWeek, progress: renderProgress, more: renderMore }[S.tab];
  $('#view').innerHTML = v();
  updateClock();
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; render(); window.scrollTo(0, 0); });

/* ---------- Verlauf-Helfer ---------- */
function lastSetsFor(exId, beforeTime = Infinity) {
  for (let i = S.sessions.length - 1; i >= 0; i--) {
    const s = S.sessions[i];
    if (s.start >= beforeTime) continue;
    const en = s.entries.find(e => e.exId === exId);
    if (en && en.sets.length) return en.sets;
  }
  return null;
}
function weekStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.getTime(); }
function muscleSets(sessions) {
  const m = {}; Object.keys(MUSCLES).forEach(k => m[k] = 0);
  for (const s of sessions) for (const en of s.entries) {
    const e = ex(en.exId), n = en.sets.length;
    e.primary.forEach(k => { if (k in m) m[k] += n; });
    e.secondary.forEach(k => { if (k in m) m[k] += n * 0.5; });
  }
  return m;
}
function sessVolume(s) { let v = 0; for (const en of s.entries) for (const st of en.sets) v += (st.w || 0) * (ex(en.exId).type === 't' ? 0 : (st.r || 0)); return v; }
function sessSetCount(s) { return s.entries.reduce((a, en) => a + en.sets.length, 0); }
function setLabel(e, st) {
  if (e.type === 't') return `${fmtNum(st.r)} s`;
  if (e.type === 'bw') return st.w ? `+${fmtNum(st.w)}×${fmtNum(st.r)}` : `${fmtNum(st.r)} Wdh`;
  return `${fmtNum(st.w)}×${fmtNum(st.r)}`;
}

/* ---------- Training ---------- */
function renderTrain() {
  if (S.active) return renderLogger();
  setTitle('Training');
  let h = `<button class="btn block" data-a="start-empty">＋ Freies Training starten</button><div style="height:12px"></div>`;
  const last = S.settings.lastExport || 0;
  if (S.sessions.length >= 3 && Date.now() - last > 14 * DAY)
    h += `<div class="card" style="border:1px solid var(--warn)"><b>Backup fällig</b><div class="small muted">Deine Daten liegen nur auf diesem iPhone. Exportiere sie ab und zu in die Dateien-App oder iCloud.</div>
      <button class="btn sm" style="margin-top:8px" data-a="export">Jetzt sichern</button></div>`;
  h += `<div class="card"><h2>Meine Pläne</h2>`;
  if (!S.templates.length) h += `<div class="muted small">Noch keine Pläne. Lege unter <b>Pläne</b> welche an oder nimm Beispielpläne.</div>
    <button class="btn sec sm" style="margin-top:8px" data-a="sample-plans">Beispielpläne hinzufügen</button>`;
  for (const t of S.templates) h += `<div class="list-item"><div class="grow"><b>${esc(t.name)}</b>
      <div class="small muted">${esc(t.items.map(i => ex(i.exId).name).join(', ')) || 'leer'}</div></div>
      <button class="btn sm" data-a="start-tpl" data-id="${t.id}">Start</button></div>`;
  h += `</div>`;
  const recent = S.sessions.slice(-6).reverse();
  if (recent.length) {
    h += `<div class="card"><h2>Letzte Trainings</h2>`;
    for (const s of recent) h += sessionRow(s);
    h += `</div>`;
  }
  return h;
}
function sessionRow(s) {
  return `<div class="list-item" data-a="show-session" data-id="${s.id}"><div class="grow"><b>${esc(s.name)}</b>
    <div class="small muted">${fmtDate(s.start, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })} · ${fmtDur(s.end - s.start)} · ${sessSetCount(s)} Sätze · ${fmtNum(sessVolume(s))} kg</div></div><span class="muted">›</span></div>`;
}

function newEntry(exId, sets = 3, reps = null, rest = null) {
  return { exId, rest: rest ?? S.settings.defaultRest, targetReps: reps, sets: Array.from({ length: sets }, () => ({ w: null, r: null, done: false })) };
}
function startSession(tpl) {
  S.active = { id: uid(), name: tpl ? tpl.name : 'Freies Training', templateId: tpl?.id || null, start: Date.now(),
    entries: tpl ? tpl.items.map(i => newEntry(i.exId, i.sets, i.reps, i.rest)) : [] };
  save('active'); S.tab = 'train'; render(); keepAwake();
  if (!tpl) openPicker(id => { S.active.entries.push(newEntry(id)); save('active'); render(); });
}

function renderLogger() {
  const a = S.active;
  setTitle(a.editOf ? 'Training bearbeiten' : 'Training läuft', `<span class="clock" id="clock"></span>`);
  let h = `<div class="card"><label style="margin-top:0">Name</label><input type="text" data-f="sname" value="${esc(a.name)}"></div>`;
  a.entries.forEach((en, i) => {
    const e = ex(en.exId), prev = lastSetsFor(en.exId, a.start);
    const isT = e.type === 't';
    h += `<div class="card"><div class="ex-head"><h3>${esc(e.name)}</h3><button class="iconbtn" data-a="entry-menu" data-i="${i}">⋯</button></div>
      <div class="small muted" style="margin-bottom:6px">Pause ${en.rest} s${en.targetReps ? ` · Ziel ${en.targetReps} ${isT ? 's' : 'Wdh'}` : ''}</div>
      <table class="sets"><tr><th>#</th><th>Vorher</th>${isT ? '' : `<th>${e.type === 'bw' ? '+kg' : 'kg'}</th>`}<th>${isT ? 'Sek.' : 'Wdh'}</th><th></th></tr>`;
    en.sets.forEach((st, j) => {
      const p = prev && (prev[j] || prev[prev.length - 1]);
      const phW = p ? fmtNum(p.w) : '', phR = p ? fmtNum(p.r) : (en.targetReps || '');
      h += `<tr class="${st.done ? 'done' : ''}"><td class="n">${j + 1}</td><td class="prev">${p ? setLabel(e, p) : '–'}</td>
        ${isT ? '' : `<td><input type="text" inputmode="decimal" data-f="w" data-i="${i}" data-j="${j}" value="${st.w == null ? '' : String(st.w).replace('.', ',')}" placeholder="${phW}"></td>`}
        <td><input type="text" inputmode="decimal" data-f="r" data-i="${i}" data-j="${j}" value="${st.r == null ? '' : String(st.r).replace('.', ',')}" placeholder="${phR}"></td>
        <td><button class="chk" data-a="toggle-set" data-i="${i}" data-j="${j}">✓</button></td></tr>`;
    });
    h += `</table><div class="row between"><button class="link" data-a="add-set" data-i="${i}">＋ Satz</button>
      <button class="link" style="color:var(--muted)" data-a="del-set" data-i="${i}">− Satz</button></div></div>`;
  });
  h += `<button class="btn sec block" data-a="add-ex">＋ Übung hinzufügen</button><div style="height:12px"></div>
    <button class="btn good block" data-a="finish">${a.editOf ? 'Änderungen speichern' : 'Training beenden'}</button><div style="height:12px"></div>
    <button class="btn danger block" data-a="discard">${a.editOf ? 'Bearbeiten abbrechen' : 'Training verwerfen'}</button>`;
  return h;
}

function toggleSet(i, j) {
  const en = S.active.entries[i], st = en.sets[j], e = ex(en.exId);
  if (st.done) { st.done = false; save('active'); render(); return; }
  const row = document.querySelectorAll(`[data-i="${i}"][data-j="${j}"]`);
  row.forEach(inp => { if (inp.dataset.f && (inp.value === '') && inp.placeholder) { st[inp.dataset.f] = num(inp.placeholder); } });
  if (e.type !== 't' && e.type !== 'bw' && st.w == null) { toast('Bitte Gewicht eintragen'); return; }
  if (st.r == null) { toast(e.type === 't' ? 'Bitte Sekunden eintragen' : 'Bitte Wiederholungen eintragen'); return; }
  st.done = true; save('active'); render();
  const moreLeft = S.active.entries.some(x => x.sets.some(s => !s.done));
  if (moreLeft && en.rest > 0) Timer.start(en.rest);
}

async function finishSession() {
  const a = clone(S.active);
  a.entries = a.entries.map(en => ({ exId: en.exId, rest: en.rest, sets: en.sets.filter(s => s.done).map(s => ({ w: s.w, r: s.r })) })).filter(en => en.sets.length);
  if (!a.entries.length) {
    if (await confirmBox('Keine Sätze abgehakt. Training verwerfen?', 'Verwerfen', true)) discardSession(true);
    return;
  }
  if (!a.editOf) a.end = Date.now();
  // Rekorde prüfen
  const prs = [];
  for (const en of a.entries) {
    const e = ex(en.exId); if (e.type !== 'w') continue;
    const best = Math.max(...en.sets.map(s => e1rm(s.w, s.r)));
    let prevBest = 0;
    for (const s of S.sessions) if (s.id !== (a.editOf || a.id) && s.start < a.start) for (const pe of s.entries) if (pe.exId === en.exId) for (const st of pe.sets) prevBest = Math.max(prevBest, e1rm(st.w, st.r));
    if (prevBest > 0 && best > prevBest) prs.push(`${e.name}: ${fmtNum(best)} kg`);
  }
  const editOf = a.editOf; delete a.editOf;
  if (editOf) { a.id = editOf; const idx = S.sessions.findIndex(s => s.id === editOf); if (idx >= 0) S.sessions[idx] = a; else S.sessions.push(a); }
  else S.sessions.push(a);
  S.sessions.sort((x, y) => x.start - y.start);
  S.active = null; Timer.stop(); releaseAwake();
  await save('sessions', 'active');
  render(); window.scrollTo(0, 0);
  if (prs.length) openSheet(`<h2>🏆 Neuer Rekord!</h2><p class="muted small">Geschätztes 1RM</p>${prs.map(p => `<div class="chip good">${esc(p)}</div>`).join('')}
    <button class="btn block" style="margin-top:16px" onclick="closeSheet()">Stark!</button>`);
  else toast(editOf ? 'Gespeichert' : `Training gespeichert 💪 ${sessSetCount(a)} Sätze`);
}
async function discardSession(force) {
  if (!force && !(await confirmBox(S.active.editOf ? 'Änderungen verwerfen?' : 'Training wirklich verwerfen?', 'Verwerfen', true))) return;
  S.active = null; Timer.stop(); releaseAwake(); save('active'); render();
}

function entryMenu(i) {
  const en = S.active.entries[i];
  sheetCtx = { i };
  openSheet(`<div class="sheet-head"><h2>${esc(ex(en.exId).name)}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Satzpause (Sekunden)</label><input type="text" inputmode="numeric" id="em-rest" value="${en.rest}">
    <div class="row wrap" style="margin-top:6px">${[60, 90, 120, 180].map(s => `<button class="chip" onclick="document.getElementById('em-rest').value=${s}">${s} s</button>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn sec grow" data-a="em-up">↑ Nach oben</button><button class="btn sec grow" data-a="em-down">↓ Nach unten</button></div>
    <button class="btn sec block" style="margin-top:10px" data-a="em-swap">Übung austauschen</button>
    <button class="btn danger block" style="margin-top:10px" data-a="em-del">Übung entfernen</button>
    <button class="btn block" style="margin-top:10px" data-a="em-save">Fertig</button>`);
}

/* ---------- Übungsauswahl ---------- */
function openPicker(cb, back) {
  sheetCtx = { pickCb: cb, back, filter: null, q: '' };
  openSheet(`<div class="sheet-head"><h2>Übung wählen</h2><button class="iconbtn" data-a="pick-close">✕</button></div>
    <input type="search" id="pick-q" placeholder="Suchen…">
    <div class="row wrap" style="margin:8px 0" id="pick-f"><button class="chip sel" data-a="pick-filter" data-m="">Alle</button>${Object.entries(MUSCLES).map(([k, v]) => `<button class="chip" data-a="pick-filter" data-m="${k}">${v}</button>`).join('')}</div>
    <div id="pick-list"></div>
    <button class="btn sec block" style="margin-top:10px" data-a="pick-new">＋ Eigene Übung anlegen</button>`);
  $('#pick-q').addEventListener('input', e => { sheetCtx.q = e.target.value.toLowerCase(); renderPickList(); });
  renderPickList();
}
function renderPickList() {
  const { q, filter } = sheetCtx;
  const list = S.exercises.filter(e => !e.hidden && (!q || e.name.toLowerCase().includes(q)) && (!filter || e.primary.includes(filter) || e.secondary.includes(filter)))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  $('#pick-list').innerHTML = list.map(e => `<div class="list-item" data-a="pick" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b>
    <div class="small muted">${e.primary.map(m => MUSCLES[m]).join(', ')}${e.secondary.length ? ' · ' + e.secondary.map(m => MUSCLES[m]).join(', ') : ''}</div></div><span class="link">＋</span></div>`).join('') || '<div class="empty">Nichts gefunden</div>';
}

/* ---------- Übung anlegen/bearbeiten ---------- */
function openExEditor(id, after) {
  const e = id ? clone(ex(id)) : { id: 'c_' + uid(), name: '', primary: [], secondary: [], type: 'w' };
  sheetCtx = { exEdit: e, after, isNew: !id };
  const chips = () => Object.entries(MUSCLES).map(([k, v]) => {
    const st = e.primary.includes(k) ? 'sel' : e.secondary.includes(k) ? 'warn' : '';
    return `<button class="chip ${st}" data-a="exm" data-m="${k}">${v}${st === 'sel' ? ' ●' : st === 'warn' ? ' ○' : ''}</button>`;
  }).join('');
  sheetCtx.drawChips = () => { $('#exm-chips').innerHTML = chips(); };
  openSheet(`<div class="sheet-head"><h2>${id ? 'Übung bearbeiten' : 'Neue Übung'}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Name</label><input type="text" id="exe-name" value="${esc(e.name)}">
    <label>Art</label><select id="exe-type"><option value="w">Gewicht × Wiederholungen</option><option value="bw">Körpergewicht (+ Zusatzgewicht)</option><option value="t">Zeit (Sekunden)</option></select>
    <label>Muskeln (1× tippen = primär ●, 2× = sekundär ○, 3× = aus)</label><div id="exm-chips" class="row wrap">${chips()}</div>
    <button class="btn block" style="margin-top:16px" data-a="exe-save">Speichern</button>
    ${id && !e.builtin ? '<button class="btn danger block" style="margin-top:10px" data-a="exe-del">Übung löschen</button>' : ''}`);
  $('#exe-type').value = e.type;
}

/* ---------- Pläne ---------- */
function renderPlans() {
  setTitle('Pläne', `<button class="btn sm" data-a="new-plan">＋ Neu</button>`);
  if (!S.templates.length) return `<div class="empty">Noch keine Trainingspläne.<br><br>
    <button class="btn" data-a="new-plan">Plan erstellen</button><br><br><button class="btn sec" data-a="sample-plans">Beispielpläne hinzufügen</button></div>`;
  return S.templates.map(t => `<div class="card"><h3 style="margin:0">${esc(t.name)}</h3>
    <div style="margin-top:8px">${t.items.map(i => `<div class="small"><span class="muted">${i.sets}×${i.reps || '–'}</span> ${esc(ex(i.exId).name)}</div>`).join('') || '<span class="muted small">Keine Übungen</span>'}</div>
    <div class="row" style="margin-top:10px"><button class="btn sec sm grow" data-a="edit-plan" data-id="${t.id}">Bearbeiten</button><button class="btn sm grow" data-a="start-tpl" data-id="${t.id}">Starten</button></div></div>`).join('');
}
let editTpl = null;
function openPlanEditor(id) {
  editTpl = id ? clone(S.templates.find(t => t.id === id)) : { id: uid(), name: '', items: [] , isNew: true };
  drawPlanEditor();
}
function drawPlanEditor() {
  const t = editTpl;
  sheetCtx = { plan: true };
  openSheet(`<div class="sheet-head"><h2>${t.isNew ? 'Neuer Plan' : 'Plan bearbeiten'}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Name</label><input type="text" id="pl-name" value="${esc(t.name)}" placeholder="z. B. Push, Oberkörper A…">
    <div style="margin-top:12px">${t.items.map((it, i) => `<div class="card" style="background:var(--card2);padding:10px">
      <div class="row between"><b class="grow">${esc(ex(it.exId).name)}</b>
        <button class="iconbtn" data-a="pl-up" data-i="${i}">↑</button><button class="iconbtn" data-a="pl-down" data-i="${i}">↓</button><button class="iconbtn" data-a="pl-del" data-i="${i}">✕</button></div>
      <div class="row" style="margin-top:6px">
        <div class="grow"><label style="margin-top:0">Sätze</label><input type="text" inputmode="numeric" data-pl="sets" data-i="${i}" value="${it.sets}"></div>
        <div class="grow"><label style="margin-top:0">${ex(it.exId).type === 't' ? 'Sekunden' : 'Wdh'}</label><input type="text" inputmode="numeric" data-pl="reps" data-i="${i}" value="${it.reps ?? ''}"></div>
        <div class="grow"><label style="margin-top:0">Pause (s)</label><input type="text" inputmode="numeric" data-pl="rest" data-i="${i}" value="${it.rest}"></div>
      </div></div>`).join('')}</div>
    <button class="btn sec block" data-a="pl-add">＋ Übung hinzufügen</button>
    <button class="btn block" style="margin-top:10px" data-a="pl-save">Plan speichern</button>
    ${t.isNew ? '' : '<button class="btn danger block" style="margin-top:10px" data-a="pl-remove">Plan löschen</button>'}`);
  $('#pl-name').addEventListener('input', e => { editTpl.name = e.target.value; });
}
function samplePlans() {
  const mk = (name, arr) => ({ id: uid(), name, items: arr.map(([exId, sets, reps, rest]) => ({ exId, sets, reps, rest: rest || 90 })) });
  S.templates.push(
    mk('Push (Brust, Schultern, Trizeps)', [['bankdruecken', 4, 8, 120], ['schraegbank_kh', 3, 10], ['schulterdruecken', 3, 10], ['seitheben', 3, 15, 60], ['trizepsdruecken', 3, 12, 60]]),
    mk('Pull (Rücken, Bizeps)', [['klimmzuege', 4, 8, 120], ['rudern_lh', 3, 10], ['latzug', 3, 12], ['face_pulls', 3, 15, 60], ['bizepscurls', 3, 12, 60]]),
    mk('Beine & Bauch', [['kniebeuge', 4, 8, 150], ['rum_kreuzheben', 3, 10, 120], ['beinpresse', 3, 12], ['beinbeuger_m', 3, 12, 60], ['wadenheben', 4, 15, 60], ['plank', 3, 45, 60]]),
    mk('Ganzkörper', [['kniebeuge', 3, 8, 120], ['bankdruecken', 3, 8, 120], ['rudern_kh', 3, 10], ['schulterdruecken', 3, 10], ['rum_kreuzheben', 3, 10], ['crunches', 3, 15, 60]]),
  );
  save('templates'); render(); toast('4 Beispielpläne hinzugefügt');
}

/* ---------- Woche ---------- */
function renderWeek() {
  const ws = weekStart(Date.now()) + S.weekOffset * 7 * DAY, we = ws + 7 * DAY;
  const sess = S.sessions.filter(s => s.start >= ws && s.start < we);
  const isCur = S.weekOffset === 0;
  setTitle('Woche');
  const m = muscleSets(sess), target = S.settings.weeklyTarget;
  let h = `<div class="row between" style="margin-bottom:10px"><button class="iconbtn" data-a="wk" data-d="-1">‹</button>
    <div style="text-align:center"><b>${isCur ? 'Diese Woche' : S.weekOffset === -1 ? 'Letzte Woche' : 'KW ' + isoWeek(ws)}</b><div class="small muted">${fmtDate(ws, { day: '2-digit', month: '2-digit' })} – ${fmtDate(we - DAY)}</div></div>
    <button class="iconbtn" data-a="wk" data-d="1" ${isCur ? 'disabled style="opacity:.3"' : ''}>›</button></div>`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  h += `<div class="card"><div class="days">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d, i) => {
    const ds = ws + i * DAY; const on = sess.some(s => s.start >= ds && s.start < ds + DAY);
    return `<div class="day ${on ? 'on' : ''} ${ds === today.getTime() ? 'today' : ''}">${d}<b>${new Date(ds).getDate()}</b></div>`; }).join('')}</div>
    <div class="stats" style="margin-top:10px"><div class="stat"><b>${sess.length}</b><span>${sess.length === 1 ? 'Training' : 'Trainings'}</span></div>
    <div class="stat"><b>${sess.reduce((a, s) => a + sessSetCount(s), 0)}</b><span>Sätze</span></div>
    <div class="stat"><b>${fmtNum(Math.round(sess.reduce((a, s) => a + sessVolume(s), 0) / 100) / 10)} t</b><span>Volumen</span></div></div></div>`;
  h += `<div class="card"><h2>Beanspruchte Muskeln</h2>${bodySvg(m, target)}
    <div class="legend"><span><i style="background:${heat(0)}"></i>nichts</span><span><i style="background:${heat(.3)}"></i>wenig</span><span><i style="background:${heat(.7)}"></i>mittel</span><span><i style="background:${heat(1)}"></i>Ziel erreicht</span></div></div>`;
  const missed = Object.keys(MUSCLES).filter(k => m[k] === 0), low = Object.keys(MUSCLES).filter(k => m[k] > 0 && m[k] < target / 2);
  h += `<div class="card"><h2>${isCur ? 'Was noch fehlt' : 'Was gefehlt hat'}</h2>`;
  if (!missed.length && !low.length) h += `<div class="chip good">Alle Muskelgruppen ausreichend trainiert 👏</div>`;
  if (missed.length) h += `<div class="small muted">Gar nicht trainiert</div>${missed.map(k => `<span class="chip bad">${MUSCLES[k]}</span>`).join('')}`;
  if (low.length) h += `<div class="small muted" style="margin-top:6px">Unter der Hälfte des Ziels (${target / 2} Sätze)</div>${low.map(k => `<span class="chip warn">${MUSCLES[k]} · ${fmtNum(m[k])}</span>`).join('')}`;
  h += `</div>`;
  const max = Math.max(target * 1.5, ...Object.values(m));
  h += `<div class="card"><div class="row between"><h2 style="margin:0">Sätze pro Muskel</h2><span class="small muted">Ziel ${target}/Woche</span></div>
    <div class="small muted" style="margin:4px 0 6px">Sekundär beanspruchte Muskeln zählen halb.</div>
    ${Object.entries(MUSCLES).map(([k, v]) => `<div class="bar-row"><span>${v}</span><div class="bar"><div style="width:${Math.min(100, m[k] / max * 100)}%;background:${heat(m[k] / target)}"></div><span class="target" style="left:${target / max * 100}%"></span></div><span style="text-align:right">${fmtNum(m[k])}</span></div>`).join('')}</div>`;
  h += `<div class="card"><h2>Trainings</h2>${sess.length ? sess.map(sessionRow).join('') : '<div class="muted small">Keine Trainings in dieser Woche.</div>'}</div>`;
  return h;
}
function isoWeek(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const w1 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - w1) / DAY - 3 + (w1.getDay() + 6) % 7) / 7); }
function heat(r) { if (r <= 0) return '#343a48'; if (r < .5) return '#e0a030'; if (r < 1) return '#4f8cff'; return '#35c47a'; }
function bodySvg(m, target) {
  const c = k => heat(m[k] / target);
  const base = '#262b36';
  const front = `<svg viewBox="0 0 100 210"><text x="50" y="207" fill="#9aa1b1" font-size="8" text-anchor="middle">vorne</text>
    <circle cx="50" cy="14" r="10" fill="${base}"/><rect x="45" y="23" width="10" height="8" fill="${base}"/>
    <path d="M33 32 L67 32 L64 96 L36 96 Z" fill="${base}"/>
    <ellipse cx="29" cy="40" rx="8" ry="7" fill="${c('schultern')}"/><ellipse cx="71" cy="40" rx="8" ry="7" fill="${c('schultern')}"/>
    <rect x="34" y="34" width="15" height="19" rx="5" fill="${c('brust')}"/><rect x="51" y="34" width="15" height="19" rx="5" fill="${c('brust')}"/>
    <ellipse cx="24" cy="59" rx="5" ry="11" fill="${c('bizeps')}"/><ellipse cx="76" cy="59" rx="5" ry="11" fill="${c('bizeps')}"/>
    <ellipse cx="20" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/><ellipse cx="80" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/>
    <rect x="39" y="56" width="22" height="36" rx="6" fill="${c('bauch')}"/>
    <rect x="35" y="99" width="14" height="48" rx="7" fill="${c('quadrizeps')}"/><rect x="51" y="99" width="14" height="48" rx="7" fill="${c('quadrizeps')}"/>
    <ellipse cx="41" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/><ellipse cx="59" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/></svg>`;
  const back = `<svg viewBox="0 0 100 210"><text x="50" y="207" fill="#9aa1b1" font-size="8" text-anchor="middle">hinten</text>
    <circle cx="50" cy="14" r="10" fill="${base}"/><rect x="45" y="23" width="10" height="8" fill="${base}"/>
    <path d="M38 29 L62 29 L67 52 L33 52 Z" fill="${c('oberer_ruecken')}"/>
    <ellipse cx="29" cy="40" rx="8" ry="7" fill="${c('schultern')}"/><ellipse cx="71" cy="40" rx="8" ry="7" fill="${c('schultern')}"/>
    <path d="M34 54 L48 54 L48 78 L38 74 Z" fill="${c('lat')}"/><path d="M66 54 L52 54 L52 78 L62 74 Z" fill="${c('lat')}"/>
    <rect x="39" y="79" width="22" height="14" rx="4" fill="${c('unterer_ruecken')}"/>
    <ellipse cx="24" cy="59" rx="5" ry="11" fill="${c('trizeps')}"/><ellipse cx="76" cy="59" rx="5" ry="11" fill="${c('trizeps')}"/>
    <ellipse cx="20" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/><ellipse cx="80" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/>
    <ellipse cx="42" cy="104" rx="8.5" ry="9" fill="${c('gesaess')}"/><ellipse cx="58" cy="104" rx="8.5" ry="9" fill="${c('gesaess')}"/>
    <rect x="35" y="115" width="14" height="34" rx="7" fill="${c('beinbeuger')}"/><rect x="51" y="115" width="14" height="34" rx="7" fill="${c('beinbeuger')}"/>
    <ellipse cx="41" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/><ellipse cx="59" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/></svg>`;
  return `<div class="body-wrap">${front}${back}</div>`;
}

/* ---------- Fortschritt ---------- */
const METRICS = { e1rm: 'Geschätztes 1RM', max: 'Max. Gewicht', vol: 'Volumen', reps: 'Max. Wdh' };
function exHistory(exId) {
  const e = ex(exId), out = [];
  for (const s of S.sessions) for (const en of s.entries) if (en.exId === exId && en.sets.length) {
    const sets = en.sets;
    out.push({ t: s.start, sid: s.id, sets,
      e1rm: Math.max(...sets.map(x => e1rm(x.w, x.r))), max: Math.max(...sets.map(x => x.w || 0)),
      vol: sets.reduce((a, x) => a + (x.w || 0) * (x.r || 0), 0), reps: Math.max(...sets.map(x => x.r || 0)) });
  }
  return out;
}
function renderProgress() {
  setTitle('Fortschritt');
  let h = '';
  // Übersicht: Trainings pro Woche (12 Wochen)
  const cw = weekStart(Date.now());
  const weeks = Array.from({ length: 12 }, (_, i) => { const ws = cw - (11 - i) * 7 * DAY; return { label: fmtDate(ws, { day: '2-digit', month: '2-digit' }), y: S.sessions.filter(s => s.start >= ws && s.start < ws + 7 * DAY).length }; });
  h += `<div class="card"><div class="row between"><h2 style="margin:0">Trainings pro Woche</h2><span class="small muted">${S.sessions.length} gesamt</span></div><div class="chart">${barChart(weeks)}</div></div>`;
  const used = [...new Set(S.sessions.slice().reverse().flatMap(s => s.entries.map(e => e.exId)))];
  if (!used.length) return h + `<div class="empty">Sobald du Trainings gespeichert hast, siehst du hier deine Entwicklung pro Übung.</div>`;
  if (!S.progEx || !used.includes(S.progEx)) S.progEx = used[0];
  const e = ex(S.progEx), hist = exHistory(S.progEx);
  const metrics = e.type === 'w' ? ['e1rm', 'max', 'vol', 'reps'] : e.type === 'bw' ? ['reps', 'max', 'vol'] : ['reps'];
  if (!metrics.includes(S.progMetric)) S.progMetric = metrics[0];
  const unit = S.progMetric === 'reps' ? (e.type === 't' ? 's' : 'Wdh') : 'kg';
  const label = k => (k === 'reps' && e.type === 't') ? 'Max. Zeit' : METRICS[k];
  h += `<div class="card"><select data-f="progEx">${used.map(id => `<option value="${id}" ${id === S.progEx ? 'selected' : ''}>${esc(ex(id).name)}</option>`).join('')}</select>
    ${metrics.length > 1 ? `<div class="seg">${metrics.map(k => `<button class="${k === S.progMetric ? 'on' : ''}" data-a="metric" data-m="${k}">${label(k)}</button>`).join('')}</div>` : ''}
    <div class="chart">${lineChart(hist.map(p => ({ t: p.t, y: p[S.progMetric] })), unit)}</div>`;
  if (hist.length >= 2) {
    const first = hist[0][S.progMetric], last = hist[hist.length - 1][S.progMetric];
    const diff = last - first, pct = first ? Math.round(diff / first * 100) : 0;
    h += `<div class="small" style="margin-top:6px">Seit ${fmtDate(hist[0].t)}: <b style="color:${diff >= 0 ? 'var(--good)' : 'var(--bad)'}">${diff >= 0 ? '+' : ''}${fmtNum(diff)} ${unit} (${diff >= 0 ? '+' : ''}${pct} %)</b></div>`;
  }
  h += `</div>`;
  // Rekorde
  const best = k => hist.reduce((a, p) => p[k] > a[k] ? p : a, hist[0]);
  h += `<div class="card"><h2>Rekorde</h2><div class="stats">${metrics.map(k => { const b = best(k); return `<div class="stat"><b>${fmtNum(b[k])}</b><span>${label(k)}<br>${fmtDate(b.t)}</span></div>`; }).join('')}</div></div>`;
  h += `<div class="card"><h2>Verlauf</h2>${hist.slice(-15).reverse().map(p => `<div class="list-item" data-a="show-session" data-id="${p.sid}"><div class="grow"><div class="small muted">${fmtDate(p.t, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })}</div>
    <div class="small">${p.sets.map(s => setLabel(e, s)).join(' · ')}</div></div></div>`).join('')}</div>`;
  return h;
}
function lineChart(pts, unit) {
  if (!pts.length) return '<div class="muted small">Keine Daten</div>';
  const W = 340, H = 196, L = 40, R = 12, T = 20, B = 26;
  let min = Math.min(...pts.map(p => p.y)), max = Math.max(...pts.map(p => p.y));
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * .1; min = Math.max(0, min - pad); max += pad;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = t => pts.length === 1 ? (L + W - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R);
  const y = v => T + (1 - (v - min) / (max - min)) * (H - T - B);
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = min + (max - min) * i / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#2e3340" stroke-width="1"/><text x="${L - 5}" y="${y(v) + 3}" fill="#9aa1b1" font-size="9" text-anchor="end">${fmtNum(v)}</text>`; }
  const line = pts.map(p => `${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const area = pts.length > 1 ? `<polygon points="${x(t0)},${H - B} ${line} ${x(t1)},${H - B}" fill="rgba(79,140,255,.15)"/>` : '';
  return `<svg viewBox="0 0 ${W} ${H}">${g}${area}<polyline points="${line}" fill="none" stroke="#4f8cff" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map(p => `<circle cx="${x(p.t)}" cy="${y(p.y)}" r="3.5" fill="#4f8cff" stroke="#0f1115" stroke-width="1.5"/>`).join('')}
    <text x="${L}" y="${H - 8}" fill="#9aa1b1" font-size="9">${fmtDate(t0)}</text>
    ${pts.length > 1 ? `<text x="${W - R}" y="${H - 8}" fill="#9aa1b1" font-size="9" text-anchor="end">${fmtDate(t1)}</text>` : ''}
    <text x="${L - 5}" y="9" fill="#9aa1b1" font-size="8" text-anchor="end">${unit}</text></svg>`;
}
function barChart(vals) {
  const W = 340, H = 150, L = 22, B = 22, T = 10, max = Math.max(3, ...vals.map(v => v.y));
  const bw = (W - L) / vals.length;
  let g = '';
  for (let i = 0; i <= max; i += Math.ceil(max / 3)) { const yy = T + (1 - i / max) * (H - T - B); g += `<line x1="${L}" x2="${W}" y1="${yy}" y2="${yy}" stroke="#2e3340"/><text x="${L - 5}" y="${yy + 3}" fill="#9aa1b1" font-size="9" text-anchor="end">${i}</text>`; }
  vals.forEach((v, i) => {
    const hh = v.y / max * (H - T - B), xx = L + i * bw + bw * .18;
    g += `<rect x="${xx}" y="${H - B - hh}" width="${bw * .64}" height="${hh}" rx="3" fill="${i === vals.length - 1 ? '#4f8cff' : '#3a5f9e'}"/>`;
    if (i % 3 === 2 || i === vals.length - 1) g += `<text x="${xx + bw * .32}" y="${H - 7}" fill="#9aa1b1" font-size="8.5" text-anchor="middle">${v.label}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}">${g}</svg>`;
}

/* ---------- Trainingsdetails ---------- */
function showSession(id) {
  const s = S.sessions.find(x => x.id === id); if (!s) return;
  sheetCtx = { sid: id };
  openSheet(`<div class="sheet-head"><h2>${esc(s.name)}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="small muted">${fmtDate(s.start, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}, ${new Date(s.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} · ${fmtDur(s.end - s.start)}</div>
    <div class="stats" style="margin:12px 0"><div class="stat"><b>${s.entries.length}</b><span>Übungen</span></div><div class="stat"><b>${sessSetCount(s)}</b><span>Sätze</span></div><div class="stat"><b>${fmtNum(sessVolume(s))}</b><span>kg Volumen</span></div></div>
    ${s.entries.map(en => { const e = ex(en.exId); return `<div class="card" style="background:var(--card)"><b>${esc(e.name)}</b><div class="small" style="margin-top:4px">${en.sets.map((st, i) => `<span class="chip">${i + 1}. ${setLabel(e, st)}</span>`).join('')}</div></div>`; }).join('')}
    <div class="row"><button class="btn sec grow" data-a="edit-session">Bearbeiten</button><button class="btn danger grow" data-a="del-session">Löschen</button></div>`);
}

/* ---------- Mehr ---------- */
function renderMore() {
  setTitle('Mehr');
  const st = S.settings;
  const custom = S.exercises.filter(e => !e.builtin);
  return `<div class="card"><h2>Einstellungen</h2>
    <label>Ziel-Sätze pro Muskelgruppe und Woche</label><input type="text" inputmode="numeric" data-f="set-weeklyTarget" value="${st.weeklyTarget}">
    <label>Standard-Satzpause (Sekunden)</label><input type="text" inputmode="numeric" data-f="set-defaultRest" value="${st.defaultRest}">
    <div class="list-item"><div class="grow">Ton am Ende der Pause</div><button class="chip ${st.sound ? 'sel' : ''}" data-a="toggle-sound">${st.sound ? 'An' : 'Aus'}</button></div>
    <div class="list-item"><div class="grow">Display während Training anlassen</div><button class="chip ${st.keepAwake !== false ? 'sel' : ''}" data-a="toggle-awake">${st.keepAwake !== false ? 'An' : 'Aus'}</button></div></div>
  <div class="card"><h2>Backup</h2>
    <div class="small muted">Deine Daten liegen nur auf diesem Gerät. Exportiere regelmäßig eine Sicherung (z. B. in iCloud Drive), damit nichts verloren geht.
    ${st.lastExport ? `<br>Letzte Sicherung: ${fmtDate(st.lastExport)}` : '<br>Noch keine Sicherung erstellt.'}</div>
    <div class="row" style="margin-top:10px"><button class="btn grow" data-a="export">Exportieren</button><button class="btn sec grow" data-a="import">Importieren</button></div>
    <input type="file" id="import-file" accept="application/json,.json" class="hidden"></div>
  <div class="card"><div class="row between"><h2 style="margin:0">Eigene Übungen</h2><button class="btn sm" data-a="new-ex">＋ Neu</button></div>
    ${custom.length ? custom.map(e => `<div class="list-item" data-a="edit-ex" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b><div class="small muted">${e.primary.map(m => MUSCLES[m]).join(', ')}</div></div><span class="muted">›</span></div>`).join('') : '<div class="small muted" style="margin-top:6px">Es gibt schon ' + S.exercises.length + ' Standard-Übungen. Fehlt eine, lege sie hier an.</div>'}
    <button class="link" data-a="all-ex" style="margin-top:6px">Alle Übungen ansehen</button></div>
  <div class="card"><h2>Daten</h2><div class="small muted">${S.sessions.length} Trainings · ${S.templates.length} Pläne · ${S.exercises.length} Übungen${S.sessions.length ? ` · seit ${fmtDate(S.sessions[0].start)}` : ''}</div>
    <button class="btn danger block" style="margin-top:10px" data-a="wipe">Alle Daten löschen</button></div>
  <div class="small muted" style="text-align:center">Workout · Version ${APP_VERSION}</div>`;
}
const APP_VERSION = '1.0.0';

async function exportData() {
  const data = { app: 'workout', version: 1, exportedAt: new Date().toISOString(), exercises: S.exercises.filter(e => !e.builtin || e.hidden), templates: S.templates, sessions: S.sessions, settings: S.settings };
  const name = `workout-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  let ok = false;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Workout-Backup' }); ok = true; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!ok) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  S.settings.lastExport = Date.now(); save('settings'); render(); toast('Backup erstellt');
}
async function importData(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'workout' || !Array.isArray(d.sessions)) throw new Error('Keine gültige Workout-Sicherung');
    const merge = await confirmBox(`Sicherung vom ${fmtDate(d.exportedAt)} mit ${d.sessions.length} Trainings laden? Vorhandene Einträge mit gleicher ID werden ersetzt, alles andere bleibt.`, 'Importieren');
    if (!merge) return;
    const byId = (arr, add) => { const m = new Map(arr.map(x => [x.id, x])); add.forEach(x => m.set(x.id, x)); return [...m.values()]; };
    S.exercises = byId(S.exercises, d.exercises || []);
    S.templates = byId(S.templates, d.templates || []);
    S.sessions = byId(S.sessions, d.sessions).sort((a, b) => a.start - b.start);
    if (d.settings) S.settings = Object.assign({}, S.settings, d.settings);
    rebuildEx(); await save('exercises', 'templates', 'sessions', 'settings'); render(); toast('Import abgeschlossen');
  } catch (e) { toast('Import fehlgeschlagen: ' + e.message, 4000); }
}

/* ---------- Pausentimer ---------- */
let audioCtx = null;
function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const b = audioCtx.createBuffer(1, 1, 22050), s = audioCtx.createBufferSource(); s.buffer = b; s.connect(audioCtx.destination); s.start(0);
  } catch (e) {}
}
document.addEventListener('touchend', unlockAudio, { once: true });
document.addEventListener('click', unlockAudio, { once: true });
function beep() {
  if (!S.settings.sound || !audioCtx) return;
  try {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    [0, .25, .5].forEach((d, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + d;
      o.frequency.value = i === 2 ? 1320 : 880; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + .02); g.gain.exponentialRampToValueAtTime(0.0001, t + .2);
      o.start(t); o.stop(t + .22);
    });
  } catch (e) {}
}
const Timer = {
  end: 0, total: 0, iv: null, doneAt: 0,
  start(sec) {
    this.total = sec; this.end = Date.now() + sec * 1000; this.doneAt = 0;
    localStorage.setItem('timer', JSON.stringify({ end: this.end, total: this.total }));
    $('#timer').classList.remove('hidden', 'ring');
    clearInterval(this.iv); this.iv = setInterval(() => this.tick(), 250); this.tick();
  },
  add(d) { if (this.doneAt) return; this.end += d * 1000; this.total = Math.max(1, this.total + d); localStorage.setItem('timer', JSON.stringify({ end: this.end, total: this.total })); this.tick(); },
  stop() { clearInterval(this.iv); this.iv = null; this.end = 0; localStorage.removeItem('timer'); $('#timer').classList.add('hidden'); },
  tick() {
    if (!this.end) return;
    const rem = Math.ceil((this.end - Date.now()) / 1000);
    if (rem <= 0) return this.finish(Date.now() - this.end > 15000);
    $('#timer-time').textContent = `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`;
    $('#timer-progress').style.width = `${100 - rem / this.total * 100}%`;
  },
  finish(silent) {
    clearInterval(this.iv); this.iv = null; this.end = 0; localStorage.removeItem('timer');
    if (silent) { $('#timer').classList.add('hidden'); return; }
    this.doneAt = Date.now();
    $('#timer-time').textContent = 'Los geht\'s!'; $('#timer-progress').style.width = '100%';
    $('#timer').classList.add('ring'); beep(); if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
    setTimeout(() => { if (this.doneAt && !this.end) $('#timer').classList.add('hidden'); this.doneAt = 0; }, 4000);
  },
  restore() { try { const t = JSON.parse(localStorage.getItem('timer')); if (t && t.end) { this.total = t.total; this.end = t.end; $('#timer').classList.remove('hidden'); this.iv = setInterval(() => this.tick(), 250); this.tick(); } } catch (e) {} },
};
document.querySelectorAll('.tbtn').forEach(b => b.onclick = () => { const t = b.dataset.t; if (t === 'skip') Timer.stop(); else Timer.add(+t); });

/* ---------- Display anlassen ---------- */
let wakeLock = null;
async function keepAwake() { if (S.settings.keepAwake === false || !S.active || !('wakeLock' in navigator) || wakeLock) return; try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch (e) {} }
function releaseAwake() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); Timer.tick(); } });

function updateClock() { const c = document.getElementById('clock'); if (c && S.active && !S.active.editOf) { const s = Math.floor((Date.now() - S.active.start) / 1000); c.textContent = `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; } }
setInterval(updateClock, 1000);

/* ---------- Ereignisse ---------- */
document.addEventListener('input', e => {
  const f = e.target.dataset.f; if (!f) return;
  const v = e.target.value;
  if (f === 'w' || f === 'r') { const { i, j } = e.target.dataset; S.active.entries[i].sets[j][f] = num(v); save('active'); }
  else if (f === 'sname') { S.active.name = v; save('active'); }
  else if (f.startsWith('set-')) { const n = parseInt(v, 10); if (n > 0) { S.settings[f.slice(4)] = n; save('settings'); } }
});
document.addEventListener('change', e => {
  if (e.target.dataset.f === 'progEx') { S.progEx = e.target.value; render(); }
  if (e.target.id === 'import-file' && e.target.files[0]) { importData(e.target.files[0]); e.target.value = ''; }
  if (e.target.dataset.pl) { const it = editTpl.items[e.target.dataset.i], n = parseInt(e.target.value, 10); it[e.target.dataset.pl] = isNaN(n) ? (e.target.dataset.pl === 'reps' ? null : it[e.target.dataset.pl]) : n; }
});

const actions = {
  'start-empty': () => { if (S.active) { S.tab = 'train'; render(); return; } startSession(null); },
  'start-tpl': d => { if (S.active) { toast('Es läuft schon ein Training'); S.tab = 'train'; render(); return; } startSession(S.templates.find(t => t.id === d.id)); },
  'sample-plans': samplePlans,
  'toggle-set': d => toggleSet(+d.i, +d.j),
  'add-set': d => { const en = S.active.entries[d.i]; en.sets.push({ w: null, r: null, done: false }); save('active'); render(); },
  'del-set': d => { const en = S.active.entries[d.i]; if (en.sets.length > 1) { en.sets.pop(); save('active'); render(); } },
  'add-ex': () => openPicker(id => { S.active.entries.push(newEntry(id)); save('active'); render(); setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 50); }),
  'finish': finishSession,
  'discard': () => discardSession(false),
  'entry-menu': d => entryMenu(+d.i),
  'em-save': () => { const n = parseInt($('#em-rest').value, 10); if (n >= 0) S.active.entries[sheetCtx.i].rest = n; save('active'); closeSheet(); render(); },
  'em-up': () => { const i = sheetCtx.i, a = S.active.entries; if (i > 0) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; save('active'); } closeSheet(); render(); },
  'em-down': () => { const i = sheetCtx.i, a = S.active.entries; if (i < a.length - 1) { [a[i + 1], a[i]] = [a[i], a[i + 1]]; save('active'); } closeSheet(); render(); },
  'em-del': async () => { const i = sheetCtx.i; if (await confirmBox('Übung aus diesem Training entfernen?', 'Entfernen', true)) { S.active.entries.splice(i, 1); save('active'); render(); } },
  'em-swap': () => { const i = sheetCtx.i; openPicker(id => { const en = S.active.entries[i]; en.exId = id; en.sets.forEach(s => { s.w = null; s.done = false; }); save('active'); render(); }); },
  'pick-filter': (d, el) => { sheetCtx.filter = d.m || null; document.querySelectorAll('#pick-f .chip').forEach(c => c.classList.toggle('sel', c === el)); renderPickList(); },
  'pick': d => { const cb = sheetCtx.pickCb; closeSheet(); cb(d.id); },
  'pick-close': () => { const back = sheetCtx.back; closeSheet(); if (back) back(); },
  'pick-new': () => { const cb = sheetCtx.pickCb; openExEditor(null, id => cb(id)); },
  'exm': d => { const e = sheetCtx.exEdit, k = d.m; if (e.primary.includes(k)) { e.primary = e.primary.filter(x => x !== k); e.secondary.push(k); } else if (e.secondary.includes(k)) e.secondary = e.secondary.filter(x => x !== k); else e.primary.push(k); sheetCtx.drawChips(); },
  'exe-save': () => {
    const e = sheetCtx.exEdit; e.name = $('#exe-name').value.trim(); e.type = $('#exe-type').value;
    if (!e.name) return toast('Bitte einen Namen eingeben');
    if (!e.primary.length) return toast('Bitte mindestens einen Muskel wählen');
    const i = S.exercises.findIndex(x => x.id === e.id); if (i >= 0) S.exercises[i] = e; else S.exercises.push(e);
    rebuildEx(); save('exercises'); const after = sheetCtx.after; closeSheet(); if (after) after(e.id); else render(); toast('Übung gespeichert');
  },
  'exe-del': async () => {
    const id = sheetCtx.exEdit.id;
    if (S.sessions.some(s => s.entries.some(en => en.exId === id))) { const e = ex(id); e.hidden = true; save('exercises'); closeSheet(); render(); toast('Ausgeblendet (wird in alten Trainings noch verwendet)'); return; }
    if (await confirmBox('Übung löschen?', 'Löschen', true)) { S.exercises = S.exercises.filter(x => x.id !== id); rebuildEx(); save('exercises'); render(); }
  },
  'new-ex': () => openExEditor(null),
  'edit-ex': d => openExEditor(d.id),
  'all-ex': () => openPicker(id => openExEditor(id)),
  'new-plan': () => openPlanEditor(null),
  'edit-plan': d => openPlanEditor(d.id),
  'pl-add': () => openPicker(id => { editTpl.items.push({ exId: id, sets: 3, reps: ex(id).type === 't' ? 45 : 10, rest: S.settings.defaultRest }); drawPlanEditor(); }, drawPlanEditor),
  'pl-del': d => { editTpl.items.splice(+d.i, 1); drawPlanEditor(); },
  'pl-up': d => { const i = +d.i, a = editTpl.items; if (i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]]; drawPlanEditor(); },
  'pl-down': d => { const i = +d.i, a = editTpl.items; if (i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]]; drawPlanEditor(); },
  'pl-save': () => {
    const t = editTpl; t.name = t.name.trim(); if (!t.name) return toast('Bitte einen Namen eingeben');
    const isNew = t.isNew; delete t.isNew;
    if (isNew) S.templates.push(t); else S.templates[S.templates.findIndex(x => x.id === t.id)] = t;
    save('templates'); closeSheet(); render(); toast('Plan gespeichert');
  },
  'pl-remove': async () => { const id = editTpl.id; if (await confirmBox('Plan löschen? Deine bisherigen Trainings bleiben erhalten.', 'Löschen', true)) { S.templates = S.templates.filter(t => t.id !== id); save('templates'); render(); } },
  'wk': d => { S.weekOffset = Math.min(0, S.weekOffset + +d.d); render(); },
  'metric': d => { S.progMetric = d.m; render(); },
  'show-session': d => showSession(d.id),
  'edit-session': () => {
    if (S.active) { closeSheet(); toast('Beende erst das laufende Training'); return; }
    const s = clone(S.sessions.find(x => x.id === sheetCtx.sid));
    S.active = Object.assign(s, { editOf: s.id, entries: s.entries.map(en => ({ ...en, sets: en.sets.map(st => ({ ...st, done: true })) })) });
    save('active'); closeSheet(); S.tab = 'train'; render(); window.scrollTo(0, 0);
  },
  'del-session': async () => { const id = sheetCtx.sid; if (await confirmBox('Dieses Training endgültig löschen?', 'Löschen', true)) { S.sessions = S.sessions.filter(s => s.id !== id); save('sessions'); render(); toast('Gelöscht'); } },
  'export': exportData,
  'import': () => $('#import-file').click(),
  'toggle-sound': () => { S.settings.sound = !S.settings.sound; save('settings'); render(); if (S.settings.sound) { unlockAudio(); beep(); } },
  'toggle-awake': () => { S.settings.keepAwake = S.settings.keepAwake === false; save('settings'); render(); },
  'wipe': async () => {
    if (!(await confirmBox('Wirklich ALLE Trainings, Pläne und Einstellungen löschen? Das kann nicht rückgängig gemacht werden.', 'Alles löschen', true))) return;
    S.sessions = []; S.templates = []; S.active = null; S.exercises = clone(DEFAULT_EXERCISES); S.settings = Object.assign({}, DEFAULT_SETTINGS);
    rebuildEx(); await save('sessions', 'templates', 'active', 'exercises', 'settings'); render(); toast('Alle Daten gelöscht');
  },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const fn = actions[el.dataset.a]; if (fn) fn(el.dataset, el);
});

/* ---------- Start ---------- */
load().then(() => {
  render(); Timer.restore(); if (S.active) keepAwake();
}).catch(err => { $('#view').innerHTML = `<div class="empty">Fehler beim Laden der Daten: ${esc(err.message)}</div>`; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
