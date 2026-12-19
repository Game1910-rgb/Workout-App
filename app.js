'use strict';
/* ---------- Helfer ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clone = o => JSON.parse(JSON.stringify(o));
const num = v => { if (v === null || v === undefined || v === '') return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
const fmtNum = n => n == null ? '' : (Math.round(n * 10) / 10).toLocaleString('de-DE');
const inVal = n => n == null ? '' : String(n).replace('.', ',');
const DAY = 86400000;
const fmtDate = (t, o = { day: '2-digit', month: '2-digit', year: '2-digit' }) => new Date(t).toLocaleDateString('de-DE', o);
const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const toLocalInput = t => { const d = new Date(t); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const e1rm = (w, r) => (!w || !r) ? 0 : (r === 1 ? w : w * (1 + r / 30));

// Satz-Intensität (Reps in Reserve). Alte Sätze ohne Angabe zählen wie "ideal".
const EFFORT = {
  max: { label: 'Max', sub: '0 im Tank', icon: '🔥', cls: 'max' },
  ideal: { label: 'Ideal', sub: '1–3 im Tank', icon: '💪', cls: 'ideal' },
  easy: { label: 'Leicht', sub: 'Skill/Technik', icon: '🌱', cls: 'easy' },
};
const isHard = st => st.rir !== 'easy';
// Gewicht eines Satzes fürs Muskelvolumen (leichte Sätze zählen anteilig, Einstellung unter "Mehr")
const volW = st => st.rir === 'easy' ? (S.settings.easyWeight ?? 0.25) : 1;
// Gewicht eines Satzes für die Sehnen-/Gelenkbelastung: jeder Satz belastet, Max-Sätze etwas mehr
const loadW = st => st.rir === 'easy' ? 0.5 : st.rir === 'max' ? 1.25 : 1;
let pendingEffort = null;
const ICON = {
  train: '<svg viewBox="0 0 24 24"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>',
  plans: '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 9h6M9 13h6M9 17h3"/></svg>',
  week: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  progress: '<svg viewBox="0 0 24 24"><path d="M4 19l5-6 4 3 7-9"/><path d="M15 7h5v5"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/></svg>',
};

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

const S = { exercises: [], templates: [], sessions: [], body: [], settings: {}, active: null, tab: 'train', weekOffset: 0, progEx: null, progMetric: 'e1rm' };
const save = (...keys) => Promise.all(keys.map(k => DB.set(k, k === 'active' && !S.active ? null : clone(S[k])))).catch(e => toast('Speichern fehlgeschlagen: ' + e.message));
let exMap = new Map();
const rebuildEx = () => { exMap = new Map(S.exercises.map(e => [e.id, e])); };
const ex = id => exMap.get(id) || { id, name: 'Unbekannte Übung', primary: [], secondary: [], type: 'w' };

async function load() {
  await DB.open();
  S.exercises = (await DB.get('exercises')) || [];
  for (const d of DEFAULT_EXERCISES) {
    const i = S.exercises.findIndex(e => e.id === d.id);
    if (i < 0) S.exercises.push(clone(d));
    else if (S.exercises[i].builtin) S.exercises[i] = Object.assign(clone(d), { hidden: S.exercises[i].hidden });
  }
  S.templates = (await DB.get('templates')) || [];
  S.sessions = (await DB.get('sessions')) || [];
  S.body = (await DB.get('body')) || [];
  S.settings = Object.assign({}, DEFAULT_SETTINGS, (await DB.get('settings')) || {});
  S.active = (await DB.get('active')) || null;
  rebuildEx();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

/* ---------- UI-Grundlagen ---------- */
function setTitle(t, actionHtml = '') { $('#title').textContent = t; $('#topaction').innerHTML = actionHtml; }
let toastT;
function toast(msg, ms = 2500, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="toast-btn">${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { t.classList.add('hidden'); action.fn(); };
  t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms);
}
function openSheet(html) { $('#sheet').innerHTML = `<div class="grabber"></div>` + html; $('#modal').classList.remove('hidden'); $('#sheet').scrollTop = 0; }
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

function render(animate) {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  const v = { train: renderTrain, plans: renderPlans, week: renderWeek, progress: renderProgress, more: renderMore }[S.tab];
  const view = $('#view');
  view.innerHTML = v();
  if (animate) { view.classList.remove('fade'); void view.offsetWidth; view.classList.add('fade'); }
  updateClock();
}
document.querySelectorAll('#tabs button').forEach(b => {
  b.querySelector('.ico').innerHTML = ICON[b.dataset.tab];
  b.onclick = () => { if (S.tab === b.dataset.tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; } S.tab = b.dataset.tab; render(true); window.scrollTo(0, 0); };
});
window.addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', window.scrollY > 8), { passive: true });

/* ---------- Satz- und Verlauf-Helfer ---------- */
// Ein Satz: {w, r} oder bei "pro Seite": {w, r, w2, r2} (w/r = links, w2/r2 = rechts)
const sides = st => st.w2 != null || st.r2 != null ? [[st.w, st.r], [st.w2, st.r2]] : [[st.w, st.r]];
const setE1rm = st => Math.max(...sides(st).map(([w, r]) => e1rm(w, r)));
const setMaxW = st => Math.max(...sides(st).map(([w]) => w || 0));
const setMaxR = st => Math.max(...sides(st).map(([, r]) => r || 0));
const setSumR = st => sides(st).reduce((a, [, r]) => a + (r || 0), 0);
const setVol = st => sides(st).reduce((a, [w, r]) => a + (w || 0) * (r || 0), 0);

function lastEntryFor(exId, beforeTime = Infinity) {
  for (let i = S.sessions.length - 1; i >= 0; i--) {
    const s = S.sessions[i];
    if (s.start >= beforeTime) continue;
    const en = s.entries.find(e => e.exId === exId);
    if (en && en.sets.length) return { t: s.start, sets: en.sets };
  }
  return null;
}
function weekStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.getTime(); }
function muscleSets(sessions) {
  const m = {}; Object.keys(MUSCLES).forEach(k => m[k] = 0);
  for (const s of sessions) for (const en of s.entries) {
    const e = ex(en.exId), n = en.sets.reduce((a, st) => a + volW(st), 0);
    e.primary.forEach(k => { if (k in m) m[k] += n; });
    e.secondary.forEach(k => { if (k in m) m[k] += n * 0.5; });
  }
  return m;
}
function sessVolume(s) { let v = 0; for (const en of s.entries) if (ex(en.exId).type !== 't') for (const st of en.sets) v += setVol(st); return v; }
function sessSetCount(s) { return s.entries.reduce((a, en) => a + en.sets.length, 0); }
function sessHardCount(s) { return s.entries.reduce((a, en) => a + en.sets.filter(isHard).length, 0); }

/* ---------- Belastung Sehnen & Gelenke ---------- */
function jointFactors(e) {
  if (JOINT_OVERRIDE[e.id]) return JOINT_OVERRIDE[e.id];
  const f = {};
  e.primary.forEach(m => (MUSCLE_JOINTS[m] || []).forEach(j => f[j] = Math.max(f[j] || 0, 1)));
  e.secondary.forEach(m => (MUSCLE_JOINTS[m] || []).forEach(j => f[j] = Math.max(f[j] || 0, 0.5)));
  return f;
}
function jointLoad(sessions, from, to, byEx) {
  const l = {}; Object.keys(JOINTS).forEach(k => l[k] = 0);
  for (const s of sessions) if (s.start >= from && s.start < to) for (const en of s.entries) {
    const f = jointFactors(ex(en.exId));
    const sets = en.sets.filter(st => st.done !== false);
    const w = sets.reduce((a, st) => a + loadW(st), 0);
    for (const j in f) { l[j] += f[j] * w; if (byEx && f[j] * w) { (byEx[j] = byEx[j] || {})[en.exId] = (byEx[j][en.exId] || 0) + f[j] * w; } }
  }
  return l;
}
// Vergleich letzte 7 Tage mit dem Schnitt der 4 Wochen davor (Acute:Chronic-Verhältnis)
function jointStatus(includeActive) {
  const now = Date.now(), all = S.sessions.slice();
  if (includeActive && S.active && !S.active.editOf) all.push({ start: Math.min(S.active.start, now - 1), entries: S.active.entries.map(en => ({ exId: en.exId, sets: en.sets.filter(x => x.done) })) });
  const acute = jointLoad(all, now - 7 * DAY, now + 1);
  const weeks = [1, 2, 3, 4].map(k => jointLoad(all, now - (k + 1) * 7 * DAY, now - k * 7 * DAY));
  const activeWeeks = weeks.filter(w => Object.values(w).some(v => v > 0)).length;
  const out = {};
  for (const j in JOINTS) {
    const chronic = weeks.reduce((a, w) => a + w[j], 0) / 4;
    out[j] = { acute: acute[j], chronic, ratio: chronic > 0 ? acute[j] / chronic : (acute[j] > 0 ? Infinity : 0) };
  }
  return { joints: out, enoughData: activeWeeks >= 2 };
}
function loadZone(r) {
  if (r === Infinity) return { c: '#ff6b6b', t: 'neu' };
  if (r < 0.8) return { c: '#60a5fa', t: 'weniger' };
  if (r <= 1.3) return { c: '#34d399', t: 'normal' };
  if (r <= 1.5) return { c: '#ffb547', t: 'deutlich mehr' };
  return { c: '#ff6b6b', t: 'Spitze' };
}
function loadWarnings(includeActive) {
  const st = jointStatus(includeActive); if (!st.enoughData) return [];
  return Object.entries(st.joints).filter(([, v]) => v.ratio > 1.3 && v.acute >= 4).map(([j, v]) => ({ j, v }));
}
function renderLoadCard() {
  const st = jointStatus(false);
  let h = `<div class="card"><div class="row between"><h2 style="margin:0">Belastung Sehnen & Gelenke</h2><button class="link small" data-a="load-info">Wie? ⓘ</button></div>
    <div class="small muted" style="margin:4px 0 8px">Letzte 7 Tage im Vergleich zu deinem Schnitt der 4 Wochen davor. Jeder Satz zählt, auch leichte Skill-Sätze, Gym und Calisthenics zusammen.</div>`;
  if (!st.enoughData) return h + `<div class="small muted">Noch zu wenig Verlauf. Nach etwa 2 Wochen Training siehst du hier, ob die Belastung pro Gelenk sprunghaft steigt.</div></div>`;
  h += Object.entries(JOINTS).map(([j, name]) => {
    const v = st.joints[j], z = loadZone(v.ratio);
    const pct = v.ratio === Infinity ? 'neu' : `${v.ratio >= 1 ? '+' : ''}${Math.round((v.ratio - 1) * 100)} %`;
    const w = v.ratio === Infinity ? 100 : Math.min(100, v.ratio / 2 * 100);
    return `<div class="bar-row load-row tap" data-a="load-detail" data-j="${j}"><span>${name}</span><div class="bar"><span class="band" style="left:40%;width:25%"></span><div style="width:${w}%;background:${z.c}"></div></div><span style="text-align:right;font-size:12.5px;color:${z.c}">${v.acute || v.chronic ? pct : '–'}</span></div>`;
  }).join('');
  h += `<div class="legend"><span><i style="background:#60a5fa"></i>weniger</span><span><i style="background:#34d399"></i>normal (bis +30 %)</span><span><i style="background:#ffb547"></i>+30–50 %</span><span><i style="background:#ff6b6b"></i>über +50 %</span></div></div>`;
  return h;
}
function showLoadDetail(j) {
  const now = Date.now(), byA = {}, byC = {};
  jointLoad(S.sessions, now - 7 * DAY, now + 1, byA);
  jointLoad(S.sessions, now - 35 * DAY, now - 7 * DAY, byC);
  const a = byA[j] || {}, c = byC[j] || {};
  const ids = [...new Set([...Object.keys(a), ...Object.keys(c)])].sort((x, y) => (a[y] || 0) - (a[x] || 0));
  openSheet(`<div class="sheet-head"><h2>${JOINTS[j]}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="small muted" style="margin-bottom:8px">Belastungspunkte pro Übung: letzte 7 Tage vs. Wochenschnitt der 4 Wochen davor.</div>
    ${ids.length ? ids.map(id => `<div class="list-item"><div class="grow">${esc(ex(id).name)}${STRAIGHT_ARM.has(id) ? ' <span class="tag">gerader Arm</span>' : ''}</div><b>${fmtNum(a[id] || 0)}</b><span class="small muted" style="width:70px;text-align:right">Ø ${fmtNum((c[id] || 0) / 4)}</span></div>`).join('') : '<div class="muted small">Keine Belastung in den letzten 5 Wochen.</div>'}`);
}
function showLoadInfo() {
  openSheet(`<div class="sheet-head"><h2>Skills, Volumen und Belastung</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="prose">
    <p><b>Das Problem:</b> Leichte Skill-Sätze (z. B. kurze Front-Lever-Holds) bringen wenig Muskelreiz, belasten aber Sehnen und Gelenke trotzdem. Die passen sich deutlich langsamer an als Muskeln. Wer Gym und Skills einfach addiert, unterschätzt schnell die Gesamtlast, vor allem am Ellbogen.</p>
    <p><b>Darum zählt die App zwei Dinge getrennt:</b></p>
    <ul>
      <li><b>Muskelvolumen</b> (Wochenbalken): Max und Ideal zählen voll, leichte Sätze nur anteilig (gerade ${fmtNum(S.settings.easyWeight ?? 0.25)} Satz, einstellbar unter <b>Mehr</b>). Grund: Muskelwachstum ist umso größer, je näher ein Satz am Versagen endet.</li>
      <li><b>Sehnen- & Gelenkbelastung</b>: Hier zählt <b>jeder</b> Satz (leicht 0,5, ideal 1, max 1,25), multipliziert mit einem Faktor pro Übung und Gelenk. Gerade-Arm-Skills wie Planche, Front und Back Lever haben am Ellbogen einen höheren Faktor (bis 1,6), weil sie die Bizepssehne stark belasten. Gym und Calisthenics laufen dabei in dieselbe Rechnung.</li>
    </ul>
    <p><b>Die Warnung:</b> Die App vergleicht die letzten 7 Tage mit deinem Schnitt der 4 Wochen davor. Bis etwa +30 % ist das eine normale Steigerung. Ab +30 % wird es gelb, ab +50 % rot. Dann solltest du die Last nicht weiter erhöhen und z. B. Skill-Sätze kürzen oder Gym-Sätze für dasselbe Gelenk streichen. Während eines Trainings warnt die App oben, wenn ein Gelenk schon im roten Bereich ist.</p>
    <p class="small muted"><b>Ehrlich gesagt:</b> Die Faktoren sind Schätzungen. Die 7-Tage-zu-4-Wochen-Regel (Acute:Chronic Workload Ratio) stammt aus dem Teamsport und ist wissenschaftlich umstritten. Sie ist ein Frühwarnsystem für Sprünge in der Belastung, keine Garantie. Schmerz geht immer vor die App.</p>
    <p class="small"><b>Quellen</b><br>
    <a href="https://rke.abertay.ac.uk/en/publications/exploring-the-dose-response-relationship-between-estimated-resist/" target="_blank" rel="noopener">Robinson et al. 2024, Sports Med: Nähe zum Versagen und Muskelwachstum</a><br>
    <a href="https://www.frontiersin.org/articles/10.3389/fphys.2017.00987" target="_blank" rel="noopener">Mersmann et al. 2017, Front Physiol: Sehnen passen sich langsamer an als Muskeln</a><br>
    <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8138569" target="_blank" rel="noopener">Zouhal et al. 2021, Front Physiol: Acute:Chronic Workload Ratio und Kritik</a><br>
    <a href="https://gmb.io/steven-low/" target="_blank" rel="noopener">Steven Low (Overcoming Gravity): Sehnen langsam aufbauen, Volumen nur jedes zweite Training steigern</a></p></div>`);
}
function sideLabel(e, w, r) {
  if (e.type === 't') return `${fmtNum(r)} s`;
  if (e.type === 'bw') return w ? `+${fmtNum(w)}×${fmtNum(r)}` : `${fmtNum(r)} Wdh`;
  return `${fmtNum(w)}×${fmtNum(r)}`;
}
function setLabel(e, st, plain) {
  const sd = sides(st);
  const base = sd.length === 1 ? sideLabel(e, st.w, st.r) : `L ${sideLabel(e, st.w, st.r)} / R ${sideLabel(e, st.w2, st.r2)}`;
  return plain || !st.rir || st.rir === 'ideal' ? base : `${base} ${EFFORT[st.rir].icon}`;
}
function bestSet(sets) { return sets.reduce((a, s) => (setE1rm(s) || setMaxR(s)) > (setE1rm(a) || setMaxR(a)) ? s : a, sets[0]); }

/* ---------- Training ---------- */
function renderTrain() {
  if (S.active) return renderLogger();
  setTitle('Training');
  let h = `<button class="btn block big" data-a="start-empty">＋ Freies Training starten</button><div class="gap"></div>
    <button class="btn sec block" data-a="backlog">🕓 Vergangenes Training nachtragen</button><div class="gap"></div>`;
  const last = S.settings.lastExport || 0;
  if (S.sessions.length >= 3 && Date.now() - last > 14 * DAY)
    h += `<div class="card warn-card"><b>Backup fällig</b><div class="small muted">Deine Daten liegen nur auf diesem iPhone. Exportiere sie ab und zu in die Dateien-App oder iCloud.</div>
      <button class="btn sm" style="margin-top:8px" data-a="export">Jetzt sichern</button></div>`;
  h += `<div class="card"><h2>Meine Pläne</h2>`;
  if (!S.templates.length) h += `<div class="muted small">Noch keine Pläne. Lege unter <b>Pläne</b> welche an oder nimm Beispielpläne.</div>
    <button class="btn sec sm" style="margin-top:8px" data-a="sample-plans">Beispielpläne ansehen</button>`;
  for (const t of S.templates) h += `<div class="list-item"><div class="grow"><b>${esc(t.name)}</b>
      <div class="small muted clamp">${esc(t.items.map(i => ex(i.exId).name).join(', ')) || 'leer'}</div></div>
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
  return `<div class="list-item tap" data-a="show-session" data-id="${s.id}"><div class="grow"><b>${esc(s.name)}</b>
    <div class="small muted">${fmtDate(s.start, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })} · ${fmtDur(s.end - s.start)} · ${sessSetCount(s)} Sätze${sessVolume(s) ? ` · ${fmtNum(sessVolume(s))} kg` : ''}</div></div><span class="chev">›</span></div>`;
}

function newEntry(exId, sets = 3, reps = null, rest = null, uni = null) {
  return { exId, rest: rest ?? S.settings.defaultRest, targetReps: reps, uni: !!(uni || lastEntryUni(exId) || UNI.has(exId)), sets: Array.from({ length: sets }, () => ({ w: null, r: null, done: false })) };
}
function lastEntryUni(exId) { for (let i = S.sessions.length - 1; i >= 0; i--) { const en = S.sessions[i].entries.find(e => e.exId === exId); if (en) return !!en.uni; } return false; }
function startSession(tpl, pastStart, pastDur) {
  S.active = { id: uid(), name: tpl ? tpl.name : 'Freies Training', templateId: tpl?.id || null, start: pastStart || Date.now(),
    ...(pastStart ? { past: true, dur: pastDur || 60 } : {}),
    entries: tpl ? tpl.items.map(i => newEntry(i.exId, i.sets, i.reps, i.rest, i.uni)) : [] };
  save('active'); S.tab = 'train'; render(true); if (!pastStart) keepAwake();
  if (!tpl) openPicker(id => { S.active.entries.push(newEntry(id)); save('active'); render(); });
}

function renderLogger() {
  const a = S.active;
  const fixedTime = a.editOf || a.past;
  setTitle(a.editOf ? 'Bearbeiten' : a.past ? 'Nachtragen' : 'Training', fixedTime ? '' : `<span class="clock" id="clock"></span>`);
  let h = `<div class="card"><input type="text" class="title-input" data-f="sname" value="${esc(a.name)}" aria-label="Name">
    ${!fixedTime ? (() => { const w = loadWarnings(true).filter(x => x.v.ratio > 1.5); return w.length ? `<div class="load-warn" data-a="load-info">⚠️ <b>${w.map(x => JOINTS[x.j]).join(', ')}</b>: in den letzten 7 Tagen ${w.map(x => x.v.ratio === Infinity ? 'neu belastet' : '+' + Math.round((x.v.ratio - 1) * 100) + ' %').join(' / ')} gegenüber deinem Schnitt. Heute lieber nicht weiter steigern.</div>` : ''; })() : ''}
    ${fixedTime ? `<div class="row" style="margin-top:6px"><div class="grow"><label style="margin-top:0">Datum & Uhrzeit</label><input type="datetime-local" data-f="sstart" value="${toLocalInput(a.start)}" max="${toLocalInput(Date.now())}"></div>
      <div style="width:96px"><label style="margin-top:0">Dauer (min)</label><input type="text" inputmode="numeric" data-f="sdur" value="${a.dur ?? Math.round(((a.end || a.start) - a.start) / 60000)}"></div></div>` : ''}</div>`;
  a.entries.forEach((en, i) => {
    const e = ex(en.exId), last = lastEntryFor(en.exId, a.start), prev = last && last.sets;
    const isT = e.type === 't', uni = !!en.uni;
    const doneN = en.sets.filter(s => s.done).length;
    h += `<div class="card ex-card ${doneN === en.sets.length && doneN ? 'complete' : ''}"><div class="ex-head"><div class="grow"><h3>${esc(e.name)}</h3>
      <div class="small muted">Pause ${en.rest} s${en.targetReps ? ` · Ziel ${en.targetReps} ${isT ? 's' : 'Wdh'}` : ''}${uni ? ' · <span class="tag">pro Seite</span>' : ''}</div></div>
      <button class="iconbtn" data-a="entry-menu" data-i="${i}">⋯</button></div>
      ${last ? `<div class="last"><span>Letztes Mal · ${fmtDate(last.t, { day: '2-digit', month: '2-digit' })}</span><b>${prev.map(s => setLabel(e, s)).join('&nbsp;· ')}</b></div>` : `<div class="last none">Erstes Mal bei dieser Übung 🎉</div>`}
      <table class="sets"><tr><th>Satz</th><th>Vorher</th>${isT ? '' : `<th>${e.type === 'bw' ? '+kg' : 'kg'}</th>`}<th>${isT ? 'Sek.' : 'Wdh'}</th><th></th></tr>`;
    en.sets.forEach((st, j) => {
      const p = prev && (prev[j] || prev[prev.length - 1]);
      const pSides = p ? sides(p) : [];
      const rowsFor = uni ? [['w', 'r', 'L', 0], ['w2', 'r2', 'R', 1]] : [['w', 'r', '', 0]];
      rowsFor.forEach(([fw, fr, lbl, si], k) => {
        const ps = pSides[si] || pSides[0];
        const phW = ps ? inVal(ps[0]) : '', phR = ps ? inVal(ps[1]) : (en.targetReps || '');
        h += `<tr class="${st.done ? 'done' : ''} ${uni && k === 0 ? 'uni-top' : ''}">
          ${k === 0 ? `<td class="n" ${uni ? 'rowspan="2"' : ''}><span>${j + 1}</span></td>` : ''}
          <td class="prev">${lbl ? `<b class="side">${lbl}</b>` : ''}${ps ? sideLabel(e, ps[0], ps[1]) : '–'}</td>
          ${isT ? '' : `<td><input type="text" inputmode="decimal" data-f="${fw}" data-i="${i}" data-j="${j}" value="${inVal(st[fw])}" placeholder="${phW}"></td>`}
          <td><input type="text" inputmode="decimal" data-f="${fr}" data-i="${i}" data-j="${j}" value="${inVal(st[fr])}" placeholder="${phR}"></td>
          ${k === 0 ? `<td ${uni ? 'rowspan="2"' : ''}><button class="chk ${st.done ? 'eff-' + (st.rir || 'ideal') : ''} ${pendingEffort && pendingEffort.i === i && pendingEffort.j === j ? 'pending' : ''}" data-a="toggle-set" data-i="${i}" data-j="${j}">${st.done && st.rir && st.rir !== 'ideal' ? `<span class="eff-ico">${EFFORT[st.rir].icon}</span>` : '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'}</button></td>` : ''}</tr>`;
      });
      if (pendingEffort && pendingEffort.i === i && pendingEffort.j === j)
        h += `<tr class="effort-row"><td colspan="${isT ? 4 : 5}"><div class="effort-pick"><span class="small muted">Wie schwer war Satz ${j + 1}?</span><div class="effort-btns">
          ${Object.entries(EFFORT).map(([k, v]) => `<button class="eff eff-${v.cls}" data-a="set-effort" data-k="${k}"><b>${v.icon} ${v.label}</b><span>${v.sub}</span></button>`).join('')}</div></div></td></tr>`;
    });
    h += `</table><div class="row between"><button class="link" data-a="add-set" data-i="${i}">＋ Satz</button>
      <button class="link muted" data-a="del-set" data-i="${i}">− Satz</button></div></div>`;
  });
  h += `<button class="btn sec block" data-a="add-ex">＋ Übung hinzufügen</button><div class="gap"></div>
    <button class="btn good block big" data-a="finish">${a.editOf ? 'Änderungen speichern' : 'Training beenden'}</button><div class="gap"></div>
    <button class="btn danger block" data-a="discard">${a.editOf ? 'Bearbeiten abbrechen' : 'Training verwerfen'}</button>`;
  return h;
}

function toggleSet(i, j) {
  const en = S.active.entries[i], st = en.sets[j], e = ex(en.exId);
  if (st.done) { st.done = false; delete st.rir; pendingEffort = null; save('active'); render(); return; }
  if (pendingEffort && pendingEffort.i === i && pendingEffort.j === j) { pendingEffort = null; render(); return; }
  document.querySelectorAll(`input[data-i="${i}"][data-j="${j}"]`).forEach(inp => { if (inp.value === '' && inp.placeholder) st[inp.dataset.f] = num(inp.placeholder); });
  const fields = en.uni ? [['w', 'r'], ['w2', 'r2']] : [['w', 'r']];
  for (const [fw, fr] of fields) {
    if (e.type === 'w' && st[fw] == null) { toast('Bitte Gewicht eintragen'); return; }
    if (st[fr] == null) { toast(e.type === 't' ? 'Bitte Sekunden eintragen' : 'Bitte Wiederholungen eintragen'); return; }
  }
  if (!en.uni) { delete st.w2; delete st.r2; }
  pendingEffort = { i, j }; save('active'); render();
}
function chooseEffort(k) {
  if (!pendingEffort) return;
  const { i, j } = pendingEffort; pendingEffort = null;
  const en = S.active.entries[i], st = en.sets[j];
  st.done = true; st.rir = k; save('active'); render();
  if (navigator.vibrate) navigator.vibrate(15);
  const moreLeft = S.active.entries.some(x => x.sets.some(s => !s.done));
  if (moreLeft && en.rest > 0 && !S.active.past && !S.active.editOf) Timer.start(en.rest);
}

async function finishSession() {
  const a = clone(S.active);
  a.entries = a.entries.map(en => ({ exId: en.exId, rest: en.rest, uni: !!en.uni,
    sets: en.sets.filter(s => s.done).map(s => Object.assign(en.uni ? { w: s.w, r: s.r, w2: s.w2 ?? null, r2: s.r2 ?? null } : { w: s.w, r: s.r }, s.rir ? { rir: s.rir } : {})) })).filter(en => en.sets.length);
  if (!a.entries.length) {
    if (await confirmBox('Keine Sätze abgehakt. Training verwerfen?', 'Verwerfen', true)) discardSession(true);
    return;
  }
  if (a.editOf || a.past) a.end = a.start + Math.max(1, a.dur ?? Math.round(((a.end || a.start) - a.start) / 60000)) * 60000;
  else a.end = Date.now();
  const wasPast = a.past; delete a.past; delete a.dur;
  const prs = [];
  for (const en of a.entries) {
    const e = ex(en.exId);
    const score = st => e.type === 'w' ? setE1rm(st) : e.type === 'bw' ? (setMaxW(st) ? e1rm(setMaxW(st), setMaxR(st)) * 1000 : setMaxR(st)) : setMaxR(st);
    const best = Math.max(...en.sets.map(score));
    let prevBest = 0, had = false;
    for (const s of S.sessions) if (s.id !== (a.editOf || a.id) && s.start < a.start) for (const pe of s.entries) if (pe.exId === en.exId) for (const st of pe.sets) { had = true; prevBest = Math.max(prevBest, score(st)); }
    if (had && best > prevBest) {
      const b = en.sets.reduce((x, y) => score(y) > score(x) ? y : x);
      prs.push(e.type === 'w' ? `${e.name}: 1RM ≈ ${fmtNum(setE1rm(b))} kg` : `${e.name}: ${setLabel(e, b)}`);
    }
  }
  const editOf = a.editOf; delete a.editOf;
  if (editOf) { a.id = editOf; const idx = S.sessions.findIndex(s => s.id === editOf); if (idx >= 0) S.sessions[idx] = a; else S.sessions.push(a); }
  else S.sessions.push(a);
  S.sessions.sort((x, y) => x.start - y.start);
  S.active = null; pendingEffort = null; Timer.stop(); releaseAwake();
  await save('sessions', 'active');
  render(true); window.scrollTo(0, 0);
  if (prs.length) openSheet(`<div class="center"><div class="trophy">🏆</div><h2>Neuer Rekord!</h2></div>${prs.map(p => `<div class="chip good">${esc(p)}</div>`).join('')}
    <button class="btn block" style="margin-top:16px" onclick="closeSheet()">Stark!</button>`);
  else toast(editOf ? 'Gespeichert' : wasPast ? `Nachgetragen für ${fmtDate(a.start, { weekday: 'short', day: '2-digit', month: '2-digit' })} ✓` : `Training gespeichert 💪 ${sessSetCount(a)} Sätze`);
}
async function discardSession(force) {
  if (!force && !(await confirmBox(S.active.editOf ? 'Änderungen verwerfen?' : S.active.past ? 'Nachtrag verwerfen?' : 'Training wirklich verwerfen?', 'Verwerfen', true))) return;
  S.active = null; Timer.stop(); releaseAwake(); save('active'); render(true);
}

function entryMenu(i) {
  const en = S.active.entries[i];
  sheetCtx = { i, uni: !!en.uni };
  openSheet(`<div class="sheet-head"><h2>${esc(ex(en.exId).name)}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Satzpause (Sekunden)</label><input type="text" inputmode="numeric" id="em-rest" value="${en.rest}">
    <div class="row wrap" style="margin-top:6px">${[60, 90, 120, 180].map(s => `<button class="chip" onclick="document.getElementById('em-rest').value=${s}">${s} s</button>`).join('')}</div>
    <div class="list-item"><div class="grow">Pro Seite erfassen<div class="small muted">für einarmige oder einbeinige Übungen (links/rechts)</div></div>
      <button class="switch ${en.uni ? 'on' : ''}" data-a="em-uni"><i></i></button></div>
    <div class="row" style="margin-top:10px"><button class="btn sec grow" data-a="em-up">↑ Nach oben</button><button class="btn sec grow" data-a="em-down">↓ Nach unten</button></div>
    <button class="btn sec block" style="margin-top:10px" data-a="em-swap">Übung austauschen</button>
    <button class="btn danger block" style="margin-top:10px" data-a="em-del">Übung entfernen</button>
    <button class="btn block" style="margin-top:10px" data-a="em-save">Fertig</button>`);
}

/* ---------- Übungsauswahl ---------- */
function openPicker(cb, back) {
  sheetCtx = { pickCb: cb, back, filter: null, q: '' };
  openSheet(`<div class="sheet-head"><h2>Übung wählen</h2><button class="iconbtn" data-a="pick-close">✕</button></div>
    <input type="search" id="pick-q" placeholder="Suchen…">
    <div class="chips-scroll" id="pick-f"><button class="chip sel" data-a="pick-filter" data-m="">Alle</button><button class="chip" data-a="pick-filter" data-m="cali">🤸 Calisthenics</button>${Object.entries(MUSCLES).map(([k, v]) => `<button class="chip" data-a="pick-filter" data-m="${k}">${v}</button>`).join('')}</div>
    <div id="pick-list"></div>
    <button class="btn sec block" style="margin-top:10px" data-a="pick-new">＋ Eigene Übung anlegen</button>`);
  $('#pick-q').addEventListener('input', e => { sheetCtx.q = e.target.value.toLowerCase(); renderPickList(); });
  renderPickList();
}
function renderPickList() {
  const { q, filter } = sheetCtx;
  const list = S.exercises.filter(e => !e.hidden && (!q || e.name.toLowerCase().includes(q)) &&
    (!filter || (filter === 'cali' ? e.cali : (e.primary.includes(filter) || e.secondary.includes(filter)))))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const typ = { bw: 'Körpergewicht', t: 'Halten' };
  $('#pick-list').innerHTML = list.map(e => `<div class="list-item tap" data-a="pick" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b>
    <div class="small muted">${e.primary.map(m => MUSCLES[m]).join(', ')}${e.secondary.length ? ' · ' + e.secondary.map(m => MUSCLES[m]).join(', ') : ''}${typ[e.type] ? ` · <span class="tag">${typ[e.type]}</span>` : ''}${STRAIGHT_ARM.has(e.id) ? ' <span class="tag warn-tag">gerader Arm</span>' : ''}</div></div><span class="plus">＋</span></div>`).join('') || '<div class="empty">Nichts gefunden</div>';
}

/* ---------- Übung anlegen/bearbeiten ---------- */
function openExEditor(id, after) {
  const e = id ? clone(ex(id)) : { id: 'c_' + uid(), name: '', primary: [], secondary: [], type: 'w', cali: false };
  sheetCtx = { exEdit: e, after, isNew: !id };
  const chips = () => Object.entries(MUSCLES).map(([k, v]) => {
    const st = e.primary.includes(k) ? 'sel' : e.secondary.includes(k) ? 'warn' : '';
    return `<button class="chip ${st}" data-a="exm" data-m="${k}">${v}${st === 'sel' ? ' ●' : st === 'warn' ? ' ○' : ''}</button>`;
  }).join('');
  sheetCtx.drawChips = () => { $('#exm-chips').innerHTML = chips(); };
  const ro = e.builtin;
  openSheet(`<div class="sheet-head"><h2>${id ? (ro ? 'Übung' : 'Übung bearbeiten') : 'Neue Übung'}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    ${ro ? `<div class="small muted">Standard-Übung. Muskeln: ${e.primary.map(m => MUSCLES[m]).join(', ')}${e.secondary.length ? ' (sekundär: ' + e.secondary.map(m => MUSCLES[m]).join(', ') + ')' : ''}</div>
      <button class="btn sec block" style="margin-top:14px" data-a="exe-hide">${e.hidden ? 'Wieder einblenden' : 'In der Auswahl ausblenden'}</button>` : `
    <label>Name</label><input type="text" id="exe-name" value="${esc(e.name)}">
    <label>Art</label><select id="exe-type"><option value="w">Gewicht × Wiederholungen</option><option value="bw">Körpergewicht (+ Zusatzgewicht)</option><option value="t">Halten (Sekunden)</option></select>
    <div class="list-item"><div class="grow">Calisthenics-Übung</div><button class="switch ${e.cali ? 'on' : ''}" data-a="exe-cali"><i></i></button></div>
    <label>Muskeln (1× tippen = primär ●, 2× = sekundär ○, 3× = aus)</label><div id="exm-chips" class="row wrap">${chips()}</div>
    <button class="btn block" style="margin-top:16px" data-a="exe-save">Speichern</button>
    ${id ? '<button class="btn danger block" style="margin-top:10px" data-a="exe-del">Übung löschen</button>' : ''}`}`);
  if (!ro) $('#exe-type').value = e.type;
}

/* ---------- Pläne ---------- */
function renderPlans() {
  setTitle('Pläne', `<button class="btn sm" data-a="new-plan">＋ Neu</button>`);
  if (!S.templates.length) return `<div class="empty">Noch keine Trainingspläne.<br><br>
    <button class="btn" data-a="new-plan">Plan erstellen</button><br><br><button class="btn sec" data-a="sample-plans">Beispielpläne ansehen</button></div>`;
  return S.templates.map(t => `<div class="card"><div class="row between"><h3 class="grow" style="margin:0">${esc(t.name)}</h3>
      <button class="iconbtn del" data-a="quick-del-plan" data-id="${t.id}" aria-label="Plan löschen">${ICON.trash}</button></div>
    <div style="margin-top:8px">${t.items.map(i => { const e = ex(i.exId), l = lastEntryFor(i.exId);
      return `<div class="plan-line"><span class="muted">${i.sets}×${i.reps || '–'}${e.type === 't' ? ' s' : ''}</span><span class="grow">${esc(e.name)}${i.uni ? ' <span class="tag">pro Seite</span>' : ''}</span>${l ? `<span class="small muted">zuletzt ${setLabel(e, bestSet(l.sets))}</span>` : ''}</div>`; }).join('') || '<span class="muted small">Keine Übungen</span>'}</div>
    <div class="row" style="margin-top:12px"><button class="btn sec sm grow" data-a="edit-plan" data-id="${t.id}">Bearbeiten</button><button class="btn sm grow" data-a="start-tpl" data-id="${t.id}">Starten</button></div></div>`).join('')
    + `<button class="btn sec block" data-a="sample-plans">Beispielpläne (Gym & Calisthenics)</button>`;
}
let editTpl = null;
function openPlanEditor(id) {
  editTpl = id ? clone(S.templates.find(t => t.id === id)) : { id: uid(), name: '', items: [], isNew: true };
  drawPlanEditor();
}
function drawPlanEditor() {
  const t = editTpl;
  sheetCtx = { plan: true };
  openSheet(`<div class="sheet-head"><h2>${t.isNew ? 'Neuer Plan' : 'Plan bearbeiten'}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Name</label><input type="text" id="pl-name" value="${esc(t.name)}" placeholder="z. B. Push, Oberkörper A…">
    <div style="margin-top:12px">${t.items.map((it, i) => `<div class="card inner">
      <div class="row between"><b class="grow">${esc(ex(it.exId).name)}</b>
        <button class="iconbtn" data-a="pl-up" data-i="${i}">↑</button><button class="iconbtn" data-a="pl-down" data-i="${i}">↓</button><button class="iconbtn" data-a="pl-del" data-i="${i}">✕</button></div>
      <div class="row" style="margin-top:6px">
        <div class="grow"><label style="margin-top:0">Sätze</label><input type="text" inputmode="numeric" data-pl="sets" data-i="${i}" value="${it.sets}"></div>
        <div class="grow"><label style="margin-top:0">${ex(it.exId).type === 't' ? 'Sekunden' : 'Wdh'}</label><input type="text" inputmode="numeric" data-pl="reps" data-i="${i}" value="${it.reps ?? ''}"></div>
        <div class="grow"><label style="margin-top:0">Pause (s)</label><input type="text" inputmode="numeric" data-pl="rest" data-i="${i}" value="${it.rest}"></div>
      </div>
      <div class="row between" style="margin-top:8px"><span class="small muted">Pro Seite (einarmig/einbeinig)</span><button class="switch ${it.uni ? 'on' : ''}" data-a="pl-uni" data-i="${i}"><i></i></button></div></div>`).join('')}</div>
    <button class="btn sec block" data-a="pl-add">＋ Übung hinzufügen</button>
    <button class="btn block" style="margin-top:10px" data-a="pl-save">Plan speichern</button>
    ${t.isNew ? '' : '<button class="btn danger block" style="margin-top:10px" data-a="pl-remove">Plan löschen</button>'}`);
  $('#pl-name').addEventListener('input', e => { editTpl.name = e.target.value; });
}
function openSamplePlans() {
  const has = name => S.templates.some(t => t.name === name);
  const group = g => SAMPLE_PLANS.map((p, i) => [p, i]).filter(([p]) => p[1] === g).map(([[name, , items], i]) => `<div class="list-item"><div class="grow"><b>${esc(name)}</b>
      <div class="small muted clamp">${items.map(([id]) => ex(id).name).join(', ')}</div></div>
      ${has(name) ? '<span class="small muted">✓ da</span>' : `<button class="btn sm" data-a="add-sample" data-i="${i}">＋</button>`}</div>`).join('');
  openSheet(`<div class="sheet-head"><h2>Beispielpläne</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <h3>🏋️ Gym</h3>${group('Gym')}<h3 style="margin-top:16px">🤸 Calisthenics</h3>${group('Calisthenics')}
    <div class="small muted" style="margin-top:12px">Du kannst jeden Plan danach frei anpassen.</div>`);
}
function openBacklog() {
  if (S.active) { toast('Beende erst das laufende Training'); return; }
  const y = new Date(Date.now() - DAY); y.setHours(18, 0, 0, 0);
  openSheet(`<div class="sheet-head"><h2>Training nachtragen</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="small muted">Trag ein Training ein, das du schon gemacht hast. Der Pausentimer bleibt dabei aus.</div>
    <label>Wann war das Training?</label><input type="datetime-local" id="bl-date" value="${toLocalInput(y)}" max="${toLocalInput(Date.now())}">
    <div class="row wrap" style="margin-top:6px">${[1, 2, 3].map(d => `<button class="chip" data-a="bl-day" data-d="${d}">${d === 1 ? 'Gestern' : d === 2 ? 'Vorgestern' : 'Vor 3 Tagen'}</button>`).join('')}</div>
    <label>Dauer (Minuten)</label><input type="text" inputmode="numeric" id="bl-dur" value="60">
    <label>Plan</label><select id="bl-plan"><option value="">Freies Training</option>${S.templates.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select>
    <button class="btn block" style="margin-top:16px" data-a="backlog-go">Weiter zu den Übungen</button>`);
}
function addSample(i) {
  const [name, , items] = SAMPLE_PLANS[i];
  S.templates.push({ id: uid(), name, items: items.map(([exId, sets, reps, rest]) => ({ exId, sets, reps, rest: rest || 90, uni: UNI.has(exId) })) });
  save('templates'); render(); openSamplePlans(); toast(`„${name}“ hinzugefügt`);
}
function deletePlanNow(id) {
  const idx = S.templates.findIndex(t => t.id === id); if (idx < 0) return;
  const [removed] = S.templates.splice(idx, 1);
  save('templates'); render();
  toast(`„${removed.name}“ gelöscht`, 5000, { label: 'Rückgängig', fn: () => { S.templates.splice(Math.min(idx, S.templates.length), 0, removed); save('templates'); render(); } });
}

/* ---------- Woche ---------- */
function zone(n) {
  const { targetMin: lo, targetMax: hi } = S.settings;
  if (n <= 0) return { c: '#3a4150', k: 'none' };
  if (n < 4) return { c: '#ff6b6b', k: 'low' };
  if (n < lo) return { c: '#ffb547', k: 'mid' };
  if (n <= hi) return { c: '#34d399', k: 'ok' };
  return { c: '#60a5fa', k: 'high' };
}
function renderWeek() {
  const ws = weekStart(Date.now()) + S.weekOffset * 7 * DAY, we = ws + 7 * DAY;
  const sess = S.sessions.filter(s => s.start >= ws && s.start < we);
  const isCur = S.weekOffset === 0;
  const { targetMin: lo, targetMax: hi } = S.settings;
  setTitle('Woche', `<button class="iconbtn" data-a="science" aria-label="Info">ⓘ</button>`);
  const m = muscleSets(sess);
  let h = `<div class="row between" style="margin-bottom:12px"><button class="iconbtn" data-a="wk" data-d="-1">‹</button>
    <div style="text-align:center"><b>${isCur ? 'Diese Woche' : S.weekOffset === -1 ? 'Letzte Woche' : 'KW ' + isoWeek(ws)}</b><div class="small muted">${fmtDate(ws, { day: '2-digit', month: '2-digit' })} – ${fmtDate(we - DAY)}</div></div>
    <button class="iconbtn" data-a="wk" data-d="1" ${isCur ? 'disabled style="opacity:.3"' : ''}>›</button></div>`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  h += `<div class="card"><div class="days">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d, i) => {
    const ds = ws + i * DAY; const on = sess.some(s => s.start >= ds && s.start < ds + DAY);
    return `<div class="day ${on ? 'on' : ''} ${ds === today.getTime() ? 'today' : ''}">${d}<b>${new Date(ds).getDate()}</b></div>`; }).join('')}</div>
    <div class="stats" style="margin-top:12px"><div class="stat"><b>${sess.length}</b><span>${sess.length === 1 ? 'Training' : 'Trainings'}</span></div>
    <div class="stat"><b>${sess.reduce((a, s) => a + sessHardCount(s), 0)}</b><span>harte Sätze</span></div>
    <div class="stat"><b>${fmtNum(Math.round(sess.reduce((a, s) => a + sessVolume(s), 0) / 100) / 10)} t</b><span>Volumen</span></div></div></div>`;
  h += `<div class="card"><h2>Beanspruchte Muskeln</h2>${bodySvg(m)}
    <div class="legend"><span><i style="background:${zone(0).c}"></i>0</span><span><i style="background:${zone(1).c}"></i>&lt;4</span><span><i style="background:${zone(4).c}"></i>4–${lo - 1}</span><span><i style="background:${zone(lo).c}"></i>${lo}–${hi}</span><span><i style="background:${zone(hi + 1).c}"></i>&gt;${hi}</span></div></div>`;
  const none = Object.keys(MUSCLES).filter(k => m[k] === 0), low = Object.keys(MUSCLES).filter(k => m[k] > 0 && m[k] < 4), mid = Object.keys(MUSCLES).filter(k => m[k] >= 4 && m[k] < lo);
  h += `<div class="card"><h2>${isCur ? 'Was noch fehlt' : 'Was gefehlt hat'}</h2>`;
  if (!none.length && !low.length && !mid.length) h += `<div class="chip good">Alle Muskelgruppen im Zielbereich 👏</div>`;
  if (none.length) h += `<div class="small muted">Gar nicht trainiert</div>${none.map(k => `<span class="chip bad">${MUSCLES[k]}</span>`).join('')}`;
  if (low.length) h += `<div class="small muted" style="margin-top:8px">Kaum trainiert (unter 4 Sätzen)</div>${low.map(k => `<span class="chip bad">${MUSCLES[k]} · ${fmtNum(m[k])}</span>`).join('')}`;
  if (mid.length) h += `<div class="small muted" style="margin-top:8px">Unter dem Ziel von ${lo} Sätzen</div>${mid.map(k => `<span class="chip warn">${MUSCLES[k]} · ${fmtNum(m[k])}</span>`).join('')}`;
  h += `</div>`;
  const max = Math.max(hi * 1.3, ...Object.values(m));
  h += `<div class="card"><div class="row between"><h2 style="margin:0">Sätze pro Muskel</h2><button class="link small" data-a="science">Ziel ${lo}–${hi} ⓘ</button></div>
    <div class="small muted" style="margin:4px 0 8px">🔥 Max und 💪 Ideal zählen voll, 🌱 leichte Sätze ${fmtNum(S.settings.easyWeight ?? 0.25)}. Sekundär beanspruchte Muskeln zählen jeweils halb.${(() => { const ez = sess.reduce((a, s) => a + sessSetCount(s) - sessHardCount(s), 0); return ez ? ` Diese Woche: ${ez} leichte Sätze.` : ''; })()}</div>
    ${Object.entries(MUSCLES).map(([k, v]) => `<div class="bar-row"><span>${v}</span><div class="bar"><span class="band" style="left:${lo / max * 100}%;width:${(hi - lo) / max * 100}%"></span><div style="width:${Math.min(100, m[k] / max * 100)}%;background:${zone(m[k]).c}"></div></div><span style="text-align:right">${fmtNum(m[k])}</span></div>`).join('')}</div>`;
  if (isCur) h += renderLoadCard();
  h += `<div class="card"><h2>Trainings</h2>${sess.length ? sess.map(sessionRow).join('') : '<div class="muted small">Keine Trainings in dieser Woche.</div>'}</div>`;
  return h;
}
function showScience() {
  const { targetMin: lo, targetMax: hi } = S.settings;
  openSheet(`<div class="sheet-head"><h2>Wie viele Sätze pro Woche?</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="prose">
    <p><b>Kurz:</b> Für Muskelaufbau sind etwa <b>10–20 harte Sätze pro Muskelgruppe und Woche</b> ein guter Bereich. Schon <b>ab ca. 4 Sätzen</b> wächst ein Muskel messbar, und mehr Sätze bringen mehr, aber mit immer kleinerem Zusatznutzen.</p>
    <p><b>Was die Studien sagen</b></p>
    <ul>
      <li><b>Schoenfeld et al. 2017</b> (Meta-Analyse): Jeder zusätzliche Satz pro Woche brachte etwas mehr Muskelwachstum. Mit 10 oder mehr Sätzen pro Woche war der Zuwachs deutlich größer als mit weniger als 5.</li>
      <li><b>Baz-Valle et al. 2022</b> (systematischer Review): Empfehlen 12–20 Sätze pro Muskel und Woche als Standard für Trainierte. Über 20 Sätze brachte meist keinen klaren Zusatznutzen (Ausnahme: Trizeps).</li>
      <li><b>Pelland et al. 2024/25</b> (bislang größte Meta-Regression): Muskelwachstum steigt mit dem Volumen weiter, aber immer flacher. Für <b>Kraft</b> flacht die Kurve viel früher ab, schon wenige Sätze pro Woche bringen den Großteil. Indirekte Sätze (z. B. Trizeps beim Bankdrücken) zählen dort als halber Satz, genau wie in dieser App.</li>
    </ul>
    <p><b>Was das für dich heißt</b></p>
    <ul>
      <li><span class="dot" style="background:${zone(1).c}"></span>unter 4 Sätze: kaum Reiz</li>
      <li><span class="dot" style="background:${zone(4).c}"></span>4–${lo - 1}: wirkt, eher Erhalt oder langsamer Aufbau</li>
      <li><span class="dot" style="background:${zone(lo).c}"></span>${lo}–${hi}: guter Bereich für Aufbau</li>
      <li><span class="dot" style="background:${zone(hi + 1).c}"></span>über ${hi}: geht, aber Erholung im Blick behalten</li>
    </ul>
    <p class="small muted">Ein „harter Satz“ endet etwa 0–3 Wiederholungen vor dem Muskelversagen. Bei Verletzungen oder einer Sehnenentzündung lieber unten im Bereich bleiben und den betroffenen Bereich schonen. Den Zielbereich kannst du unter <b>Mehr</b> ändern.</p>
    <p class="small"><b>Quellen</b><br>
    <a href="https://researchgate.net/profile/Brad-Schoenfeld/publication/305455324_Dose-response_relationship_between_weekly_resistance_training_volume_and_increases_in_muscle_mass_A_systematic_review_and_meta-analysis/links/59dc0269458515e9ab4527d6/Dose-response-relationship-between-weekly-resistance-training-volume-and-increases-in-muscle-mass-A-systematic-review-and-meta-analysis.pdf" target="_blank" rel="noopener">Schoenfeld, Ogborn & Krieger 2017, J Sports Sci</a><br>
    <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8884877/" target="_blank" rel="noopener">Baz-Valle et al. 2022, J Hum Kinet</a><br>
    <a href="https://sportrxiv.org/index.php/server/preprint/view/460" target="_blank" rel="noopener">Pelland et al., Resistance Training Dose Response (Meta-Regression)</a></p></div>`);
}
function isoWeek(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const w1 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - w1) / DAY - 3 + (w1.getDay() + 6) % 7) / 7); }
function bodySvg(m) {
  const c = k => zone(m[k]).c;
  const base = 'rgba(255,255,255,.07)';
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
function metricsFor(e) {
  if (e.type === 'w') return { e1rm: ['Geschätztes 1RM', 'kg'], max: ['Max. Gewicht', 'kg'], vol: ['Volumen', 'kg'], reps: ['Max. Wdh', 'Wdh'] };
  if (e.type === 'bw') return { reps: ['Max. Wdh', 'Wdh'], total: ['Gesamt-Wdh', 'Wdh'], max: ['Zusatzgewicht', 'kg'] };
  return { reps: ['Längster Satz', 's'], total: ['Gesamtzeit', 's'] };
}
function exHistory(exId) {
  const out = [];
  for (const s of S.sessions) for (const en of s.entries) if (en.exId === exId && en.sets.length) {
    const sets = en.sets;
    out.push({ t: s.start, sid: s.id, sets,
      e1rm: Math.max(...sets.map(setE1rm)), max: Math.max(...sets.map(setMaxW)),
      vol: sets.reduce((a, x) => a + setVol(x), 0), reps: Math.max(...sets.map(setMaxR)), total: sets.reduce((a, x) => a + setSumR(x), 0) });
  }
  return out;
}
function renderBodyCard() {
  const b = S.body;
  let h = `<div class="card"><div class="row between"><h2 style="margin:0">Körpergewicht</h2><button class="btn sm" data-a="add-weight">＋ Eintragen</button></div>`;
  if (!b.length) return h + `<div class="small muted" style="margin-top:8px">Trag dein Gewicht regelmäßig ein, am besten morgens nüchtern. Dann siehst du hier den Verlauf.</div></div>`;
  const cur = b[b.length - 1];
  const ago = t => { let best = null; for (const x of b) if (x.t <= t) best = x; return best; };
  const p30 = ago(cur.t - 30 * DAY) || b[0];
  const avg7 = (() => { const xs = b.filter(x => x.t > cur.t - 7 * DAY); return xs.reduce((a, x) => a + x.kg, 0) / xs.length; })();
  const diff = cur.kg - p30.kg;
  h += `<div class="stats" style="margin-top:10px"><div class="stat"><b>${fmtNum(cur.kg)}</b><span>kg aktuell</span></div>
    <div class="stat"><b>${fmtNum(avg7)}</b><span>Ø 7 Tage</span></div>
    <div class="stat"><b style="color:${diff > 0 ? '#ffb547' : diff < 0 ? '#34d399' : 'inherit'}">${diff > 0 ? '+' : ''}${fmtNum(diff)}</b><span>kg seit ${fmtDate(p30.t, { day: '2-digit', month: '2-digit' })}</span></div></div>`;
  if (b.length > 1) h += `<div class="chart">${lineChart(b.slice(-90).map(x => ({ t: x.t, y: x.kg })), 'kg', '#a78bfa')}</div>`;
  h += `<button class="link small" data-a="weight-list">Alle Einträge (${b.length})</button></div>`;
  return h;
}
function openWeightSheet() {
  const last = S.body[S.body.length - 1];
  const today = new Date(); const iso = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  openSheet(`<div class="sheet-head"><h2>Gewicht eintragen</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Gewicht (kg)</label><input type="text" inputmode="decimal" id="bw-kg" class="big-input" value="${last ? inVal(last.kg) : ''}" placeholder="z. B. 78,5">
    <label>Datum</label><input type="date" id="bw-date" value="${iso}">
    <button class="btn block" style="margin-top:16px" data-a="save-weight">Speichern</button>`);
  setTimeout(() => { const i = $('#bw-kg'); i.focus(); i.select(); }, 250);
}
function openWeightList() {
  openSheet(`<div class="sheet-head"><h2>Gewichtsverlauf</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    ${S.body.slice().reverse().map(x => `<div class="list-item"><div class="grow">${fmtDate(x.t, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</div><b>${fmtNum(x.kg)} kg</b>
    <button class="iconbtn del" data-a="del-weight" data-id="${x.id}">${ICON.trash}</button></div>`).join('')}`);
}
function renderProgress() {
  setTitle('Fortschritt');
  let h = renderBodyCard();
  const cw = weekStart(Date.now());
  const weeks = Array.from({ length: 12 }, (_, i) => { const ws = cw - (11 - i) * 7 * DAY; return { label: fmtDate(ws, { day: '2-digit', month: '2-digit' }), y: S.sessions.filter(s => s.start >= ws && s.start < ws + 7 * DAY).length }; });
  h += `<div class="card"><div class="row between"><h2 style="margin:0">Trainings pro Woche</h2><span class="small muted">${S.sessions.length} gesamt</span></div><div class="chart">${barChart(weeks)}</div></div>`;
  const used = [...new Set(S.sessions.slice().reverse().flatMap(s => s.entries.map(e => e.exId)))];
  if (!used.length) return h + `<div class="empty">Sobald du Trainings gespeichert hast, siehst du hier deine Entwicklung pro Übung.</div>`;
  if (!S.progEx || !used.includes(S.progEx)) S.progEx = used[0];
  const e = ex(S.progEx), hist = exHistory(S.progEx), M = metricsFor(e);
  if (!M[S.progMetric]) S.progMetric = Object.keys(M)[0];
  const [, unit] = M[S.progMetric];
  h += `<div class="card"><h2>Übungen</h2><select data-f="progEx">${used.map(id => `<option value="${id}" ${id === S.progEx ? 'selected' : ''}>${esc(ex(id).name)}</option>`).join('')}</select>
    ${Object.keys(M).length > 1 ? `<div class="seg">${Object.entries(M).map(([k, [l]]) => `<button class="${k === S.progMetric ? 'on' : ''}" data-a="metric" data-m="${k}">${l}</button>`).join('')}</div>` : ''}
    <div class="chart">${lineChart(hist.map(p => ({ t: p.t, y: p[S.progMetric] })), unit)}</div>`;
  if (hist.length >= 2) {
    const first = hist[0][S.progMetric], last = hist[hist.length - 1][S.progMetric];
    const diff = last - first, pct = first ? Math.round(diff / first * 100) : 0;
    h += `<div class="small" style="margin-top:6px">Seit ${fmtDate(hist[0].t)}: <b style="color:${diff >= 0 ? 'var(--good)' : 'var(--bad)'}">${diff >= 0 ? '+' : ''}${fmtNum(diff)} ${unit} (${diff >= 0 ? '+' : ''}${pct} %)</b></div>`;
  }
  h += `</div>`;
  const best = k => hist.reduce((a, p) => p[k] > a[k] ? p : a, hist[0]);
  h += `<div class="card"><h2>Rekorde</h2><div class="stats">${Object.entries(M).slice(0, 3).map(([k, [l, u]]) => { const b = best(k); return `<div class="stat"><b>${fmtNum(b[k])}</b><span>${l}${u === 's' ? ' (s)' : ''}<br>${fmtDate(b.t)}</span></div>`; }).join('')}</div></div>`;
  h += `<div class="card"><h2>Verlauf</h2>${hist.slice(-15).reverse().map(p => `<div class="list-item tap" data-a="show-session" data-id="${p.sid}"><div class="grow"><div class="small muted">${fmtDate(p.t, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })}</div>
    <div class="small">${p.sets.map(s => setLabel(e, s)).join(' · ')}</div></div><span class="chev">›</span></div>`).join('')}</div>`;
  return h;
}
function lineChart(pts, unit, color = '#5b9bff') {
  if (!pts.length) return '<div class="muted small">Keine Daten</div>';
  const W = 340, H = 196, L = 40, R = 12, T = 20, B = 26;
  let min = Math.min(...pts.map(p => p.y)), max = Math.max(...pts.map(p => p.y));
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * .1; min = Math.max(0, min - pad); max += pad;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = t => pts.length === 1 ? (L + W - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R);
  const y = v => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const gid = 'g' + Math.random().toString(36).slice(2, 7);
  let g = `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>`;
  for (let i = 0; i <= 4; i++) { const v = min + (max - min) * i / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,.07)" stroke-width="1"/><text x="${L - 6}" y="${y(v) + 3}" fill="#9aa1b1" font-size="9" text-anchor="end">${fmtNum(v)}</text>`; }
  const line = pts.map(p => `${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const area = pts.length > 1 ? `<polygon points="${x(t0)},${H - B} ${line} ${x(t1)},${H - B}" fill="url(#${gid})"/>` : '';
  return `<svg viewBox="0 0 ${W} ${H}">${g}${area}<polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.length <= 40 ? pts.map(p => `<circle cx="${x(p.t)}" cy="${y(p.y)}" r="3.2" fill="${color}" stroke="#0b0d14" stroke-width="1.5"/>`).join('') : ''}
    <text x="${L}" y="${H - 8}" fill="#9aa1b1" font-size="9">${fmtDate(t0)}</text>
    ${pts.length > 1 ? `<text x="${W - R}" y="${H - 8}" fill="#9aa1b1" font-size="9" text-anchor="end">${fmtDate(t1)}</text>` : ''}
    <text x="${L - 6}" y="9" fill="#9aa1b1" font-size="8" text-anchor="end">${unit}</text></svg>`;
}
function barChart(vals) {
  const W = 340, H = 150, L = 22, B = 22, T = 10, max = Math.max(3, ...vals.map(v => v.y));
  const bw = (W - L) / vals.length;
  let g = `<defs><linearGradient id="bg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cb0ff"/><stop offset="1" stop-color="#4f7dff"/></linearGradient></defs>`;
  for (let i = 0; i <= max; i += Math.ceil(max / 3)) { const yy = T + (1 - i / max) * (H - T - B); g += `<line x1="${L}" x2="${W}" y1="${yy}" y2="${yy}" stroke="rgba(255,255,255,.07)"/><text x="${L - 5}" y="${yy + 3}" fill="#9aa1b1" font-size="9" text-anchor="end">${i}</text>`; }
  vals.forEach((v, i) => {
    const hh = v.y / max * (H - T - B), xx = L + i * bw + bw * .18;
    g += `<rect x="${xx}" y="${H - B - hh}" width="${bw * .64}" height="${hh}" rx="4" fill="${i === vals.length - 1 ? 'url(#bg1)' : 'rgba(124,176,255,.45)'}"/>`;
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
    ${s.entries.map(en => { const e = ex(en.exId); return `<div class="card inner"><b>${esc(e.name)}</b><div class="small" style="margin-top:4px">${en.sets.map((st, i) => `<span class="chip">${i + 1}. ${setLabel(e, st)}</span>`).join('')}</div></div>`; }).join('')}
    <div class="row"><button class="btn sec grow" data-a="edit-session">Bearbeiten</button><button class="btn danger grow" data-a="del-session">Löschen</button></div>`);
}

/* ---------- Mehr ---------- */
function renderMore() {
  setTitle('Mehr');
  const st = S.settings;
  const custom = S.exercises.filter(e => !e.builtin);
  return `<div class="card"><h2>Einstellungen</h2>
    <label>Zielbereich: Sätze pro Muskelgruppe und Woche</label>
    <div class="row"><input type="text" inputmode="numeric" data-f="set-targetMin" value="${st.targetMin}"><span class="muted">bis</span><input type="text" inputmode="numeric" data-f="set-targetMax" value="${st.targetMax}"></div>
    <button class="link small" data-a="science">Warum ${st.targetMin}–${st.targetMax}? Studienlage ansehen</button>
    <label>Leichte Sätze (🌱) zählen fürs Muskelvolumen als</label>
    <div class="seg">${[[0, 'nichts'], [0.25, '¼ Satz'], [0.5, '½ Satz']].map(([v, l]) => `<button class="${(st.easyWeight ?? 0.25) === v ? 'on' : ''}" data-a="easy-w" data-v="${v}">${l}</button>`).join('')}</div>
    <label>Standard-Satzpause (Sekunden)</label><input type="text" inputmode="numeric" data-f="set-defaultRest" value="${st.defaultRest}">
    <div class="list-item"><div class="grow">Ton am Ende der Pause</div><button class="switch ${st.sound ? 'on' : ''}" data-a="toggle-sound"><i></i></button></div>
    <div class="list-item"><div class="grow">Display während Training anlassen</div><button class="switch ${st.keepAwake !== false ? 'on' : ''}" data-a="toggle-awake"><i></i></button></div></div>
  <div class="card"><h2>Backup</h2>
    <div class="small muted">Deine Daten liegen nur auf diesem Gerät. Exportiere regelmäßig eine Sicherung (z. B. in iCloud Drive), damit nichts verloren geht.
    ${st.lastExport ? `<br>Letzte Sicherung: ${fmtDate(st.lastExport)}` : '<br>Noch keine Sicherung erstellt.'}</div>
    <div class="row" style="margin-top:10px"><button class="btn grow" data-a="export">Exportieren</button><button class="btn sec grow" data-a="import">Importieren</button></div>
    <input type="file" id="import-file" accept="application/json,.json" class="hidden"></div>
  <div class="card"><div class="row between"><h2 style="margin:0">Eigene Übungen</h2><button class="btn sm" data-a="new-ex">＋ Neu</button></div>
    ${custom.length ? custom.map(e => `<div class="list-item tap" data-a="edit-ex" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b><div class="small muted">${e.primary.map(m => MUSCLES[m]).join(', ')}</div></div><span class="chev">›</span></div>`).join('') : '<div class="small muted" style="margin-top:6px">Es gibt schon ' + S.exercises.length + ' Übungen (Gym und Calisthenics). Fehlt eine, lege sie hier an.</div>'}
    <button class="link" data-a="all-ex" style="margin-top:6px">Alle Übungen ansehen</button></div>
  <div class="card"><h2>Daten</h2><div class="small muted">${S.sessions.length} Trainings · ${S.templates.length} Pläne · ${S.body.length} Gewichtseinträge${S.sessions.length ? ` · seit ${fmtDate(S.sessions[0].start)}` : ''}</div>
    <button class="btn danger block" style="margin-top:10px" data-a="wipe">Alle Daten löschen</button></div>
  <div class="small muted" style="text-align:center">Workout · Version ${APP_VERSION}</div>`;
}
const APP_VERSION = '1.4.0';

async function exportData() {
  const data = { app: 'workout', version: 2, exportedAt: new Date().toISOString(), exercises: S.exercises.filter(e => !e.builtin || e.hidden), templates: S.templates, sessions: S.sessions, body: S.body, settings: S.settings };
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
    S.body = byId(S.body, d.body || []).sort((a, b) => a.t - b.t);
    if (d.settings) S.settings = Object.assign({}, S.settings, d.settings);
    rebuildEx(); await save('exercises', 'templates', 'sessions', 'body', 'settings'); render(); toast('Import abgeschlossen');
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
  if (['w', 'r', 'w2', 'r2'].includes(f)) { const { i, j } = e.target.dataset; S.active.entries[i].sets[j][f] = num(v); save('active'); }
  else if (f === 'sname') { S.active.name = v; save('active'); }
  else if (f === 'sdur') { const n = parseInt(v, 10); if (n > 0) { S.active.dur = n; save('active'); } }
  else if (f.startsWith('set-')) { const n = parseInt(v, 10); if (n > 0) { S.settings[f.slice(4)] = n; if (S.settings.targetMax < S.settings.targetMin) S.settings.targetMax = S.settings.targetMin; save('settings'); } }
});
document.addEventListener('change', e => {
  if (e.target.dataset.f === 'sstart' && e.target.value) { const t = new Date(e.target.value).getTime(); if (t && t <= Date.now()) { S.active.start = t; save('active'); render(); } else toast('Das Datum darf nicht in der Zukunft liegen'); }
  if (e.target.dataset.f === 'progEx') { S.progEx = e.target.value; render(); }
  if (e.target.id === 'import-file' && e.target.files[0]) { importData(e.target.files[0]); e.target.value = ''; }
  if (e.target.dataset.pl) { const it = editTpl.items[e.target.dataset.i], n = parseInt(e.target.value, 10); it[e.target.dataset.pl] = isNaN(n) ? (e.target.dataset.pl === 'reps' ? null : it[e.target.dataset.pl]) : n; }
});

const actions = {
  'start-empty': () => { if (S.active) { S.tab = 'train'; render(); return; } startSession(null); },
  'start-tpl': d => { if (S.active) { toast('Es läuft schon ein Training'); S.tab = 'train'; render(); return; } startSession(S.templates.find(t => t.id === d.id)); },
  'sample-plans': openSamplePlans,
  'backlog': openBacklog,
  'bl-day': d => { const x = new Date(Date.now() - +d.d * DAY); const cur = new Date($('#bl-date').value || x); x.setHours(cur.getHours() || 18, cur.getMinutes() || 0, 0, 0); $('#bl-date').value = toLocalInput(x); },
  'backlog-go': () => {
    const v = $('#bl-date').value; const t = v ? new Date(v).getTime() : NaN;
    if (!t || t > Date.now()) return toast('Bitte ein Datum in der Vergangenheit wählen');
    const dur = parseInt($('#bl-dur').value, 10) || 60, tid = $('#bl-plan').value;
    closeSheet(); startSession(tid ? S.templates.find(x => x.id === tid) : null, t, dur);
  },
  'add-sample': d => addSample(+d.i),
  'quick-del-plan': d => deletePlanNow(d.id),
  'toggle-set': d => toggleSet(+d.i, +d.j),
  'set-effort': d => chooseEffort(d.k),
  'add-set': d => { const en = S.active.entries[d.i]; en.sets.push({ w: null, r: null, done: false }); save('active'); render(); },
  'del-set': d => { const en = S.active.entries[d.i]; if (en.sets.length > 1) { en.sets.pop(); save('active'); render(); } },
  'add-ex': () => openPicker(id => { S.active.entries.push(newEntry(id)); save('active'); render(); setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 50); }),
  'finish': finishSession,
  'discard': () => discardSession(false),
  'entry-menu': d => entryMenu(+d.i),
  'em-uni': (d, el) => { sheetCtx.uni = !sheetCtx.uni; el.classList.toggle('on', sheetCtx.uni); },
  'em-save': () => { const en = S.active.entries[sheetCtx.i]; const n = parseInt($('#em-rest').value, 10); if (n >= 0) en.rest = n; en.uni = sheetCtx.uni; save('active'); closeSheet(); render(); },
  'em-up': () => { const i = sheetCtx.i, a = S.active.entries; if (i > 0) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; save('active'); } closeSheet(); render(); },
  'em-down': () => { const i = sheetCtx.i, a = S.active.entries; if (i < a.length - 1) { [a[i + 1], a[i]] = [a[i], a[i + 1]]; save('active'); } closeSheet(); render(); },
  'em-del': async () => { const i = sheetCtx.i; if (await confirmBox('Übung aus diesem Training entfernen?', 'Entfernen', true)) { S.active.entries.splice(i, 1); save('active'); render(); } },
  'em-swap': () => { const i = sheetCtx.i; openPicker(id => { const en = S.active.entries[i]; en.exId = id; en.uni = UNI.has(id); en.sets.forEach(s => { s.w = null; s.w2 = null; s.done = false; }); save('active'); render(); }); },
  'pick-filter': (d, el) => { sheetCtx.filter = d.m || null; document.querySelectorAll('#pick-f .chip').forEach(c => c.classList.toggle('sel', c === el)); renderPickList(); },
  'pick': d => { const cb = sheetCtx.pickCb; closeSheet(); cb(d.id); },
  'pick-close': () => { const back = sheetCtx.back; closeSheet(); if (back) back(); },
  'pick-new': () => { const cb = sheetCtx.pickCb; openExEditor(null, id => cb(id)); },
  'exm': d => { const e = sheetCtx.exEdit, k = d.m; if (e.primary.includes(k)) { e.primary = e.primary.filter(x => x !== k); e.secondary.push(k); } else if (e.secondary.includes(k)) e.secondary = e.secondary.filter(x => x !== k); else e.primary.push(k); sheetCtx.drawChips(); },
  'exe-cali': (d, el) => { const e = sheetCtx.exEdit; e.cali = !e.cali; el.classList.toggle('on', e.cali); },
  'exe-hide': () => { const e = ex(sheetCtx.exEdit.id); e.hidden = !e.hidden; save('exercises'); closeSheet(); render(); toast(e.hidden ? 'Ausgeblendet' : 'Wieder eingeblendet'); },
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
  'pl-add': () => openPicker(id => { editTpl.items.push({ exId: id, sets: 3, reps: ex(id).type === 't' ? 30 : 10, rest: S.settings.defaultRest, uni: UNI.has(id) }); drawPlanEditor(); }, drawPlanEditor),
  'pl-uni': (d, el) => { const it = editTpl.items[+d.i]; it.uni = !it.uni; el.classList.toggle('on', it.uni); },
  'pl-del': d => { editTpl.items.splice(+d.i, 1); drawPlanEditor(); },
  'pl-up': d => { const i = +d.i, a = editTpl.items; if (i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]]; drawPlanEditor(); },
  'pl-down': d => { const i = +d.i, a = editTpl.items; if (i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]]; drawPlanEditor(); },
  'pl-save': () => {
    const t = editTpl; t.name = t.name.trim(); if (!t.name) return toast('Bitte einen Namen eingeben');
    const isNew = t.isNew; delete t.isNew;
    if (isNew) S.templates.push(t); else S.templates[S.templates.findIndex(x => x.id === t.id)] = t;
    save('templates'); closeSheet(); render(); toast('Plan gespeichert');
  },
  'pl-remove': () => { const id = editTpl.id; closeSheet(); deletePlanNow(id); },
  'wk': d => { S.weekOffset = Math.min(0, S.weekOffset + +d.d); render(true); },
  'science': showScience,
  'load-info': showLoadInfo,
  'load-detail': d => showLoadDetail(d.j),
  'easy-w': d => { S.settings.easyWeight = +d.v; save('settings'); render(); },
  'metric': d => { S.progMetric = d.m; render(); },
  'show-session': d => showSession(d.id),
  'add-weight': openWeightSheet,
  'save-weight': () => {
    const kg = num($('#bw-kg').value); if (!kg || kg < 20 || kg > 400) return toast('Bitte ein gültiges Gewicht eingeben');
    const dv = $('#bw-date').value; const d = dv ? new Date(dv + 'T08:00') : new Date();
    const isToday = new Date().toDateString() === d.toDateString();
    const t = isToday ? Date.now() : d.getTime();
    const same = S.body.findIndex(x => new Date(x.t).toDateString() === d.toDateString());
    if (same >= 0) S.body[same] = { ...S.body[same], kg, t }; else S.body.push({ id: uid(), t, kg });
    S.body.sort((a, b) => a.t - b.t); save('body'); closeSheet(); render(); toast(`${fmtNum(kg)} kg gespeichert`);
  },
  'weight-list': openWeightList,
  'del-weight': d => { const idx = S.body.findIndex(x => x.id === d.id); const [r] = S.body.splice(idx, 1); save('body'); render(); openWeightList(); toast('Eintrag gelöscht', 4000, { label: 'Rückgängig', fn: () => { S.body.push(r); S.body.sort((a, b) => a.t - b.t); save('body'); render(); } }); },
  'edit-session': () => {
    if (S.active) { closeSheet(); toast('Beende erst das laufende Training'); return; }
    const s = clone(S.sessions.find(x => x.id === sheetCtx.sid));
    S.active = Object.assign(s, { editOf: s.id, entries: s.entries.map(en => ({ ...en, sets: en.sets.map(st => ({ ...st, done: true })) })) });
    save('active'); closeSheet(); S.tab = 'train'; render(true); window.scrollTo(0, 0);
  },
  'del-session': async () => { const id = sheetCtx.sid; if (await confirmBox('Dieses Training endgültig löschen?', 'Löschen', true)) { S.sessions = S.sessions.filter(s => s.id !== id); save('sessions'); render(); toast('Gelöscht'); } },
  'export': exportData,
  'import': () => $('#import-file').click(),
  'toggle-sound': () => { S.settings.sound = !S.settings.sound; save('settings'); render(); if (S.settings.sound) { unlockAudio(); beep(); } },
  'toggle-awake': () => { S.settings.keepAwake = S.settings.keepAwake === false; save('settings'); render(); },
  'wipe': async () => {
    if (!(await confirmBox('Wirklich ALLE Trainings, Pläne, Gewichtseinträge und Einstellungen löschen? Das kann nicht rückgängig gemacht werden.', 'Alles löschen', true))) return;
    S.sessions = []; S.templates = []; S.body = []; S.active = null; S.exercises = clone(DEFAULT_EXERCISES); S.settings = Object.assign({}, DEFAULT_SETTINGS);
    rebuildEx(); await save('sessions', 'templates', 'body', 'active', 'exercises', 'settings'); render(); toast('Alle Daten gelöscht');
  },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const fn = actions[el.dataset.a]; if (fn) fn(el.dataset, el);
});

/* ---------- Start ---------- */
load().then(() => {
  render(true); Timer.restore(); if (S.active) keepAwake();
}).catch(err => { $('#view').innerHTML = `<div class="empty">Fehler beim Laden der Daten: ${esc(err.message)}</div>`; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
