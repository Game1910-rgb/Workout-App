'use strict';
/* ---------- Helfer ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clone = o => JSON.parse(JSON.stringify(o));
const num = v => { if (v === null || v === undefined || v === '') return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
const fmtNum = n => n == null ? '' : (Math.round(n * 10) / 10).toLocaleString('en-GB');
const inVal = n => n == null ? '' : String(n);
const DAY = 86400000;
const fmtDate = (t, o = { day: '2-digit', month: '2-digit', year: '2-digit' }) => new Date(t).toLocaleDateString('en-GB', o);
const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const toLocalInput = t => { const d = new Date(t); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const e1rm = (w, r) => (!w || !r) ? 0 : (r === 1 ? w : w * (1 + r / 30));

// Satz-Intensität (Reps in Reserve). Alte Sätze ohne Angabe zählen wie "ideal".
const EFFORT = {
  max: { label: 'Max', sub: '0 left', icon: '🔥', cls: 'max' },
  ideal: { label: 'Solid', sub: '1–3 left', icon: '💪', cls: 'ideal' },
  easy: { label: 'Easy', sub: 'skill/technique', icon: '🌱', cls: 'easy' },
};
const isHard = st => st.rir !== 'easy';
// Gewicht eines Satzes fürs Muskelvolumen (leichte Sätze zählen anteilig, Einstellung unter "Mehr")
const volW = st => st.rir === 'easy' ? (S.settings.easyWeight ?? 0.25) : 1;
// Gewicht eines Satzes für die Sehnen-/Gelenkbelastung: jeder Satz belastet, Max-Sätze etwas mehr
const loadW = st => st.rir === 'easy' ? 0.5 : st.rir === 'max' ? 1.25 : 1;
// Hilfe pro Satz beim einarmigen Handstand, von wenig nach viel Unterstützung
const ASSIST = { free: 'Free', f1: '1 finger', f2: '2 fingers', f3: '3 fingers', f4: '4 fingers', f5: '5 fingers', wall: 'Wall' };
const assistRank = st => { const i = Object.keys(ASSIST).indexOf(st.assist); return i < 0 ? 99 : i; };
const SIDE = { L: 'Left', R: 'Right' };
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

const S = { exercises: [], templates: [], sessions: [], body: [], settings: {}, active: null, tab: 'train', weekOffset: 0, progEx: null, progMetric: 'e1rm', progSide: 'R', progAssist: '' };
const save = (...keys) => Promise.all(keys.map(k => DB.set(k, k === 'active' && !S.active ? null : clone(S[k])))).catch(e => toast('Saving failed: ' + e.message));
let exMap = new Map();
const rebuildEx = () => { exMap = new Map(S.exercises.map(e => [e.id, e])); };
const ex = id => exMap.get(id) || { id, name: 'Unknown exercise', primary: [], secondary: [], type: 'w' };

// Bis v1.5 gab es nur "schultern". Eigene Übungen (auch aus alten Backups) auf vordere/seitliche/hintere Schulter umstellen.
function splitShoulders(e) {
  const inP = e.primary.includes('schultern'), inS = e.secondary.includes('schultern');
  if (!inP && !inS) return;
  const main = /lateral|side|seit/i.test(e.name) ? 'schulter_seite'
    : /rear|reverse|face ?pull|\brows?\b|hinter|ruder/i.test(e.name) || (!inP && e.primary.some(m => m === 'lat' || m === 'oberer_ruecken')) ? 'schulter_hinten' : 'schulter_vorn';
  e.primary = e.primary.flatMap(m => m === 'schultern' ? [main] : [m]);
  e.secondary = e.secondary.flatMap(m => m === 'schultern' ? [main] : [m]);
  if (inP && main === 'schulter_vorn') e.secondary.push('schulter_seite');
}
// Eingebaute Übungen auf den Stand von data.js bringen, eigene Übungen migrieren
const isOah = e => !e.builtin && /one.?arm(ed)?\s+handstand|handstand.*one.?arm|einarm\w*\s+handstand|\boah\b/i.test(e.name);
function syncExercises() {
  // Selbst angelegter One Arm Handstand: behält seinen Verlauf und bekommt getrennte Seiten und Assistenz (abschaltbar).
  // Die eingebaute Übung erscheint nur, wenn es keine eigene gibt oder sie schon benutzt wird.
  const own = S.exercises.filter(isOah), usesOah = o => listOf(o).some(x => x.exId === OAH_ID);
  own.forEach(e => { if (e.split === undefined) { e.split = true; e.assist = true; } });
  const skipOah = own.some(e => !e.hidden) && ![...S.sessions, ...S.templates, ...(S.active ? [S.active] : [])].some(usesOah);
  if (skipOah) S.exercises = S.exercises.filter(e => e.id !== OAH_ID);
  for (const d of DEFAULT_EXERCISES) {
    if (skipOah && d.id === OAH_ID) continue;
    const i = S.exercises.findIndex(e => e.id === d.id);
    if (i < 0) S.exercises.push(clone(d));
    else if (S.exercises[i].builtin) S.exercises[i] = Object.assign(clone(d), { hidden: S.exercises[i].hidden });
  }
  S.exercises.forEach(splitShoulders);
}

async function load() {
  await DB.open();
  S.exercises = (await DB.get('exercises')) || [];
  S.templates = (await DB.get('templates')) || [];
  S.sessions = (await DB.get('sessions')) || [];
  S.body = (await DB.get('body')) || [];
  S.settings = Object.assign({}, DEFAULT_SETTINGS, (await DB.get('settings')) || {});
  S.active = (await DB.get('active')) || null;
  syncExercises();
  // Migration v1.5: deutsche Beispielplan-Namen auf Englisch umstellen (Daten bleiben unverändert)
  if (!S.settings.migratedEn) {
    S.templates.forEach(t => { if (PLAN_RENAME[t.name]) t.name = PLAN_RENAME[t.name]; });
    S.sessions.forEach(x => { if (PLAN_RENAME[x.name]) x.name = PLAN_RENAME[x.name]; });
    if (S.active && PLAN_RENAME[S.active.name]) S.active.name = PLAN_RENAME[S.active.name];
    S.settings.migratedEn = true;
    await DB.set('templates', clone(S.templates)); await DB.set('sessions', clone(S.sessions)); await DB.set('settings', clone(S.settings));
    if (S.active) await DB.set('active', clone(S.active));
  }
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
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') leaveSheet(); });
// Unterseite (Auswahl, Block, Supersatz) verlassen: zurück zur vorherigen Ansicht, falls es eine gibt
function leaveSheet() { const back = sheetCtx.back; closeSheet(); if (typeof back === 'function') back(); }

function confirmBox(text, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    openSheet(`<h2>${esc(text)}</h2><div class="row" style="margin-top:16px">
      <button class="btn sec grow" id="cf-no">Cancel</button>
      <button class="btn ${danger ? 'danger' : ''} grow" id="cf-yes">${esc(okLabel)}</button></div>`);
    $('#cf-no').onclick = () => { closeSheet(); res(false); };
    $('#cf-yes').onclick = () => { closeSheet(); res(true); };
  });
}

// Notizfeld wächst mit dem Text mit
function fitNote(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; }

function render(animate) {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  const v = { train: renderTrain, plans: renderPlans, week: renderWeek, progress: renderProgress, more: renderMore }[S.tab];
  const view = $('#view');
  view.innerHTML = v();
  view.querySelectorAll('textarea.note').forEach(fitNote);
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

// Getrennte Seiten (en.split): jeder Satz gehört zu einer Seite, {side: 'L'|'R', w, r, assist?, note?}.
// Ältere Sätze mit beiden Seiten werden dafür in zwei einzelne zerlegt.
const splitSets = sets => sets.flatMap(st => {
  if (st.side || (st.w2 == null && st.r2 == null)) return [st];
  const { w, r, w2, r2, ...rest } = st;
  return [{ ...rest, side: 'L', w, r }, { ...rest, side: 'R', w: w2, r: r2 }];
});
const sideSets = (sets, side) => splitSets(sets).filter(st => !st.side || st.side === side);
// Ohne eigene Angabe bekommt links halb so viele Sätze wie rechts
const splitCounts = it => ({ L: it.setsL ?? Math.ceil(it.sets / 2), R: it.setsR ?? it.sets });

function lastEntryFor(exId, beforeTime = Infinity) {
  for (let i = S.sessions.length - 1; i >= 0; i--) {
    const s = S.sessions[i];
    if (s.start >= beforeTime) continue;
    const en = s.entries.find(e => e.exId === exId);
    if (en && en.sets.length) return { t: s.start, sets: en.sets, note: en.note };
  }
  return null;
}
function weekStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.getTime(); }
function muscleSets(sessions) {
  const m = {}; Object.keys(MUSCLES).forEach(k => m[k] = 0);
  for (const s of sessions) for (const en of s.entries) {
    const e = ex(en.exId), n = en.sets.reduce((a, st) => a + volW(st) * (st.side ? 0.5 : 1), 0); // ein Satz auf nur einer Seite = halber Satz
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
    // getrennte Seiten: das Gelenk der stärker belasteten Seite zählt
    const sum = side => sets.reduce((a, st) => a + (st.side && st.side !== side ? 0 : loadW(st)), 0), w = Math.max(sum('L'), sum('R'));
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
  if (r === Infinity) return { c: '#ff6b6b', t: 'new' };
  if (r < 0.8) return { c: '#60a5fa', t: 'less' };
  if (r <= 1.3) return { c: '#34d399', t: 'normal' };
  if (r <= 1.5) return { c: '#ffb547', t: 'much more' };
  return { c: '#ff6b6b', t: 'spike' };
}
function loadWarnings(includeActive) {
  const st = jointStatus(includeActive); if (!st.enoughData) return [];
  return Object.entries(st.joints).filter(([, v]) => v.ratio > 1.3 && v.acute >= 4).map(([j, v]) => ({ j, v }));
}
function renderLoadCard() {
  const st = jointStatus(false);
  let h = `<div class="card"><div class="row between"><h2 style="margin:0">Tendon & joint load</h2><button class="link small" data-a="load-info">How? ⓘ</button></div>
    <div class="small muted" style="margin:4px 0 8px">Last 7 days compared with your average of the 4 weeks before. Every set counts, including easy skill sets, gym and calisthenics combined.</div>`;
  if (!st.enoughData) return h + `<div class="small muted">Not enough history yet. After about 2 weeks of training you'll see here whether the load on a joint spikes.</div></div>`;
  h += Object.entries(JOINTS).map(([j, name]) => {
    const v = st.joints[j], z = loadZone(v.ratio);
    const pct = v.ratio === Infinity ? 'new' : `${v.ratio >= 1 ? '+' : ''}${Math.round((v.ratio - 1) * 100)}%`;
    const w = v.ratio === Infinity ? 100 : Math.min(100, v.ratio / 2 * 100);
    return `<div class="bar-row load-row tap" data-a="load-detail" data-j="${j}"><span>${name}</span><div class="bar"><span class="band" style="left:40%;width:25%"></span><div style="width:${w}%;background:${z.c}"></div></div><span style="text-align:right;font-size:12.5px;color:${z.c}">${v.acute || v.chronic ? pct : '–'}</span></div>`;
  }).join('');
  h += `<div class="legend"><span><i style="background:#60a5fa"></i>less</span><span><i style="background:#34d399"></i>normal (up to +30%)</span><span><i style="background:#ffb547"></i>+30–50%</span><span><i style="background:#ff6b6b"></i>over +50%</span></div></div>`;
  return h;
}
function showLoadDetail(j) {
  const now = Date.now(), byA = {}, byC = {};
  jointLoad(S.sessions, now - 7 * DAY, now + 1, byA);
  jointLoad(S.sessions, now - 35 * DAY, now - 7 * DAY, byC);
  const a = byA[j] || {}, c = byC[j] || {};
  const ids = [...new Set([...Object.keys(a), ...Object.keys(c)])].sort((x, y) => (a[y] || 0) - (a[x] || 0));
  openSheet(`<div class="sheet-head"><h2>${JOINTS[j]}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="small muted" style="margin-bottom:8px">Load points per exercise: last 7 days vs. weekly average of the 4 weeks before.</div>
    ${ids.length ? ids.map(id => `<div class="list-item"><div class="grow">${esc(ex(id).name)}${STRAIGHT_ARM.has(id) ? ' <span class="tag">straight arm</span>' : ''}</div><b>${fmtNum(a[id] || 0)}</b><span class="small muted" style="width:70px;text-align:right">Ø ${fmtNum((c[id] || 0) / 4)}</span></div>`).join('') : '<div class="muted small">No load in the last 5 weeks.</div>'}`);
}
function showLoadInfo() {
  openSheet(`<div class="sheet-head"><h2>Skills, volume and load</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="prose">
    <p><b>The problem:</b> Easy skill sets (e.g. short front lever holds) give little muscle stimulus, but they still load tendons and joints. Those adapt much more slowly than muscle. If you simply stack gym work and skills, it's easy to underestimate the total load, especially on the elbows.</p>
    <p><b>That's why the app tracks two things separately:</b></p>
    <ul>
      <li><b>Muscle volume</b> (weekly bars): Max and Solid count fully, easy sets only partly (currently ${fmtNum(S.settings.easyWeight ?? 0.25)} set, adjustable under <b>More</b>). Reason: muscle growth is larger the closer a set ends to failure.</li>
      <li><b>Tendon & joint load</b>: here <b>every</b> set counts (easy 0.5, solid 1, max 1.25), multiplied by a factor per exercise and joint. Straight-arm skills like planche, front and back lever have a higher factor at the elbow (up to 1.6) because they load the biceps tendon heavily. Gym and calisthenics go into the same calculation.</li>
    </ul>
    <p><b>The warning:</b> The app compares the last 7 days with your average of the 4 weeks before. Up to about +30% is a normal progression. From +30% it turns yellow, from +50% red. Then don't add more load; for example shorten skill sets or drop gym sets for the same joint. During a workout the app shows a warning at the top if a joint is already in the red.</p>
    <p class="small muted"><b>To be honest:</b> the factors are estimates. The 7-day vs. 4-week rule (acute:chronic workload ratio) comes from team sports and is scientifically debated. It's an early warning for load spikes, not a guarantee. Pain always beats the app.</p>
    <p class="small"><b>Sources</b><br>
    <a href="https://rke.abertay.ac.uk/en/publications/exploring-the-dose-response-relationship-between-estimated-resist/" target="_blank" rel="noopener">Robinson et al. 2024, Sports Med: proximity to failure and muscle growth</a><br>
    <a href="https://www.frontiersin.org/articles/10.3389/fphys.2017.00987" target="_blank" rel="noopener">Mersmann et al. 2017, Front Physiol: tendons adapt more slowly than muscle</a><br>
    <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8138569" target="_blank" rel="noopener">Zouhal et al. 2021, Front Physiol: acute:chronic workload ratio and its critique</a><br>
    <a href="https://gmb.io/steven-low/" target="_blank" rel="noopener">Steven Low (Overcoming Gravity): build tendons slowly, increase volume only every other session</a></p></div>`);
}
function sideLabel(e, w, r) {
  if (e.type === 't') return `${fmtNum(r)} s`;
  if (e.type === 'bw') return w ? `+${fmtNum(w)}×${fmtNum(r)}` : `${fmtNum(r)} reps`;
  return `${fmtNum(w)}×${fmtNum(r)}`;
}
function setLabel(e, st, plain) {
  const sd = sides(st);
  const base = sd.length === 1 ? `${st.side ? st.side + ' ' : ''}${sideLabel(e, st.w, st.r)}${ASSIST[st.assist] ? ` (${ASSIST[st.assist]})` : ''}` : `L ${sideLabel(e, st.w, st.r)} / R ${sideLabel(e, st.w2, st.r2)}`;
  return plain || !st.rir || st.rir === 'ideal' ? base : `${base} ${EFFORT[st.rir].icon}`;
}
function bestSet(sets) {
  if (sets.some(s => s.assist)) { const top = Math.min(...sets.map(assistRank)); sets = sets.filter(s => assistRank(s) === top); }
  return sets.reduce((a, s) => (setE1rm(s) || setMaxR(s)) > (setE1rm(a) || setMaxR(a)) ? s : a, sets[0]);
}

/* ---------- Blöcke und Supersätze ---------- */
// Routinen (items) und Trainings (entries) nutzen dasselbe Modell: eine flache Liste, in der jede Übung
// optional `block` (ID aus o.blocks) und `ss` (Supersatz-ID) trägt. normGroups hält Gruppen zusammenhängend.
const BLOCK_COLORS = ['#ff4757', '#5b9bff', '#ffb547', '#34d399', '#a78bfa', '#f472b6'];
const listOf = o => o.items || o.entries;
const ssMembers = (o, i) => { const l = listOf(o), g = l[i].ss; return g ? l.filter(x => x.ss === g) : [l[i]]; };
function normGroups(o) {
  const l = listOf(o), ids = new Set((o.blocks = o.blocks || []).map(b => b.id));
  l.forEach(x => { if (x.block && !ids.has(x.block)) delete x.block; });
  const gather = (arr, same) => { const out = [], seen = new Set(); arr.forEach(x => { if (seen.has(x)) return; arr.filter(y => y === x || same(x, y)).forEach(y => { if (!seen.has(y)) { seen.add(y); out.push(y); } }); }); return out; };
  let out = gather(l, (x, y) => x.block && x.block === y.block);
  out = gather(out, (x, y) => x.ss && x.ss === y.ss && x.block === y.block);
  // Supersatz braucht mindestens zwei direkt benachbarte Übungen
  const lone = out.filter((x, i) => x.ss && ![out[i - 1], out[i + 1]].some(y => y && y.ss === x.ss && y.block === x.block));
  lone.forEach(x => delete x.ss);
  l.splice(0, l.length, ...out);
}
// Liste in Abschnitte (Block oder ohne Block) und Einheiten (einzelne Übung oder Supersatz) zerlegen
function segments(o) {
  const segs = [], blocks = o.blocks || [];
  let n = 0, letter = 0;
  listOf(o).forEach((x, i) => {
    let sg = segs[segs.length - 1];
    if (!sg || (sg.block?.id || null) !== (x.block || null)) segs.push(sg = { block: blocks.find(b => b.id === x.block) || null, units: [] });
    const u = sg.units[sg.units.length - 1];
    if (x.ss && u && u.ss === x.ss) u.idx.push(i); else sg.units.push({ ss: x.ss || null, idx: [i], letter: x.ss ? String.fromCharCode(65 + letter++ % 26) : '' });
  });
  blocks.forEach(b => { if (!segs.some(sg => sg.block === b)) segs.push({ block: b, units: [] }); });
  segs.forEach(sg => { if (sg.block) sg.no = ++n; });
  return segs;
}
const unitsOf = o => segments(o).flatMap(sg => sg.units.map(u => ({ ...u, block: sg.block })));
const unitAt = (o, i) => unitsOf(o).find(u => u.idx.includes(i));
const blockTitle = sg => sg.block.name || `Block ${sg.no}`;
// Einträge an den Positionen idx herausnehmen und vor/hinter der Einheit bei `at` wieder einsetzen
function jump(o, idx, at, dir) {
  const l = listOf(o), moved = idx.map(k => l[k]), target = unitAt(o, at).idx.map(k => l[k]);
  const rest = l.filter(x => !moved.includes(x));
  rest.splice(dir < 0 ? rest.indexOf(target[0]) : rest.indexOf(target[target.length - 1]) + 1, 0, ...moved);
  l.splice(0, l.length, ...rest);
}
function moveUnit(o, i, dir) {
  const l = listOf(o), { idx } = unitAt(o, i), xs = idx.map(k => l[k]), b = xs[0].block;
  if (b && l.every(x => x.block !== b || xs.includes(x))) return moveBlock(o, b, dir);
  const at = dir < 0 ? idx[0] - 1 : idx[idx.length - 1] + 1, nb = l[at];
  if (nb && nb.block === b) jump(o, idx, at, dir);
  else xs.forEach(x => { if (nb && nb.block) x.block = nb.block; else delete x.block; }); // über die Blockgrenze: Platz bleibt, Block wechselt
  normGroups(o);
}
function moveItem(o, i, dir) {
  const l = listOf(o), x = l[i], nb = l[i + dir];
  if (!x.ss) return moveUnit(o, i, dir);
  if (nb && nb.ss === x.ss) { l[i] = nb; l[i + dir] = x; } else delete x.ss; // am Rand: Supersatz verlassen
  normGroups(o);
}
function moveBlock(o, id, dir) {
  const l = listOf(o), idx = l.map((x, k) => k).filter(k => l[k].block === id);
  const at = idx.length ? (dir < 0 ? idx[0] - 1 : idx[idx.length - 1] + 1) : -1;
  if (!l[at]) return;
  const nbBlock = l[at].block;
  if (!nbBlock) jump(o, idx, at, dir);
  else { const nIdx = l.map((x, k) => k).filter(k => l[k].block === nbBlock); jump(o, idx, dir < 0 ? nIdx[0] : nIdx[nIdx.length - 1], dir); }
  normGroups(o);
}
// Übung i mit den Übungen in `others` zu einem Supersatz verbinden (leer = Supersatz auflösen)
function setSuperset(o, i, others) {
  const l = listOf(o), a = l[i], old = ssMembers(o, i), mem = l.filter((x, k) => k === i || others.has(k));
  old.forEach(x => delete x.ss);
  if (mem.length > 1) {
    const g = uid(), rest = Math.max(...mem.map(x => x.rest || 0));
    const before = l.slice(0, i).filter(x => !mem.includes(x)).length, others2 = l.filter(x => !mem.includes(x));
    mem.forEach(x => { x.ss = g; x.rest = rest; if (a.block) x.block = a.block; else delete x.block; });
    others2.splice(before, 0, ...mem); l.splice(0, l.length, ...others2);
  }
  normGroups(o);
}
function setBlockMembers(o, id, sel) {
  const l = listOf(o), old = l.filter(x => x.block === id), chosen = l.filter((x, k) => sel.has(k));
  const mem = [...old.filter(x => chosen.includes(x)), ...chosen.filter(x => !old.includes(x))], out = old.filter(x => !chosen.includes(x));
  const first = l.findIndex(x => (old.length ? old : chosen).includes(x));
  const rest = l.filter(x => !mem.includes(x) && !out.includes(x));
  const before = l.slice(0, Math.max(0, first)).filter(x => rest.includes(x)).length;
  mem.forEach(x => x.block = id); out.forEach(x => delete x.block);
  rest.splice(before, 0, ...mem, ...out); l.splice(0, l.length, ...rest);
  normGroups(o);
}
function addToBlock(o, x, id) {
  const l = listOf(o); if (id) x.block = id;
  const last = id ? l.map(y => y.block).lastIndexOf(id) : -1;
  if (last >= 0) l.splice(last + 1, 0, x); else l.push(x);
  normGroups(o);
}
// Kontext: "plan" = Routine im Editor, "sess" = laufendes Training
const groupObj = c => c === 'plan' ? editTpl : S.active;
function groupDone(c) { if (c === 'plan') return drawPlanEditor(); pendingEffort = null; save('active'); closeSheet(); render(); }
const groupBack = c => c === 'plan' ? drawPlanEditor : null;

function unitChecks(o, units, sel) {
  return units.map(u => { const on = u.idx.every(k => sel.has(k));
    return `<div class="list-item tap" data-a="grp-check" data-idx="${u.idx.join(',')}" role="checkbox" aria-checked="${on}"><span class="check ${on ? 'on' : ''}"></span><div class="grow">${u.idx.map(k => esc(ex(listOf(o)[k].exId).name)).join(' + ')}${u.ss ? ' <span class="tag red">superset</span>' : ''}</div>${u.block ? `<span class="small muted">${esc(u.block.name || 'other block')}</span>` : ''}</div>`; }).join('');
}
function openBlock(c, id) {
  const o = groupObj(c); o.blocks = o.blocks || [];
  if (sheetCtx.plan) planScroll = $('#sheet').scrollTop;
  const sg = id && segments(o).find(x => x.block?.id === id), b = sg ? sg.block : null;
  const used = o.blocks.map(x => x.color);
  const color = b ? b.color : BLOCK_COLORS.find(k => !used.includes(k)) || BLOCK_COLORS[o.blocks.length % BLOCK_COLORS.length];
  const sel = new Set(listOf(o).map((x, k) => k).filter(k => b && listOf(o)[k].block === id));
  const units = unitsOf(o).map(u => u.block === b ? { ...u, block: null } : u);
  openSheet(`<div class="sheet-head"><h2>${b ? 'Edit block' : 'New block'}</h2><button class="iconbtn" data-a="sheet-back" aria-label="Close">✕</button></div>
    <label>Name</label><input type="text" id="bk-name" value="${esc(b?.name)}" placeholder="${b ? 'Block ' + sg.no : 'e.g. Calisthenics skills'}">
    <div class="row wrap" style="margin-top:6px;gap:0">${['Warm-up', 'Skills', 'Gym', 'Core'].map(n => `<button class="chip" data-a="bk-suggest" data-n="${n}">${n}</button>`).join('')}</div>
    <label>Color</label><div class="swatches">${BLOCK_COLORS.map((k, i) => `<button class="swatch ${k === color ? 'on' : ''}" style="--bc:${k}" data-a="bk-color" data-c="${k}" aria-label="Color ${i + 1}"></button>`).join('')}</div>
    ${units.length ? `<label>Exercises in this block</label>${unitChecks(o, units, sel)}` : '<div class="small muted" style="margin-top:12px">You can add exercises to the block next.</div>'}
    <button class="btn block" style="margin-top:16px" data-a="bk-save">${b ? 'Save block' : 'Create block'}</button>
    ${b ? '<button class="btn danger block" style="margin-top:10px" data-a="bk-del">Remove block, keep exercises</button>' : ''}`);
  sheetCtx = { grp: c, blockId: id || null, color, sel, back: groupBack(c) };
}
function openSuperset(c, i) {
  const o = groupObj(c), l = listOf(o);
  if (l.length < 2) return toast('Add a second exercise first');
  if (sheetCtx.plan) planScroll = $('#sheet').scrollTop;
  const sel = new Set(l.map((x, k) => k).filter(k => k !== i && l[i].ss && l[k].ss === l[i].ss));
  const units = l.map((x, k) => ({ idx: [k], ss: x.ss && x.ss !== l[i].ss ? x.ss : null, block: x.block !== l[i].block ? (o.blocks || []).find(b => b.id === x.block) : null })).filter(u => u.idx[0] !== i);
  openSheet(`<div class="sheet-head"><h2>Superset with ${esc(ex(l[i].exId).name)}</h2><button class="iconbtn" data-a="sheet-back" aria-label="Close">✕</button></div>
    <div class="small muted">Pick one or more exercises. You do them back to back, and the rest timer starts after the full round.</div>
    ${unitChecks(o, units, sel)}
    <button class="btn block" style="margin-top:16px" data-a="ss-save">Save superset</button>
    ${l[i].ss ? '<button class="btn danger block" style="margin-top:10px" data-a="ss-del">Split superset</button>' : ''}`);
  sheetCtx = { grp: c, i, sel, back: groupBack(c) };
}
// Gemeinsames Gerüst für Editor und Training: card(i, label) zeichnet eine Übung
function renderGroups(o, c, card) {
  const l = listOf(o);
  return segments(o).map(sg => {
    const body = sg.units.map(u => !u.ss ? card(u.idx[0], '') : `<div class="superset"><div class="ss-head"><span class="ss-pill">Superset ${u.letter}</span>
        <span class="small muted grow">${c === 'plan' ? '' : `Rest ${l[u.idx[0]].rest}s after each round`}</span>
        ${c === 'plan' ? `<button class="iconbtn" data-a="ss-move" data-i="${u.idx[0]}" data-d="-1" aria-label="Move superset up">↑</button><button class="iconbtn" data-a="ss-move" data-i="${u.idx[0]}" data-d="1" aria-label="Move superset down">↓</button>` : ''}
        <button class="iconbtn" data-a="ss-open" data-g="${c}" data-i="${u.idx[0]}" aria-label="Edit superset">⋯</button></div>
        ${c === 'plan' ? `<div class="row ss-rest"><span class="small muted grow">Rest after each round (s)</span><input type="text" inputmode="numeric" data-pl="rest" data-i="${u.idx[0]}" value="${l[u.idx[0]].rest}" aria-label="Rest after each round"></div>` : ''}
        ${u.idx.map((k, n) => card(k, u.letter + (n + 1))).join('')}</div>`).join('');
    if (!sg.block) return body;
    const id = sg.block.id, sets = c === 'sess' ? sg.units.flatMap(u => u.idx).flatMap(k => l[k].sets) : [];
    return `<section class="ex-block" style="--bc:${esc(sg.block.color)}"><div class="block-head"><div class="grow">${sg.block.name ? `<div class="block-no">Block ${sg.no}</div>` : ''}<h2>${esc(blockTitle(sg))}</h2></div>
      ${sets.length ? `<span class="small muted">${sets.filter(x => x.done).length}/${sets.length} sets</span>` : ''}
      ${c === 'plan' && sg.units.length ? `<button class="iconbtn" data-a="bk-move" data-id="${id}" data-d="-1" aria-label="Move block up">↑</button><button class="iconbtn" data-a="bk-move" data-id="${id}" data-d="1" aria-label="Move block down">↓</button>` : ''}
      <button class="iconbtn" data-a="bk-open" data-g="${c}" data-id="${id}" aria-label="Edit block">⋯</button></div>
      ${body || '<div class="small muted" style="margin-bottom:8px">No exercises yet.</div>'}
      <button class="link bk-add" data-a="${c === 'plan' ? 'pl-add' : 'add-ex'}" data-block="${id}">＋ Add to ${esc(blockTitle(sg))}</button></section>`;
  }).join('');
}
// Kompakte Ansicht für Routinenliste und Trainingsdetails: line(eintrag) zeichnet eine Zeile
function renderGroupsCompact(o, line) {
  const l = listOf(o);
  return segments(o).filter(sg => sg.units.length).map(sg => {
    const body = sg.units.map(u => u.ss ? `<div class="ss-mini"><div class="ss-mini-label">Superset</div>${u.idx.map(k => line(l[k])).join('')}</div>` : line(l[u.idx[0]])).join('');
    return sg.block ? `<div class="block-mini" style="--bc:${esc(sg.block.color)}"><div class="block-mini-name">${esc(blockTitle(sg))}</div>${body}</div>` : body;
  }).join('');
}
// Nächste Übung derselben Supersatz-Runde, die noch keinen Satz in dieser Runde hat
function nextInRound(o, i) {
  const l = listOf(o); if (!l[i].ss) return -1;
  const idx = unitAt(o, i).idx, p = idx.indexOf(i), n = k => l[k].sets.filter(x => x.done).length;
  return [...idx.slice(p + 1), ...idx.slice(0, p)].find(k => n(k) < n(i) && l[k].sets.some(x => !x.done)) ?? -1;
}

/* ---------- Training ---------- */
function renderTrain() {
  if (S.active) return renderLogger();
  setTitle('Workout');
  let h = `<button class="btn block big" data-a="start-empty">＋ Start empty workout</button><div class="gap"></div>
    <button class="btn sec block" data-a="backlog">🕓 Log a past workout</button><div class="gap"></div>`;
  const last = S.settings.lastExport || 0;
  if (S.sessions.length >= 3 && Date.now() - last > 14 * DAY)
    h += `<div class="card warn-card"><b>Backup due</b><div class="small muted">Your data only lives on this iPhone. Export it now and then to the Files app or iCloud.</div>
      <button class="btn sm" style="margin-top:8px" data-a="export">Back up now</button></div>`;
  h += `<div class="card"><h2>My routines</h2>`;
  if (!S.templates.length) h += `<div class="muted small">No routines yet. Create some under <b>Routines</b> or add the ready-made ones.</div>
    <button class="btn sec sm" style="margin-top:8px" data-a="sample-plans">Browse ready-made routines</button>`;
  for (const t of S.templates) h += `<div class="list-item"><div class="grow"><b>${esc(t.name)}</b>
      <div class="small muted clamp">${esc(t.items.map(i => ex(i.exId).name).join(', ')) || 'empty'}</div></div>
      <button class="btn sm" data-a="start-tpl" data-id="${t.id}">Start</button></div>`;
  h += `</div>`;
  const recent = S.sessions.slice(-6).reverse();
  if (recent.length) {
    h += `<div class="card"><h2>Recent workouts</h2>`;
    for (const s of recent) h += sessionRow(s);
    h += `</div>`;
  }
  return h;
}
function sessionRow(s) {
  return `<div class="list-item tap" data-a="show-session" data-id="${s.id}"><div class="grow"><b>${esc(s.name)}</b>
    <div class="small muted">${fmtDate(s.start, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })} · ${fmtDur(s.end - s.start)} · ${sessSetCount(s)} ${sessSetCount(s) === 1 ? 'set' : 'sets'}${sessVolume(s) ? ` · ${fmtNum(sessVolume(s))} kg` : ''}</div></div><span class="chev">›</span></div>`;
}

function newEntry(exId, sets = null, reps = null, rest = null, uni = null, counts = null, before = S.active?.start ?? Infinity) {
  const base = { exId, rest: rest ?? S.settings.defaultRest, targetReps: reps };
  if (ex(exId).split) return { ...base, uni: false, split: true, sets: newSplitSets(exId, counts || (sets ? splitCounts({ sets }) : null), before) };
  return { ...base, uni: !!(uni || lastEntryUni(exId) || UNI.has(exId)), sets: Array.from({ length: sets ?? 3 }, () => ({ w: null, r: null, done: false })) };
}
// Sätze je Seite: Anzahl aus der Routine, sonst wie beim letzten Mal, sonst 2 links / 4 rechts. Assistenz vom letzten Mal vorausgewählt.
function newSplitSets(exId, counts, before) {
  const last = lastEntryFor(exId, before)?.sets;
  if (!counts && last?.some(s => s.side)) counts = { L: sideSets(last, 'L').length, R: sideSets(last, 'R').length };
  if (!counts) counts = splitCounts({ sets: 4 });
  if (!counts.L && !counts.R) counts = { L: 1, R: 1 };
  return ['L', 'R'].flatMap(side => { const prev = last ? sideSets(last, side) : [];
    return Array.from({ length: counts[side] }, (_, k) => { const p = prev[k] || prev[prev.length - 1];
      return { side, w: null, r: null, done: false, ...(p?.assist ? { assist: p.assist } : {}) }; }); });
}
function lastEntryUni(exId) { for (let i = S.sessions.length - 1; i >= 0; i--) { const en = S.sessions[i].entries.find(e => e.exId === exId); if (en) return !!en.uni; } return false; }
function startSession(tpl, pastStart, pastDur) {
  S.active = { id: uid(), name: tpl ? tpl.name : 'Workout', templateId: tpl?.id || null, start: pastStart || Date.now(),
    ...(pastStart ? { past: true, dur: pastDur || 60 } : {}),
    blocks: clone(tpl?.blocks || []),
    entries: tpl ? tpl.items.map(i => ({ ...newEntry(i.exId, i.sets, i.reps, i.rest, i.uni, ex(i.exId).split ? splitCounts(i) : null, pastStart || Infinity), ...(i.block ? { block: i.block } : {}), ...(i.ss ? { ss: i.ss } : {}) })) : [] };
  save('active'); S.tab = 'train'; render(true); if (!pastStart) keepAwake();
  if (!tpl) openPicker(id => { S.active.entries.push(newEntry(id)); save('active'); render(); });
}

// Auswahl "wie schwer war der Satz", erscheint unter dem gerade abgehakten Satz
function effortRow(i, j, name, p, cols) {
  if (!pendingEffort || pendingEffort.i !== i || pendingEffort.j !== j) return '';
  return `<tr class="effort-row"><td colspan="${cols}"><div class="effort-pick"><span class="small muted">How hard was ${name}?</span><div class="effort-btns">
    ${Object.entries(EFFORT).map(([k, v]) => `<button class="eff eff-${v.cls}" data-a="set-effort" data-k="${k}"><b>${v.icon} ${v.label}</b><span>${v.sub}</span>${p && p.rir === k ? '<span class="eff-last">last time</span>' : ''}</button>`).join('')}</div></div></td></tr>`;
}
function checkBtn(st, i, j) {
  return `<button class="chk ${st.done ? 'eff-' + (st.rir || 'ideal') : ''} ${pendingEffort && pendingEffort.i === i && pendingEffort.j === j ? 'pending' : ''}" data-a="toggle-set" data-i="${i}" data-j="${j}" aria-label="Complete set">${st.done && st.rir && st.rir !== 'ideal' ? `<span class="eff-ico">${EFFORT[st.rir].icon}</span>` : '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'}</button>`;
}
const splitLast = (e, prev) => ['L', 'R'].map(side => { const xs = sideSets(prev, side); return xs.length ? `<b>${side}: ${xs.map(s => setLabel(e, { ...s, side: null })).join(' · ')}</b>` : ''; }).join('');
// Getrennte Seiten: eine Satzliste je Seite, mit Assistenz und Notiz pro Satz
function renderSplitSets(en, e, i, prev) {
  const isT = e.type === 't', cols = isT ? 4 : 5;
  return ['L', 'R'].map(side => {
    const own = en.sets.map((st, j) => [st, j]).filter(([st]) => st.side === side), prevS = prev ? sideSets(prev, side) : [];
    return `<div class="side-head"><b>${SIDE[side]}</b><span class="small muted">${own.filter(([st]) => st.done).length}/${own.length} sets</span></div>
      ${own.length ? `<table class="sets split"><tr><th>Set</th><th>Previous</th>${isT ? '' : `<th>${e.type === 'bw' ? '+kg' : 'kg'}</th>`}<th>${isT ? 'Sec' : 'Reps'}</th><th></th></tr>
      ${own.map(([st, j], k) => {
        const p = prevS[k] || prevS[prevS.length - 1], at = `data-i="${i}" data-j="${j}"`, cls = st.done ? 'done' : '';
        return `<tr class="${cls}"><td class="n" rowspan="2"><span>${k + 1}</span></td>
          <td class="prev">${p ? sideLabel(e, p.w, p.r) : '–'}${p && ASSIST[p.assist] ? `<span class="prev-eff">${ASSIST[p.assist]}</span>` : ''}${p && EFFORT[p.rir] ? `<span class="prev-eff">${EFFORT[p.rir].icon} ${EFFORT[p.rir].label}</span>` : ''}</td>
          ${isT ? '' : `<td><input type="text" inputmode="decimal" data-f="w" ${at} value="${inVal(st.w)}" placeholder="${p ? inVal(p.w) : ''}"></td>`}
          <td><input type="text" inputmode="decimal" data-f="r" ${at} value="${inVal(st.r)}" placeholder="${p ? inVal(p.r) : en.targetReps || ''}" aria-label="${SIDE[side]} set ${k + 1} ${isT ? 'seconds' : 'reps'}"></td>
          <td rowspan="2">${checkBtn(st, i, j)}</td></tr>
          <tr class="${cls}"><td colspan="${cols - 2}"><div class="set-extra">${e.assist || st.assist ? `<select data-f="assist" ${at} aria-label="Assistance, ${SIDE[side]} set ${k + 1}"><option value="">Assistance</option>${Object.entries(ASSIST).map(([v, l]) => `<option value="${v}" ${st.assist === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}
            <input type="text" class="set-note" data-f="setnote" ${at} value="${esc(st.note)}" placeholder="${p?.note ? 'Last: ' + esc(p.note) : 'Note'}" aria-label="Note, ${SIDE[side]} set ${k + 1}"></div></td></tr>${effortRow(i, j, `${SIDE[side].toLowerCase()} set ${k + 1}`, p, cols)}`;
      }).join('')}</table>` : ''}
      <div class="row between"><button class="link" data-a="add-set" data-i="${i}" data-side="${side}">＋ ${SIDE[side]} set</button>${own.length ? `<button class="link muted" data-a="del-set" data-i="${i}" data-side="${side}">− ${SIDE[side]} set</button>` : ''}</div>`;
  }).join('');
}

function renderLogger() {
  const a = S.active;
  const fixedTime = a.editOf || a.past;
  setTitle(a.editOf ? 'Edit' : a.past ? 'Log past' : 'Workout', fixedTime ? '' : `<span class="clock" id="clock"></span>`);
  let h = `<div class="card"><input type="text" class="title-input" data-f="sname" value="${esc(a.name)}" aria-label="Name">
    <textarea class="note" rows="1" data-f="snote" placeholder="📝 Workout notes, e.g. locker number" aria-label="Workout notes">${esc(a.note)}</textarea>
    ${!fixedTime ? (() => { const w = loadWarnings(true).filter(x => x.v.ratio > 1.5); return w.length ? `<div class="load-warn" data-a="load-info">⚠️ <b>${w.map(x => JOINTS[x.j]).join(', ')}</b>: ${w.map(x => x.v.ratio === Infinity ? 'newly loaded' : '+' + Math.round((x.v.ratio - 1) * 100) + '%').join(' / ')} in the last 7 days vs. your average. Better not to push further today.</div>` : ''; })() : ''}
    ${fixedTime ? `<div class="row" style="margin-top:6px"><div class="grow"><label style="margin-top:0">Date & time</label><input type="datetime-local" data-f="sstart" value="${toLocalInput(a.start)}" max="${toLocalInput(Date.now())}"></div>
      <div style="width:96px"><label style="margin-top:0">Duration (min)</label><input type="text" inputmode="numeric" data-f="sdur" value="${a.dur ?? Math.round(((a.end || a.start) - a.start) / 60000)}"></div></div>` : ''}</div>`;
  h += renderGroups(a, 'sess', (i, label) => {
    let h = '';
    const en = a.entries[i], e = ex(en.exId), last = lastEntryFor(en.exId, a.start), prev = last && last.sets;
    const isT = e.type === 't', uni = !!en.uni;
    const doneN = en.sets.filter(s => s.done).length;
    h += `<div class="card ex-card ${doneN === en.sets.length && doneN ? 'complete' : ''}"><div class="ex-head"><div class="grow"><h3>${label ? `<span class="ss-no">${label}</span>` : ''}${esc(e.name)}</h3>
      <div class="small muted">${[label ? '' : `Rest ${en.rest}s`, en.targetReps ? `Target ${en.targetReps} ${isT ? 's' : 'reps'}` : '', uni ? '<span class="tag">per side</span>' : en.split ? '<span class="tag">sides separate</span>' : ''].filter(Boolean).join(' · ')}</div></div>
      <button class="iconbtn" data-a="entry-menu" data-i="${i}">⋯</button></div>
      ${last ? `<div class="last"><span>Last time · ${fmtDate(last.t, { day: '2-digit', month: '2-digit' })}</span>${en.split ? splitLast(e, prev) : `<b>${prev.map(s => setLabel(e, s)).join('&nbsp;· ')}</b>`}${last.note ? `<span class="last-note">📝 ${esc(last.note)}</span>` : ''}</div>` : `<div class="last none">First time doing this exercise 🎉</div>`}
      <textarea class="note" rows="1" data-f="enote" data-i="${i}" placeholder="📝 Notes" aria-label="Notes for ${esc(e.name)}">${esc(en.note)}</textarea>
`;
    if (en.split) return h + renderSplitSets(en, e, i, prev) + '</div>';
    h += `<table class="sets"><tr><th>Set</th><th>Previous</th>${isT ? '' : `<th>${e.type === 'bw' ? '+kg' : 'kg'}</th>`}<th>${isT ? 'Sec' : 'Reps'}</th><th></th></tr>`;
    en.sets.forEach((st, j) => {
      const p = prev && (prev[j] || prev[prev.length - 1]);
      const pSides = p ? sides(p) : [];
      const rowsFor = uni ? [['w', 'r', 'L', 0], ['w2', 'r2', 'R', 1]] : [['w', 'r', '', 0]];
      rowsFor.forEach(([fw, fr, lbl, si], k) => {
        const ps = pSides[si] || pSides[0];
        const phW = ps ? inVal(ps[0]) : '', phR = ps ? inVal(ps[1]) : (en.targetReps || '');
        h += `<tr class="${st.done ? 'done' : ''} ${uni && k === 0 ? 'uni-top' : ''}">
          ${k === 0 ? `<td class="n" ${uni ? 'rowspan="2"' : ''}><span>${j + 1}</span></td>` : ''}
          <td class="prev">${lbl ? `<b class="side">${lbl}</b>` : ''}${ps ? sideLabel(e, ps[0], ps[1]) : '–'}${k === 0 && p && EFFORT[p.rir] ? `<span class="prev-eff">${EFFORT[p.rir].icon} ${EFFORT[p.rir].label}</span>` : ''}</td>
          ${isT ? '' : `<td><input type="text" inputmode="decimal" data-f="${fw}" data-i="${i}" data-j="${j}" value="${inVal(st[fw])}" placeholder="${phW}"></td>`}
          <td><input type="text" inputmode="decimal" data-f="${fr}" data-i="${i}" data-j="${j}" value="${inVal(st[fr])}" placeholder="${phR}"></td>
          ${k === 0 ? `<td ${uni ? 'rowspan="2"' : ''}>${checkBtn(st, i, j)}</td>` : ''}</tr>`;
      });
      h += effortRow(i, j, `set ${j + 1}`, p, isT ? 4 : 5);
    });
    h += `</table><div class="row between"><button class="link" data-a="add-set" data-i="${i}">＋ Set</button>
      <button class="link muted" data-a="del-set" data-i="${i}">− Set</button></div></div>`;
    return h;
  });
  h += `<div class="row"><button class="btn sec grow" data-a="add-ex">＋ Add exercise</button><button class="btn sec grow" data-a="bk-open" data-g="sess">＋ Add block</button></div><div class="gap"></div>
    <button class="btn good block big" data-a="finish">${a.editOf ? 'Save changes' : 'Finish workout'}</button><div class="gap"></div>
    <button class="btn danger block" data-a="discard">${a.editOf ? 'Cancel editing' : 'Discard workout'}</button>`;
  return h;
}

function toggleSet(i, j) {
  const en = S.active.entries[i], st = en.sets[j], e = ex(en.exId);
  if (st.done) { st.done = false; delete st.rir; pendingEffort = null; save('active'); render(); return; }
  if (pendingEffort && pendingEffort.i === i && pendingEffort.j === j) { pendingEffort = null; render(); return; }
  document.querySelectorAll(`input[inputmode="decimal"][data-i="${i}"][data-j="${j}"]`).forEach(inp => { if (inp.value === '' && inp.placeholder) st[inp.dataset.f] = num(inp.placeholder); });
  const fields = en.uni ? [['w', 'r'], ['w2', 'r2']] : [['w', 'r']];
  for (const [fw, fr] of fields) {
    if (e.type === 'w' && st[fw] == null) { toast('Please enter a weight'); return; }
    if (st[fr] == null) { toast(e.type === 't' ? 'Please enter seconds' : 'Please enter reps'); return; }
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
  if (S.active.past || S.active.editOf) return;
  const next = nextInRound(S.active, i);
  if (next >= 0) { // im Supersatz ohne Pause weiter zur nächsten Übung
    Timer.stop(); toast(`Superset: now ${ex(S.active.entries[next].exId).name}`);
    const set = S.active.entries[next].sets.findIndex(s => !s.done);
    document.querySelector(`.chk[data-i="${next}"][data-j="${set}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } else if (moreLeft && en.rest > 0) Timer.start(en.rest);
}

const setScore = (e, st) => e.type === 'w' ? setE1rm(st) : e.type === 'bw' ? (setMaxW(st) ? e1rm(setMaxW(st), setMaxR(st)) * 1000 : setMaxR(st)) : setMaxR(st);
// Rekorde bei getrennten Seiten: nur gleiche Seite mit gleicher Assistenz vergleichen
function splitRecords(a, en, e) {
  const key = st => st.side + (st.assist || ''), old = {}, best = {};
  for (const s of S.sessions) if (s.id !== (a.editOf || a.id) && s.start < a.start) for (const pe of s.entries) if (pe.exId === en.exId)
    for (const st of splitSets(pe.sets)) old[key(st)] = Math.max(old[key(st)] || 0, setScore(e, st));
  for (const st of en.sets) { const k = key(st); if (!best[k] || setScore(e, st) > setScore(e, best[k])) best[k] = st; }
  return Object.entries(best).filter(([k, st]) => k in old && setScore(e, st) > old[k]).map(([, st]) => `${e.name}: ${setLabel(e, st, true)}`);
}
async function finishSession() {
  const a = clone(S.active);
  a.entries = a.entries.map(en => ({ exId: en.exId, rest: en.rest, uni: !!en.uni, ...(en.split ? { split: true } : {}), ...(en.block ? { block: en.block } : {}), ...(en.ss ? { ss: en.ss } : {}),
    sets: en.sets.filter(s => s.done).map(s => Object.assign(en.uni ? { w: s.w, r: s.r, w2: s.w2 ?? null, r2: s.r2 ?? null } : { w: s.w, r: s.r }, s.rir ? { rir: s.rir } : {}, s.side ? { side: s.side } : {}, s.assist ? { assist: s.assist } : {}, s.note?.trim() ? { note: s.note.trim() } : {})),
    ...(en.note?.trim() ? { note: en.note.trim() } : {}) })).filter(en => en.sets.length || en.note);
  normGroups(a);
  a.blocks = a.blocks.filter(b => a.entries.some(en => en.block === b.id));
  if (a.note?.trim()) a.note = a.note.trim(); else delete a.note;
  if (!a.entries.some(en => en.sets.length)) {
    if (await confirmBox('No sets completed. Discard workout?', 'Discard', true)) discardSession(true);
    return;
  }
  if (a.editOf || a.past) a.end = a.start + Math.max(1, a.dur ?? Math.round(((a.end || a.start) - a.start) / 60000)) * 60000;
  else a.end = Date.now();
  const wasPast = a.past; delete a.past; delete a.dur;
  const prs = [];
  for (const en of a.entries) {
    if (!en.sets.length) continue;
    const e = ex(en.exId);
    if (en.split) { prs.push(...splitRecords(a, en, e)); continue; }
    const score = st => setScore(e, st);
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
  if (prs.length) openSheet(`<div class="center"><div class="trophy">🏆</div><h2>New record!</h2></div>${prs.map(p => `<div class="chip good">${esc(p)}</div>`).join('')}
    <button class="btn block" style="margin-top:16px" onclick="closeSheet()">Let's go!</button>`);
  else toast(editOf ? 'Saved' : wasPast ? `Logged for ${fmtDate(a.start, { weekday: 'short', day: '2-digit', month: '2-digit' })} ✓` : `Workout saved 💪 ${sessSetCount(a)} ${sessSetCount(a) === 1 ? 'set' : 'sets'}`);
}
async function discardSession(force) {
  if (!force && !(await confirmBox(S.active.editOf ? 'Discard changes?' : S.active.past ? 'Discard this log?' : 'Really discard this workout?', 'Discard', true))) return;
  S.active = null; Timer.stop(); releaseAwake(); save('active'); render(true);
}

function entryMenu(i) {
  const en = S.active.entries[i], blocks = segments(S.active).filter(sg => sg.block);
  openSheet(`<div class="sheet-head"><h2>${esc(ex(en.exId).name)}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>${en.ss ? 'Rest after each superset round (seconds)' : 'Rest between sets (seconds)'}</label><input type="text" inputmode="numeric" id="em-rest" value="${en.rest}">
    <div class="row wrap" style="margin-top:6px">${[60, 90, 120, 180].map(s => `<button class="chip" onclick="document.getElementById('em-rest').value=${s}">${s} s</button>`).join('')}</div>
    ${en.split ? '' : `<div class="list-item"><div class="grow">Track per side<div class="small muted">for single-arm or single-leg exercises (left/right)</div></div>
      <button class="switch ${en.uni ? 'on' : ''}" data-a="em-uni"><i></i></button></div>`}
    ${blocks.length ? `<label>Block</label><div class="row wrap" style="gap:0"><button class="chip ${en.block ? '' : 'sel'}" data-a="em-block" data-id="">None</button>${blocks.map(sg => `<button class="chip ${en.block === sg.block.id ? 'sel' : ''}" data-a="em-block" data-id="${sg.block.id}">${esc(blockTitle(sg))}</button>`).join('')}</div>` : ''}
    <button class="btn sec block" style="margin-top:10px" data-a="em-ss">${en.ss ? 'Edit superset' : 'Make a superset'}</button>
    <div class="row" style="margin-top:10px"><button class="btn sec grow" data-a="em-up">↑ Move up</button><button class="btn sec grow" data-a="em-down">↓ Move down</button></div>
    <button class="btn sec block" style="margin-top:10px" data-a="em-swap">Replace exercise</button>
    <button class="btn danger block" style="margin-top:10px" data-a="em-del">Remove exercise</button>
    <button class="btn block" style="margin-top:10px" data-a="em-save">Done</button>`);
  sheetCtx = { i, uni: !!en.uni };
}
// Eingaben aus dem Übungsmenü übernehmen (Pause gilt im Supersatz für alle Übungen der Runde)
function applyEntryMenu() {
  const i = sheetCtx.i, en = S.active.entries[i], n = parseInt($('#em-rest').value, 10);
  if (n >= 0) ssMembers(S.active, i).forEach(x => x.rest = n);
  en.uni = sheetCtx.uni; return i;
}

/* ---------- Übungsauswahl ---------- */
function openPicker(cb, back) {
  sheetCtx = { pickCb: cb, back, filter: null, q: '' };
  openSheet(`<div class="sheet-head"><h2>Choose exercise</h2><button class="iconbtn" data-a="pick-close">✕</button></div>
    <input type="search" id="pick-q" placeholder="Search…">
    <div class="chips-scroll" id="pick-f"><button class="chip sel" data-a="pick-filter" data-m="">All</button><button class="chip" data-a="pick-filter" data-m="cali">🤸 Calisthenics</button>${Object.entries(MUSCLES).map(([k, v]) => `<button class="chip" data-a="pick-filter" data-m="${k}">${v}</button>`).join('')}</div>
    <div id="pick-list"></div>
    <button class="btn sec block" style="margin-top:10px" data-a="pick-new">＋ Create custom exercise</button>`);
  $('#pick-q').addEventListener('input', e => { sheetCtx.q = e.target.value.toLowerCase(); renderPickList(); });
  renderPickList();
}
function renderPickList() {
  const { q, filter } = sheetCtx;
  const list = S.exercises.filter(e => !e.hidden && (!q || e.name.toLowerCase().includes(q)) &&
    (!filter || (filter === 'cali' ? e.cali : (e.primary.includes(filter) || e.secondary.includes(filter)))))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const typ = { bw: 'bodyweight', t: 'hold' };
  $('#pick-list').innerHTML = list.map(e => `<div class="list-item tap" data-a="pick" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b>
    <div class="small muted">${e.primary.map(m => MUSCLES[m]).join(', ')}${e.secondary.length ? ' · ' + e.secondary.map(m => MUSCLES[m]).join(', ') : ''}${typ[e.type] ? ` · <span class="tag">${typ[e.type]}</span>` : ''}${STRAIGHT_ARM.has(e.id) ? ' <span class="tag warn-tag">straight arm</span>' : ''}</div></div><span class="plus">＋</span></div>`).join('') || '<div class="empty">Nothing found</div>';
}

/* ---------- Übung anlegen/bearbeiten ---------- */
function openExEditor(id, after) {
  const e = id ? clone(ex(id)) : { id: 'c_' + uid(), name: '', primary: [], secondary: [], type: 'w', cali: false, split: false, assist: false };
  sheetCtx = { exEdit: e, after, isNew: !id };
  const chips = () => Object.entries(MUSCLES).map(([k, v]) => {
    const st = e.primary.includes(k) ? 'sel' : e.secondary.includes(k) ? 'warn' : '';
    return `<button class="chip ${st}" data-a="exm" data-m="${k}">${v}${st === 'sel' ? ' ●' : st === 'warn' ? ' ○' : ''}</button>`;
  }).join('');
  sheetCtx.drawChips = () => { $('#exm-chips').innerHTML = chips(); };
  const ro = e.builtin;
  openSheet(`<div class="sheet-head"><h2>${id ? (ro ? 'Exercise' : 'Edit exercise') : 'New exercise'}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    ${ro ? `<div class="small muted">Built-in exercise. Muscles: ${e.primary.map(m => MUSCLES[m]).join(', ')}${e.secondary.length ? ' (secondary: ' + e.secondary.map(m => MUSCLES[m]).join(', ') + ')' : ''}</div>
      <button class="btn sec block" style="margin-top:14px" data-a="exe-hide">${e.hidden ? 'Show again' : 'Hide from the list'}</button>` : `
    <label>Name</label><input type="text" id="exe-name" value="${esc(e.name)}">
    <label>Type</label><select id="exe-type"><option value="w">Weight × reps</option><option value="bw">Bodyweight (+ added weight)</option><option value="t">Hold (seconds)</option></select>
    <div class="list-item"><div class="grow">Calisthenics exercise</div><button class="switch ${e.cali ? 'on' : ''}" data-a="exe-cali"><i></i></button></div>
    <div class="list-item"><div class="grow">Separate left and right sets<div class="small muted">Different number of sets per side, e.g. 4 right, 2 left</div></div><button class="switch ${e.split ? 'on' : ''}" data-a="exe-flag" data-k="split" aria-label="Separate left and right sets"><i></i></button></div>
    <div class="list-item"><div class="grow">Assistance per set<div class="small muted">Free, 1–5 fingers or wall. Needs separate sides</div></div><button class="switch ${e.assist ? 'on' : ''}" data-a="exe-flag" data-k="assist" aria-label="Assistance per set"><i></i></button></div>
    <label>Muscles (tap 1× = primary ●, 2× = secondary ○, 3× = off)</label><div id="exm-chips" class="row wrap">${chips()}</div>
    <button class="btn block" style="margin-top:16px" data-a="exe-save">Save</button>
    ${id ? '<button class="btn danger block" style="margin-top:10px" data-a="exe-del">Delete exercise</button>' : ''}`}`);
  if (!ro) $('#exe-type').value = e.type;
}

/* ---------- Pläne ---------- */
function renderPlans() {
  setTitle('Routines', `<button class="btn sm" data-a="new-plan">＋ New</button>`);
  if (!S.templates.length) return `<div class="empty">No routines yet.<br><br>
    <button class="btn" data-a="new-plan">Create routine</button><br><br><button class="btn sec" data-a="sample-plans">Browse ready-made routines</button></div>`;
  return S.templates.map(t => `<div class="card"><div class="row between"><h3 class="grow" style="margin:0">${esc(t.name)}</h3>
      <button class="iconbtn del" data-a="quick-del-plan" data-id="${t.id}" aria-label="Delete routine">${ICON.trash}</button></div>
    <div style="margin-top:8px">${renderGroupsCompact(t, i => { const e = ex(i.exId), l = lastEntryFor(i.exId);
      return `<div class="plan-line"><span class="muted">${e.split ? `L ${splitCounts(i).L} / R ${splitCounts(i).R} ` : i.sets}×${i.reps || '–'}${e.type === 't' ? ' s' : ''}</span><span class="grow">${esc(e.name)}${i.uni && !e.split ? ' <span class="tag">per side</span>' : ''}</span>${l ? `<span class="small muted">last ${setLabel(e, bestSet(l.sets))}</span>` : ''}</div>`; }) || '<span class="muted small">No exercises</span>'}</div>
    <div class="row" style="margin-top:12px"><button class="btn sec sm grow" data-a="edit-plan" data-id="${t.id}">Edit</button><button class="btn sm grow" data-a="start-tpl" data-id="${t.id}">Start</button></div></div>`).join('')
    + `<button class="btn sec block" data-a="sample-plans">Ready-made routines</button>`;
}
let editTpl = null, planScroll = 0;
function openPlanEditor(id) {
  editTpl = id ? clone(S.templates.find(t => t.id === id)) : { id: uid(), name: '', items: [], isNew: true };
  editTpl.blocks = editTpl.blocks || []; planScroll = 0;
  drawPlanEditor();
}
function drawPlanEditor() {
  const t = editTpl;
  if (sheetCtx.plan) planScroll = $('#sheet').scrollTop;
  openSheet(`<div class="sheet-head"><h2>${t.isNew ? 'New routine' : 'Edit routine'}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Name</label><input type="text" id="pl-name" value="${esc(t.name)}" placeholder="e.g. Push, Upper A…">
    <div style="margin-top:12px">${renderGroups(t, 'plan', (i, label) => { const it = t.items[i]; return `<div class="card inner">
      <div class="row between"><b class="grow">${label ? `<span class="ss-no">${label}</span>` : ''}${esc(ex(it.exId).name)}</b>
        <button class="iconbtn" data-a="pl-up" data-i="${i}">↑</button><button class="iconbtn" data-a="pl-down" data-i="${i}">↓</button><button class="iconbtn" data-a="pl-del" data-i="${i}">✕</button></div>
      <div class="row" style="margin-top:6px">
        ${(ex(it.exId).split ? [['setsL', 'Sets left', splitCounts(it).L], ['setsR', 'Sets right', splitCounts(it).R]] : [['sets', 'Sets', it.sets]]).map(([k, l, v]) => `<div class="grow"><label style="margin-top:0">${l}</label><input type="text" inputmode="numeric" data-pl="${k}" data-i="${i}" value="${v}"></div>`).join('')}
        <div class="grow"><label style="margin-top:0">${ex(it.exId).type === 't' ? 'Seconds' : 'Reps'}</label><input type="text" inputmode="numeric" data-pl="reps" data-i="${i}" value="${it.reps ?? ''}"></div>
        ${label ? '' : `<div class="grow"><label style="margin-top:0">Rest (s)</label><input type="text" inputmode="numeric" data-pl="rest" data-i="${i}" value="${it.rest}"></div>`}
      </div>
      ${ex(it.exId).split ? '' : `<div class="row between" style="margin-top:8px"><span class="small muted">Per side (single arm/leg)</span><button class="switch ${it.uni ? 'on' : ''}" data-a="pl-uni" data-i="${i}"><i></i></button></div>`}
      ${label ? '' : `<button class="link small" data-a="ss-open" data-g="plan" data-i="${i}">＋ Superset</button>`}</div>`; })}</div>
    <div class="row"><button class="btn sec grow" data-a="pl-add">＋ Add exercise</button><button class="btn sec grow" data-a="bk-open" data-g="plan">＋ Add block</button></div>
    <button class="btn block" style="margin-top:10px" data-a="pl-save">Save routine</button>
    ${t.isNew ? '' : '<button class="btn danger block" style="margin-top:10px" data-a="pl-remove">Delete routine</button>'}`);
  sheetCtx = { plan: true }; $('#sheet').scrollTop = planScroll;
  $('#pl-name').addEventListener('input', e => { editTpl.name = e.target.value; });
}
// Wer einen eigenen One Arm Handstand angelegt hat, bekommt ihn in die Routine (samt Verlauf), sonst die eingebaute Übung
function sampleExId(id) {
  if (id !== OAH_ID) return id;
  const own = S.exercises.filter(e => isOah(e) && !e.hidden);
  if (!own.length || S.exercises.some(e => e.id === OAH_ID && !e.hidden && lastEntryFor(OAH_ID))) return id;
  return (own.find(e => lastEntryFor(e.id)) || own[0]).id;
}
const hasSample = name => S.templates.some(t => t.name === name);
function openSamplePlans() {
  const rows = SAMPLE_PLANS.map(([name, info, items], i) => `<div class="list-item"><div class="grow"><b>${esc(name)}</b> <span class="small muted">${esc(info)}</span>
      <div class="small muted clamp">${items.map(([id]) => esc(ex(sampleExId(id)).name)).join(', ')}</div></div>
      ${hasSample(name) ? '<span class="small muted">✓ added</span>' : `<button class="btn sm" data-a="add-sample" data-i="${i}" aria-label="Add ${esc(name)}">＋</button>`}</div>`).join('');
  const open = SAMPLE_PLANS.filter(([name]) => !hasSample(name)).length;
  openSheet(`<div class="sheet-head"><h2>Ready-made routines</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    ${rows}${open > 1 ? `<button class="btn block" style="margin-top:14px" data-a="add-all-samples">＋ Add all ${open}</button>` : ''}
    <div class="small muted" style="margin-top:12px">You can adjust every routine afterwards.</div>`);
}
function openBacklog() {
  if (S.active) { toast('Finish the current workout first'); return; }
  const y = new Date(Date.now() - DAY); y.setHours(18, 0, 0, 0);
  openSheet(`<div class="sheet-head"><h2>Log a past workout</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="small muted">Log a workout you've already done. The rest timer stays off.</div>
    <label>When was the workout?</label><input type="datetime-local" id="bl-date" value="${toLocalInput(y)}" max="${toLocalInput(Date.now())}">
    <div class="row wrap" style="margin-top:6px">${[1, 2, 3].map(d => `<button class="chip" data-a="bl-day" data-d="${d}">${d === 1 ? 'Yesterday' : d === 2 ? '2 days ago' : '3 days ago'}</button>`).join('')}</div>
    <label>Duration (minutes)</label><input type="text" inputmode="numeric" id="bl-dur" value="60">
    <label>Routine</label><select id="bl-plan"><option value="">Empty workout</option>${S.templates.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select>
    <button class="btn block" style="margin-top:16px" data-a="backlog-go">Continue to exercises</button>`);
}
function addSamples(list) {
  list.forEach(([name, , items]) => S.templates.push({ id: uid(), name, items: items.map(([exId, sets, reps, rest]) => ({ exId: sampleExId(exId), sets, reps, rest: rest || 90, uni: UNI.has(exId) })) }));
  save('templates'); render(); openSamplePlans(); toast(list.length === 1 ? `"${list[0][0]}" added` : `${list.length} routines added`);
}
function deletePlanNow(id) {
  const idx = S.templates.findIndex(t => t.id === id); if (idx < 0) return;
  const [removed] = S.templates.splice(idx, 1);
  save('templates'); render();
  toast(`"${removed.name}" deleted`, 5000, { label: 'Undo', fn: () => { S.templates.splice(Math.min(idx, S.templates.length), 0, removed); save('templates'); render(); } });
}

/* ---------- Woche ---------- */
const ZONES = { none: '#3a4150', low: '#ff6b6b', mid: '#ffb547', ok: '#34d399', high: '#60a5fa' };
// Wochenziel eines Muskels: eigener Wert oder Empfehlung
function targetFor(k) { const c = S.settings.targets?.[k]; return c ? { lo: c[0], hi: c[1], own: true } : { lo: MUSCLE_TARGETS[k][0], hi: MUSCLE_TARGETS[k][1], own: false }; }
// Unter dieser Satzzahl gilt ein Muskel als kaum trainiert: 4 Sätze, bei kleinem Ziel die Hälfte davon
const lowLimit = lo => Math.min(4, lo / 2);
function zone(k, n) {
  const { lo, hi } = targetFor(k);
  return n <= 0 ? 'none' : n < lowLimit(lo) ? 'low' : n < lo ? 'mid' : n <= hi ? 'ok' : 'high';
}
function renderWeek() {
  const ws = weekStart(Date.now()) + S.weekOffset * 7 * DAY, we = ws + 7 * DAY;
  const sess = S.sessions.filter(s => s.start >= ws && s.start < we);
  const isCur = S.weekOffset === 0;
  setTitle('Week', `<button class="iconbtn" data-a="science" aria-label="Info">ⓘ</button>`);
  const m = muscleSets(sess);
  let h = `<div class="row between" style="margin-bottom:12px"><button class="iconbtn" data-a="wk" data-d="-1">‹</button>
    <div style="text-align:center"><b>${isCur ? 'This week' : S.weekOffset === -1 ? 'Last week' : 'Week ' + isoWeek(ws)}</b><div class="small muted">${fmtDate(ws, { day: '2-digit', month: '2-digit' })} – ${fmtDate(we - DAY)}</div></div>
    <button class="iconbtn" data-a="wk" data-d="1" ${isCur ? 'disabled style="opacity:.3"' : ''}>›</button></div>`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  h += `<div class="card"><div class="days">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => {
    const ds = ws + i * DAY; const on = sess.some(s => s.start >= ds && s.start < ds + DAY);
    return `<div class="day ${on ? 'on' : ''} ${ds === today.getTime() ? 'today' : ''}">${d}<b>${new Date(ds).getDate()}</b></div>`; }).join('')}</div>
    <div class="stats" style="margin-top:12px"><div class="stat"><b>${sess.length}</b><span>${sess.length === 1 ? 'workout' : 'workouts'}</span></div>
    <div class="stat"><b>${sess.reduce((a, s) => a + sessHardCount(s), 0)}</b><span>hard sets</span></div>
    <div class="stat"><b>${fmtNum(Math.round(sess.reduce((a, s) => a + sessVolume(s), 0) / 100) / 10)} t</b><span>volume</span></div></div></div>`;
  h += `<div class="card"><h2>Muscles worked</h2>${bodySvg(m)}
    <div class="legend"><span><i style="background:${ZONES.none}"></i>none</span><span><i style="background:${ZONES.low}"></i>barely</span><span><i style="background:${ZONES.mid}"></i>below target</span><span><i style="background:${ZONES.ok}"></i>on target</span><span><i style="background:${ZONES.high}"></i>above</span></div></div>`;
  const inZone = z => Object.keys(MUSCLES).filter(k => zone(k, m[k]) === z);
  const none = inZone('none'), low = inZone('low'), mid = inZone('mid');
  const missChip = (k, cls) => `<span class="chip ${cls}">${MUSCLES[k]} · ${fmtNum(m[k])} of ${targetFor(k).lo}</span>`;
  h += `<div class="card"><h2>${isCur ? 'Still missing' : 'What was missing'}</h2>`;
  if (!none.length && !low.length && !mid.length) h += `<div class="chip good">Every muscle group has reached its target 👏</div>`;
  if (none.length) h += `<div class="small muted">Not trained at all</div>${none.map(k => `<span class="chip bad">${MUSCLES[k]}</span>`).join('')}`;
  if (low.length) h += `<div class="small muted" style="margin-top:8px">Barely trained</div>${low.map(k => missChip(k, 'bad')).join('')}`;
  if (mid.length) h += `<div class="small muted" style="margin-top:8px">Below target</div>${mid.map(k => missChip(k, 'warn')).join('')}`;
  h += `</div>`;
  const max = Math.max(...Object.keys(MUSCLES).map(k => targetFor(k).hi * 1.15), ...Object.values(m));
  h += `<div class="card"><div class="row between"><h2 style="margin:0">Sets per muscle</h2><button class="link small" data-a="science">Targets ⓘ</button></div>
    <div class="small muted" style="margin:4px 0 8px">🔥 Max and 💪 Solid count fully, 🌱 easy sets ${fmtNum(S.settings.easyWeight ?? 0.25)}. Secondary muscles count half.${(() => { const ez = sess.reduce((a, s) => a + sessSetCount(s) - sessHardCount(s), 0); return ez ? ` This week: ${ez} easy sets.` : ''; })()} Tap a muscle to change its target.</div>
    ${Object.entries(MUSCLES).map(([k, v]) => { const { lo, hi } = targetFor(k);
      return `<div class="bar-row muscle-row tap" data-a="target" data-m="${k}"><span>${v}</span><div class="bar"><span class="band" style="left:${lo / max * 100}%;width:${(hi - lo) / max * 100}%"></span><div style="width:${Math.min(100, m[k] / max * 100)}%;background:${ZONES[zone(k, m[k])]}"></div></div><span class="val"><b>${fmtNum(m[k])}</b> / ${lo}–${hi}</span></div>`; }).join('')}</div>`;
  if (isCur) h += renderLoadCard();
  h += `<div class="card"><h2>Workouts</h2>${sess.length ? sess.map(sessionRow).join('') : '<div class="muted small">No workouts this week.</div>'}</div>`;
  return h;
}
function targetRows() {
  return Object.entries(MUSCLES).map(([k, v]) => { const { lo, hi, own } = targetFor(k);
    return `<div class="list-item tap" data-a="target" data-m="${k}" data-back="1"><div class="grow">${v}${own ? ' <span class="tag">custom</span>' : ''}</div><b>${lo}–${hi}</b><span class="chev">›</span></div>`; }).join('');
}
function openTargets() {
  openSheet(`<div class="sheet-head"><h2>Weekly sets per muscle</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="small muted">Tap a muscle to change its target. Secondary muscles count half a set.</div>
    ${targetRows()}
    ${Object.keys(S.settings.targets || {}).length ? '<button class="btn sec block" style="margin-top:10px" data-a="targets-reset">Reset all to recommended</button>' : ''}
    <button class="link small" data-a="science">Where do these numbers come from?</button>`);
}
function openTarget(k, back) {
  const { lo, hi, own } = targetFor(k), [rl, rh, why] = MUSCLE_TARGETS[k];
  openSheet(`<div class="sheet-head"><h2>${MUSCLES[k]}: sets per week</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="row"><div class="grow"><label>From</label><input type="text" inputmode="numeric" id="tg-lo" class="big-input" value="${lo}"></div>
      <div class="grow"><label>To</label><input type="text" inputmode="numeric" id="tg-hi" class="big-input" value="${hi}"></div></div>
    <div class="note-view"><b>Recommended: ${rl}–${rh}</b><br>${why}</div>
    <button class="btn block" style="margin-top:14px" data-a="target-save">Save</button>
    ${own ? `<button class="btn sec block" style="margin-top:10px" data-a="target-reset">Use recommended (${rl}–${rh})</button>` : ''}`);
  sheetCtx = { target: k, back };
}
function setTarget(k, range) {
  const t = { ...S.settings.targets };
  if (range) t[k] = range; else delete t[k];
  S.settings.targets = t; save('settings');
  const back = sheetCtx.back; closeSheet(); render(); if (back) openTargets();
}
function showScience() {
  openSheet(`<div class="sheet-head"><h2>How many sets per week?</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="prose">
    <p><b>Short version:</b> For muscle growth, roughly <b>10–20 hard sets per muscle group per week</b> is a good general range. More sets bring more growth, but with diminishing returns. The app adjusts that range for each muscle, and you can change every target.</p>
    <p><b>What the research says</b></p>
    <ul>
      <li><b>Schoenfeld et al. 2017</b> (meta-analysis): each additional weekly set gave a bit more growth. 10+ sets per week produced more growth than fewer than 5.</li>
      <li><b>Baz-Valle et al. 2022</b> (systematic review): 12–20 sets per muscle per week as a default for trained lifters. Going above 20 showed no clear extra benefit for quads and biceps, but did for <b>triceps</b>.</li>
      <li><b>Heaselgrave et al. 2019</b>: 9, 18 or 27 weekly sets for the <b>biceps</b>. All groups grew, without a significant difference.</li>
      <li><b>Pelland et al.</b> (large meta-regression): growth keeps rising with volume, but flatter and flatter. Counting indirect sets (e.g. triceps during bench press) as half a set fit the data best, exactly like in this app.</li>
      <li><b>Campos et al. 2020</b> (muscle activation): the bench press works the <b>front delts</b> but barely the side and rear delts. The overhead press works front and side delts. That's why the app tracks the three heads separately.</li>
    </ul>
    <p><b>How the targets per muscle were set</b></p>
    <p><b>To be honest:</b> no study has found an exact optimum for every single muscle. Only the general range is well supported, plus some data for biceps, triceps and quads. The other differences follow the coaching guidelines of RP Strength and how much a muscle already works in other exercises. For forearms, traps, lower back, abs, obliques, side glutes and adductors the numbers are estimates.</p>
    <p>"Small muscle = fewer sets" is only partly true: biceps and front delts get by with less, but triceps and side delts often do well with more.</p>
    ${targetRows()}
    <p style="margin-top:14px"><b>What the colors mean</b></p>
    <ul>
      <li><span class="dot" style="background:${ZONES.low}"></span>barely trained: under 4 sets (or under half of a small target)</li>
      <li><span class="dot" style="background:${ZONES.mid}"></span>below target: works, more maintenance or slow progress</li>
      <li><span class="dot" style="background:${ZONES.ok}"></span>on target: good range for building muscle</li>
      <li><span class="dot" style="background:${ZONES.high}"></span>above target: possible, but watch your recovery</li>
    </ul>
    <p class="small muted">A "hard set" ends about 0–3 reps short of failure. With injuries or tendon issues, stay at the low end and spare the affected area.</p>
    <p class="small"><b>Sources</b><br>
    <a href="https://researchgate.net/profile/Brad-Schoenfeld/publication/305455324_Dose-response_relationship_between_weekly_resistance_training_volume_and_increases_in_muscle_mass_A_systematic_review_and_meta-analysis/links/59dc0269458515e9ab4527d6/Dose-response-relationship-between-weekly-resistance-training-volume-and-increases-in-muscle-mass-A-systematic-review-and-meta-analysis.pdf" target="_blank" rel="noopener">Schoenfeld, Ogborn & Krieger 2017, J Sports Sci</a><br>
    <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8884877/" target="_blank" rel="noopener">Baz-Valle et al. 2022, J Hum Kinet</a><br>
    <a href="https://pubmed.ncbi.nlm.nih.gov/30160627/" target="_blank" rel="noopener">Heaselgrave et al. 2019, Int J Sports Physiol Perform</a><br>
    <a href="https://sportrxiv.org/index.php/server/preprint/view/460" target="_blank" rel="noopener">Pelland et al., Resistance Training Dose Response (meta-regression)</a><br>
    <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7706677/" target="_blank" rel="noopener">Campos et al. 2020, J Hum Kinet: deltoid activation</a><br>
    <a href="https://help.rpstrength.com/hc/en-us/articles/32433236733591-Front-Delts" target="_blank" rel="noopener">RP Strength: volume guides per muscle (coaching experience, not a study)</a></p></div>`);
}
function isoWeek(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const w1 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - w1) / DAY - 3 + (w1.getDay() + 6) % 7) / 7); }
function bodySvg(m) {
  const c = k => ZONES[zone(k, m[k])];
  const base = 'rgba(255,255,255,.07)';
  const front = `<svg viewBox="0 0 100 210"><text x="50" y="207" fill="#9aa1b1" font-size="8" text-anchor="middle">front</text>
    <circle cx="50" cy="14" r="10" fill="${base}"/><rect x="45" y="23" width="10" height="8" fill="${base}"/>
    <path d="M33 32 L67 32 L64 96 L36 96 Z" fill="${base}"/>
    <path d="M44 26 L44 32 L34 33 Z" fill="${c('nacken')}"/><path d="M56 26 L56 32 L66 33 Z" fill="${c('nacken')}"/>
    <ellipse cx="24" cy="42" rx="4.5" ry="8" fill="${c('schulter_seite')}"/><ellipse cx="76" cy="42" rx="4.5" ry="8" fill="${c('schulter_seite')}"/><ellipse cx="31" cy="39.5" rx="4.5" ry="6.5" fill="${c('schulter_vorn')}"/><ellipse cx="69" cy="39.5" rx="4.5" ry="6.5" fill="${c('schulter_vorn')}"/>
    <rect x="34" y="34" width="15" height="19" rx="5" fill="${c('brust')}"/><rect x="51" y="34" width="15" height="19" rx="5" fill="${c('brust')}"/>
    <ellipse cx="24" cy="59" rx="5" ry="11" fill="${c('bizeps')}"/><ellipse cx="76" cy="59" rx="5" ry="11" fill="${c('bizeps')}"/>
    <ellipse cx="20" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/><ellipse cx="80" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/>
    <rect x="42" y="56" width="16" height="36" rx="5" fill="${c('bauch')}"/><rect x="35.5" y="57" width="5.5" height="32" rx="2.7" fill="${c('schraege_bauch')}"/><rect x="59.0" y="57" width="5.5" height="32" rx="2.7" fill="${c('schraege_bauch')}"/>
    <rect x="33" y="99" width="12" height="48" rx="6" fill="${c('quadrizeps')}"/><rect x="55" y="99" width="12" height="48" rx="6" fill="${c('quadrizeps')}"/><rect x="45.8" y="101" width="3.6" height="28" rx="1.8" fill="${c('adduktoren')}"/><rect x="50.6" y="101" width="3.6" height="28" rx="1.8" fill="${c('adduktoren')}"/>
    <ellipse cx="41" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/><ellipse cx="59" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/></svg>`;
  const back = `<svg viewBox="0 0 100 210"><text x="50" y="207" fill="#9aa1b1" font-size="8" text-anchor="middle">back</text>
    <circle cx="50" cy="14" r="10" fill="${base}"/><rect x="45" y="23" width="10" height="8" fill="${base}"/>
    <path d="M36 35 L64 35 L67 53 L33 53 Z" fill="${c('oberer_ruecken')}"/><path d="M45 25 L55 25 L66 34 L34 34 Z" fill="${c('nacken')}"/>
    <ellipse cx="24" cy="42" rx="4.5" ry="8" fill="${c('schulter_seite')}"/><ellipse cx="76" cy="42" rx="4.5" ry="8" fill="${c('schulter_seite')}"/><ellipse cx="31" cy="39.5" rx="4.5" ry="6.5" fill="${c('schulter_hinten')}"/><ellipse cx="69" cy="39.5" rx="4.5" ry="6.5" fill="${c('schulter_hinten')}"/>
    <path d="M34 54 L48 54 L48 78 L38 74 Z" fill="${c('lat')}"/><path d="M66 54 L52 54 L52 78 L62 74 Z" fill="${c('lat')}"/>
    <rect x="39" y="79" width="22" height="14" rx="4" fill="${c('unterer_ruecken')}"/>
    <ellipse cx="24" cy="59" rx="5" ry="11" fill="${c('trizeps')}"/><ellipse cx="76" cy="59" rx="5" ry="11" fill="${c('trizeps')}"/>
    <ellipse cx="20" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/><ellipse cx="80" cy="84" rx="4.5" ry="12" fill="${c('unterarme')}"/>
    <ellipse cx="35.5" cy="98" rx="3.5" ry="6.5" fill="${c('abduktoren')}"/><ellipse cx="64.5" cy="98" rx="3.5" ry="6.5" fill="${c('abduktoren')}"/><ellipse cx="43" cy="105" rx="6.8" ry="8.5" fill="${c('gesaess')}"/><ellipse cx="57" cy="105" rx="6.8" ry="8.5" fill="${c('gesaess')}"/>
    <rect x="35" y="115" width="14" height="34" rx="7" fill="${c('beinbeuger')}"/><rect x="51" y="115" width="14" height="34" rx="7" fill="${c('beinbeuger')}"/>
    <ellipse cx="41" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/><ellipse cx="59" cy="170" rx="5.5" ry="18" fill="${c('waden')}"/></svg>`;
  return `<div class="body-wrap">${front}${back}</div>`;
}

/* ---------- Fortschritt ---------- */
function metricsFor(e) {
  if (e.type === 'w') return { e1rm: ['Est. 1RM', 'kg'], max: ['Max weight', 'kg'], vol: ['Volume', 'kg'], reps: ['Max reps', 'reps'] };
  if (e.type === 'bw') return { reps: ['Max reps', 'reps'], total: ['Total reps', 'reps'], max: ['Added weight', 'kg'] };
  return { reps: ['Longest hold', 's'], total: ['Total time', 's'] };
}
function exHistory(exId, pick = sets => sets) {
  const out = [];
  for (const s of S.sessions) for (const en of s.entries) if (en.exId === exId) {
    const sets = pick(en.sets); if (!sets.length) continue;
    out.push({ t: s.start, sid: s.id, sets,
      e1rm: Math.max(...sets.map(setE1rm)), max: Math.max(...sets.map(setMaxW)),
      vol: sets.reduce((a, x) => a + setVol(x), 0), reps: Math.max(...sets.map(setMaxR)), total: sets.reduce((a, x) => a + setSumR(x), 0) });
  }
  return out;
}
function renderBodyCard() {
  const b = S.body;
  let h = `<div class="card"><div class="row between"><h2 style="margin:0">Body weight</h2><button class="btn sm" data-a="add-weight">＋ Log</button></div>`;
  if (!b.length) return h + `<div class="small muted" style="margin-top:8px">Log your weight regularly, ideally in the morning before eating. Your trend will show up here.</div></div>`;
  const cur = b[b.length - 1];
  const ago = t => { let best = null; for (const x of b) if (x.t <= t) best = x; return best; };
  const p30 = ago(cur.t - 30 * DAY) || b[0];
  const avg7 = (() => { const xs = b.filter(x => x.t > cur.t - 7 * DAY); return xs.reduce((a, x) => a + x.kg, 0) / xs.length; })();
  const diff = cur.kg - p30.kg;
  h += `<div class="stats" style="margin-top:10px"><div class="stat"><b>${fmtNum(cur.kg)}</b><span>kg now</span></div>
    <div class="stat"><b>${fmtNum(avg7)}</b><span>7-day avg</span></div>
    <div class="stat"><b style="color:${diff > 0 ? '#ffb547' : diff < 0 ? '#34d399' : 'inherit'}">${diff > 0 ? '+' : ''}${fmtNum(diff)}</b><span>kg since ${fmtDate(p30.t, { day: '2-digit', month: '2-digit' })}</span></div></div>`;
  if (b.length > 1) h += `<div class="chart">${lineChart(b.slice(-90).map(x => ({ t: x.t, y: x.kg })), 'kg', '#a78bfa')}</div>`;
  h += `<button class="link small" data-a="weight-list">All entries (${b.length})</button></div>`;
  return h;
}
function openWeightSheet() {
  const last = S.body[S.body.length - 1];
  const today = new Date(); const iso = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  openSheet(`<div class="sheet-head"><h2>Log weight</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <label>Weight (kg)</label><input type="text" inputmode="decimal" id="bw-kg" class="big-input" value="${last ? inVal(last.kg) : ''}" placeholder="e.g. 78.5">
    <label>Date</label><input type="date" id="bw-date" value="${iso}">
    <button class="btn block" style="margin-top:16px" data-a="save-weight">Save</button>`);
  setTimeout(() => { const i = $('#bw-kg'); i.focus(); i.select(); }, 250);
}
function openWeightList() {
  openSheet(`<div class="sheet-head"><h2>Weight history</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    ${S.body.slice().reverse().map(x => `<div class="list-item"><div class="grow">${fmtDate(x.t, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</div><b>${fmtNum(x.kg)} kg</b>
    <button class="iconbtn del" data-a="del-weight" data-id="${x.id}">${ICON.trash}</button></div>`).join('')}`);
}
function renderProgress() {
  setTitle('Progress');
  let h = renderBodyCard();
  const cw = weekStart(Date.now());
  const weeks = Array.from({ length: 12 }, (_, i) => { const ws = cw - (11 - i) * 7 * DAY; return { label: fmtDate(ws, { day: '2-digit', month: '2-digit' }), y: S.sessions.filter(s => s.start >= ws && s.start < ws + 7 * DAY).length }; });
  h += `<div class="card"><div class="row between"><h2 style="margin:0">Workouts per week</h2><span class="small muted">${S.sessions.length} total</span></div><div class="chart">${barChart(weeks)}</div></div>`;
  const used = [...new Set(S.sessions.slice().reverse().flatMap(s => s.entries.filter(e => e.sets.length).map(e => e.exId)))];
  if (!used.length) return h + `<div class="empty">Once you've saved workouts, you'll see your progress per exercise here.</div>`;
  if (!S.progEx || !used.includes(S.progEx)) S.progEx = used[0];
  const e = ex(S.progEx);
  // Getrennte Seiten: Verlauf je Seite und je Assistenz, sonst wären die Zeiten nicht vergleichbar
  const all = S.sessions.flatMap(s => s.entries.filter(en => en.exId === S.progEx).flatMap(en => splitSets(en.sets)));
  const split = all.some(st => st.side) && (e.split || all.some(st => st.assist)), used2 = Object.keys(ASSIST).filter(k => all.some(st => st.side === S.progSide && st.assist === k));
  if (!used2.includes(S.progAssist)) S.progAssist = '';
  const hist = exHistory(S.progEx, split ? sets => sideSets(sets, S.progSide).filter(st => !S.progAssist || st.assist === S.progAssist) : undefined), M = metricsFor(e);
  if (!M[S.progMetric]) S.progMetric = Object.keys(M)[0];
  const [, unit] = M[S.progMetric];
  h += `<div class="card"><h2>Exercises</h2><select data-f="progEx">${used.map(id => `<option value="${id}" ${id === S.progEx ? 'selected' : ''}>${esc(ex(id).name)}</option>`).join('')}</select>
    ${split ? `<div class="seg">${Object.entries(SIDE).map(([k, l]) => `<button class="${k === S.progSide ? 'on' : ''}" data-a="prog-side" data-k="${k}">${l}</button>`).join('')}</div>
      ${used2.length ? `<div class="row wrap" style="gap:0">${[['', 'All'], ...used2.map(k => [k, ASSIST[k]])].map(([k, l]) => `<button class="chip ${k === S.progAssist ? 'sel' : ''}" data-a="prog-assist" data-k="${k}">${l}</button>`).join('')}</div>` : ''}` : ''}
    ${Object.keys(M).length > 1 ? `<div class="seg">${Object.entries(M).map(([k, [l]]) => `<button class="${k === S.progMetric ? 'on' : ''}" data-a="metric" data-m="${k}">${l}</button>`).join('')}</div>` : ''}
    <div class="chart">${lineChart(hist.map(p => ({ t: p.t, y: p[S.progMetric] })), unit)}</div>`;
  if (hist.length >= 2) {
    const first = hist[0][S.progMetric], last = hist[hist.length - 1][S.progMetric];
    const diff = last - first, pct = first ? Math.round(diff / first * 100) : 0;
    h += `<div class="small" style="margin-top:6px">Since ${fmtDate(hist[0].t)}: <b style="color:${diff >= 0 ? 'var(--good)' : 'var(--bad)'}">${diff >= 0 ? '+' : ''}${fmtNum(diff)} ${unit} (${diff >= 0 ? '+' : ''}${pct} %)</b></div>`;
  }
  h += `</div>`;
  if (!hist.length) return h;
  const best = k => hist.reduce((a, p) => p[k] > a[k] ? p : a, hist[0]);
  h += `<div class="card"><h2>Records</h2><div class="stats">${Object.entries(M).slice(0, 3).map(([k, [l, u]]) => { const b = best(k); return `<div class="stat"><b>${fmtNum(b[k])}</b><span>${l}${u === 's' ? ' (s)' : ''}<br>${fmtDate(b.t)}</span></div>`; }).join('')}</div></div>`;
  h += `<div class="card"><h2>History</h2>${hist.slice(-15).reverse().map(p => `<div class="list-item tap" data-a="show-session" data-id="${p.sid}"><div class="grow"><div class="small muted">${fmtDate(p.t, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })}</div>
    <div class="small">${p.sets.map(s => setLabel(e, s)).join(' · ')}</div></div><span class="chev">›</span></div>`).join('')}</div>`;
  return h;
}
function lineChart(pts, unit, color = '#ff4757') {
  if (!pts.length) return '<div class="muted small">No data</div>';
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
  let g = `<defs><linearGradient id="bg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6b78"/><stop offset="1" stop-color="#d31334"/></linearGradient></defs>`;
  for (let i = 0; i <= max; i += Math.ceil(max / 3)) { const yy = T + (1 - i / max) * (H - T - B); g += `<line x1="${L}" x2="${W}" y1="${yy}" y2="${yy}" stroke="rgba(255,255,255,.07)"/><text x="${L - 5}" y="${yy + 3}" fill="#9aa1b1" font-size="9" text-anchor="end">${i}</text>`; }
  vals.forEach((v, i) => {
    const hh = v.y / max * (H - T - B), xx = L + i * bw + bw * .18;
    g += `<rect x="${xx}" y="${H - B - hh}" width="${bw * .64}" height="${hh}" rx="4" fill="${i === vals.length - 1 ? 'url(#bg1)' : 'rgba(255,71,87,.4)'}"/>`;
    if (i % 3 === 2 || i === vals.length - 1) g += `<text x="${xx + bw * .32}" y="${H - 7}" fill="#9aa1b1" font-size="8.5" text-anchor="middle">${v.label}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}">${g}</svg>`;
}

/* ---------- Trainingsdetails ---------- */
function showSession(id) {
  const s = S.sessions.find(x => x.id === id); if (!s) return;
  sheetCtx = { sid: id };
  openSheet(`<div class="sheet-head"><h2>${esc(s.name)}</h2><button class="iconbtn" onclick="closeSheet()">✕</button></div>
    <div class="small muted">${fmtDate(s.start, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}, ${new Date(s.start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${fmtDur(s.end - s.start)}</div>
    ${s.note ? `<div class="note-view">📝 ${esc(s.note)}</div>` : ''}
    <div class="stats" style="margin:12px 0"><div class="stat"><b>${s.entries.filter(en => en.sets.length).length}</b><span>exercises</span></div><div class="stat"><b>${sessSetCount(s)}</b><span>sets</span></div><div class="stat"><b>${fmtNum(sessVolume(s))}</b><span>kg volume</span></div></div>
    ${renderGroupsCompact(s, en => { const e = ex(en.exId); return `<div class="card inner"><b>${esc(e.name)}</b><div class="small" style="margin-top:4px">${en.sets.map((st, i) => `<span class="chip">${i + 1}. ${setLabel(e, st)}</span>`).join('') || '<span class="muted">No sets</span>'}</div>${en.sets.map((st, i) => st.note ? `<div class="small muted" style="margin-top:4px;overflow-wrap:anywhere">${i + 1}. ${esc(st.note)}</div>` : '').join('')}${en.note ? `<div class="note-view">📝 ${esc(en.note)}</div>` : ''}</div>`; })}
    <div class="row"><button class="btn sec grow" data-a="edit-session">Edit</button><button class="btn danger grow" data-a="del-session">Delete</button></div>`);
}

/* ---------- Mehr ---------- */
function renderMore() {
  setTitle('More');
  const st = S.settings;
  const custom = S.exercises.filter(e => !e.builtin);
  return `<div class="card"><h2>Settings</h2>
    <div class="list-item tap" data-a="targets"><div class="grow">Weekly sets per muscle<div class="small muted">${Object.keys(st.targets || {}).length ? `${Object.keys(st.targets).length} custom, others recommended` : 'Recommended targets for each muscle'}</div></div><span class="chev">›</span></div>
    <label>Easy sets (🌱) count toward muscle volume as</label>
    <div class="seg">${[[0, 'nothing'], [0.25, '¼ set'], [0.5, '½ set']].map(([v, l]) => `<button class="${(st.easyWeight ?? 0.25) === v ? 'on' : ''}" data-a="easy-w" data-v="${v}">${l}</button>`).join('')}</div>
    <label>Default rest (seconds)</label><input type="text" inputmode="numeric" data-f="set-defaultRest" value="${st.defaultRest}">
    <div class="list-item"><div class="grow">Sound when rest ends</div><button class="switch ${st.sound ? 'on' : ''}" data-a="toggle-sound"><i></i></button></div>
    <div class="list-item"><div class="grow">Keep screen on during workouts</div><button class="switch ${st.keepAwake !== false ? 'on' : ''}" data-a="toggle-awake"><i></i></button></div></div>
  <div class="card"><h2>Backup</h2>
    <div class="small muted">Your data only lives on this device. Export a backup regularly (e.g. to iCloud Drive) so nothing gets lost.
    ${st.lastExport ? `<br>Last backup: ${fmtDate(st.lastExport)}` : '<br>No backup yet.'}</div>
    <div class="row" style="margin-top:10px"><button class="btn grow" data-a="export">Export</button><button class="btn sec grow" data-a="import">Import</button></div>
    <input type="file" id="import-file" accept="application/json,.json" class="hidden"></div>
  <div class="card"><div class="row between"><h2 style="margin:0">Custom exercises</h2><button class="btn sm" data-a="new-ex">＋ New</button></div>
    ${custom.length ? custom.map(e => `<div class="list-item tap" data-a="edit-ex" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b><div class="small muted">${e.primary.map(m => MUSCLES[m]).join(', ')}</div></div><span class="chev">›</span></div>`).join('') : '<div class="small muted" style="margin-top:6px">There are already ' + S.exercises.length + ' exercises (gym and calisthenics). If one is missing, add it here.</div>'}
    <button class="link" data-a="all-ex" style="margin-top:6px">View all exercises</button></div>
  <div class="card"><h2>Data</h2><div class="small muted">${S.sessions.length} workouts · ${S.templates.length} routines · ${S.body.length} weight entries${S.sessions.length ? ` · since ${fmtDate(S.sessions[0].start)}` : ''}</div>
    <button class="btn danger block" style="margin-top:10px" data-a="wipe">Delete all data</button></div>
  <div class="small muted" style="text-align:center">Workout · Version ${APP_VERSION}</div>`;
}
const APP_VERSION = '1.9.0';

async function exportData() {
  const data = { app: 'workout', version: 2, exportedAt: new Date().toISOString(), exercises: S.exercises.filter(e => !e.builtin || e.hidden), templates: S.templates, sessions: S.sessions, body: S.body, settings: S.settings };
  const name = `workout-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  let ok = false;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Workout backup' }); ok = true; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!ok) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  S.settings.lastExport = Date.now(); save('settings'); render(); toast('Backup created');
}
async function importData(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'workout' || !Array.isArray(d.sessions)) throw new Error('Not a valid workout backup');
    const merge = await confirmBox(`Load backup from ${fmtDate(d.exportedAt)} with ${d.sessions.length} workouts? Existing entries with the same ID are replaced, everything else stays.`, 'Import');
    if (!merge) return;
    const byId = (arr, add) => { const m = new Map(arr.map(x => [x.id, x])); add.forEach(x => m.set(x.id, x)); return [...m.values()]; };
    S.exercises = byId(S.exercises, d.exercises || []);
    S.templates = byId(S.templates, d.templates || []);
    S.sessions = byId(S.sessions, d.sessions).sort((a, b) => a.start - b.start);
    S.body = byId(S.body, d.body || []).sort((a, b) => a.t - b.t);
    if (d.settings) S.settings = Object.assign({}, S.settings, d.settings);
    syncExercises(); rebuildEx(); await save('exercises', 'templates', 'sessions', 'body', 'settings'); render(); toast('Import complete');
  } catch (e) { toast('Import failed: ' + e.message, 4000); }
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
    $('#timer-time').textContent = 'Go!'; $('#timer-progress').style.width = '100%';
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
  else if (f === 'setnote') { S.active.entries[e.target.dataset.i].sets[e.target.dataset.j].note = v; save('active'); }
  else if (f === 'assist') {
    const { i, j } = e.target.dataset, sets = S.active.entries[i].sets, st = sets[j];
    st.assist = v;
    // noch leere spätere Sätze derselben Seite übernehmen die Auswahl
    if (v) sets.forEach((x, k) => { if (k > +j && x.side === st.side && !x.done && !x.assist) { x.assist = v; document.querySelector(`select[data-f="assist"][data-i="${i}"][data-j="${k}"]`).value = v; } });
    save('active');
  }
  else if (f === 'snote') { S.active.note = v; fitNote(e.target); save('active'); }
  else if (f === 'enote') { S.active.entries[e.target.dataset.i].note = v; fitNote(e.target); save('active'); }
  else if (f === 'sname') { S.active.name = v; save('active'); }
  else if (f === 'sdur') { const n = parseInt(v, 10); if (n > 0) { S.active.dur = n; save('active'); } }
  else if (f.startsWith('set-')) { const n = parseInt(v, 10); if (n > 0) { S.settings[f.slice(4)] = n; save('settings'); } }
});
document.addEventListener('change', e => {
  if (e.target.dataset.f === 'sstart' && e.target.value) { const t = new Date(e.target.value).getTime(); if (t && t <= Date.now()) { S.active.start = t; save('active'); render(); } else toast('The date can\'t be in the future'); }
  if (e.target.dataset.f === 'progEx') { S.progEx = e.target.value; render(); }
  if (e.target.id === 'import-file' && e.target.files[0]) { importData(e.target.files[0]); e.target.value = ''; }
  if (e.target.dataset.pl) { const it = editTpl.items[e.target.dataset.i], n = parseInt(e.target.value, 10); it[e.target.dataset.pl] = isNaN(n) ? (e.target.dataset.pl === 'reps' ? null : it[e.target.dataset.pl]) : n; if (e.target.dataset.pl === 'rest') ssMembers(editTpl, +e.target.dataset.i).forEach(x => x.rest = it.rest); }
});

const actions = {
  'start-empty': () => { if (S.active) { S.tab = 'train'; render(); return; } startSession(null); },
  'start-tpl': d => { if (S.active) { toast('A workout is already running'); S.tab = 'train'; render(); return; } startSession(S.templates.find(t => t.id === d.id)); },
  'sample-plans': openSamplePlans,
  'backlog': openBacklog,
  'bl-day': d => { const x = new Date(Date.now() - +d.d * DAY); const cur = new Date($('#bl-date').value || x); x.setHours(cur.getHours() || 18, cur.getMinutes() || 0, 0, 0); $('#bl-date').value = toLocalInput(x); },
  'backlog-go': () => {
    const v = $('#bl-date').value; const t = v ? new Date(v).getTime() : NaN;
    if (!t || t > Date.now()) return toast('Please pick a date in the past');
    const dur = parseInt($('#bl-dur').value, 10) || 60, tid = $('#bl-plan').value;
    closeSheet(); startSession(tid ? S.templates.find(x => x.id === tid) : null, t, dur);
  },
  'add-sample': d => addSamples([SAMPLE_PLANS[+d.i]]),
  'add-all-samples': () => addSamples(SAMPLE_PLANS.filter(([name]) => !hasSample(name))),
  'quick-del-plan': d => deletePlanNow(d.id),
  'toggle-set': d => toggleSet(+d.i, +d.j),
  'set-effort': d => chooseEffort(d.k),
  'add-set': d => { const en = S.active.entries[d.i];
    if (d.side) { const l = en.sets.filter(s => s.side === d.side).pop(); en.sets.push({ side: d.side, w: null, r: null, done: false, ...(l?.assist ? { assist: l.assist } : {}) }); save('active'); render(); return; }
    en.sets.push({ w: null, r: null, done: false }); save('active'); render(); },
  'del-set': d => { const en = S.active.entries[d.i]; if (en.sets.length > 1) { pendingEffort = null; if (d.side) en.sets.splice(en.sets.map(s => s.side).lastIndexOf(d.side), 1); else en.sets.pop(); save('active'); render(); } },
  'add-ex': d => { const b = d.block; openPicker(id => {
    const en = newEntry(id); addToBlock(S.active, en, b); pendingEffort = null; save('active'); render();
    setTimeout(() => document.querySelector(`[data-a="entry-menu"][data-i="${S.active.entries.indexOf(en)}"]`)?.closest('.card').scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  }); },
  'sheet-back': leaveSheet,
  'bk-open': d => openBlock(d.g, d.id),
  'bk-move': d => { moveBlock(editTpl, d.id, +d.d); drawPlanEditor(); },
  'bk-suggest': d => { $('#bk-name').value = d.n; },
  'bk-color': (d, el) => { sheetCtx.color = d.c; document.querySelectorAll('.swatch').forEach(x => x.classList.toggle('on', x === el)); },
  'bk-save': () => {
    const { grp, blockId, color, sel } = sheetCtx, o = groupObj(grp), name = $('#bk-name').value.trim();
    let b = o.blocks.find(x => x.id === blockId);
    if (!b) o.blocks.push(b = { id: uid() });
    b.name = name; b.color = color; setBlockMembers(o, b.id, sel); groupDone(grp);
  },
  'bk-del': () => { const { grp, blockId } = sheetCtx, o = groupObj(grp); o.blocks = o.blocks.filter(b => b.id !== blockId); normGroups(o); groupDone(grp); },
  'grp-check': (d, el) => {
    const on = el.getAttribute('aria-checked') !== 'true';
    d.idx.split(',').forEach(k => on ? sheetCtx.sel.add(+k) : sheetCtx.sel.delete(+k));
    el.setAttribute('aria-checked', on); el.querySelector('.check').classList.toggle('on', on);
  },
  'ss-open': d => openSuperset(d.g, +d.i),
  'ss-move': d => { moveUnit(editTpl, +d.i, +d.d); drawPlanEditor(); },
  'ss-save': () => { const { grp, i, sel } = sheetCtx; if (!sel.size && !listOf(groupObj(grp))[i].ss) return toast('Pick at least one exercise'); setSuperset(groupObj(grp), i, sel); groupDone(grp); },
  'ss-del': () => { const { grp, i } = sheetCtx; setSuperset(groupObj(grp), i, new Set()); groupDone(grp); },
  'finish': finishSession,
  'discard': () => discardSession(false),
  'entry-menu': d => entryMenu(+d.i),
  'em-uni': (d, el) => { sheetCtx.uni = !sheetCtx.uni; el.classList.toggle('on', sheetCtx.uni); },
  'em-save': () => { applyEntryMenu(); groupDone('sess'); },
  'em-ss': () => { const i = applyEntryMenu(); save('active'); render(); openSuperset('sess', i); },
  'em-block': d => {
    const i = applyEntryMenu(), a = S.active, xs = unitAt(a, i).idx.map(k => a.entries[k]);
    if ((xs[0].block || '') === d.id) return groupDone('sess');
    const from = xs[0].block, to = d.id || from; // ohne Ziel-Block: direkt hinter den bisherigen Block
    a.entries = a.entries.filter(x => !xs.includes(x));
    const last = a.entries.map(x => x.block).lastIndexOf(to);
    xs.forEach(x => { if (d.id) x.block = d.id; else delete x.block; });
    a.entries.splice(last >= 0 ? last + 1 : Math.min(i, a.entries.length), 0, ...xs);
    normGroups(a); groupDone('sess');
  },
  'em-up': () => { moveItem(S.active, applyEntryMenu(), -1); groupDone('sess'); },
  'em-down': () => { moveItem(S.active, applyEntryMenu(), 1); groupDone('sess'); },
  'em-del': async () => { const i = sheetCtx.i; if (await confirmBox('Remove exercise from this workout?', 'Remove', true)) { S.active.entries.splice(i, 1); normGroups(S.active); groupDone('sess'); } },
  'em-swap': () => { const i = sheetCtx.i; openPicker(id => { const en = S.active.entries[i]; pendingEffort = null;
    if (en.split || ex(id).split) { const n = newEntry(id); en.exId = id; en.uni = n.uni; en.sets = n.sets; delete en.note; if (n.split) en.split = true; else delete en.split; save('active'); render(); return; }
    en.exId = id; en.uni = UNI.has(id); delete en.note; en.sets.forEach(s => { s.w = null; s.w2 = null; s.done = false; }); save('active'); render(); }); },
  'pick-filter': (d, el) => { sheetCtx.filter = d.m || null; document.querySelectorAll('#pick-f .chip').forEach(c => c.classList.toggle('sel', c === el)); renderPickList(); },
  'pick': d => { const cb = sheetCtx.pickCb; closeSheet(); cb(d.id); },
  'pick-close': leaveSheet,
  'pick-new': () => { const cb = sheetCtx.pickCb; openExEditor(null, id => cb(id)); },
  'exm': d => { const e = sheetCtx.exEdit, k = d.m; if (e.primary.includes(k)) { e.primary = e.primary.filter(x => x !== k); e.secondary.push(k); } else if (e.secondary.includes(k)) e.secondary = e.secondary.filter(x => x !== k); else e.primary.push(k); sheetCtx.drawChips(); },
  'exe-cali': (d, el) => { const e = sheetCtx.exEdit; e.cali = !e.cali; el.classList.toggle('on', e.cali); },
  'exe-flag': d => {
    const e = sheetCtx.exEdit; e[d.k] = !e[d.k];
    if (d.k === 'assist' && e.assist) e.split = true; if (d.k === 'split' && !e.split) e.assist = false;
    document.querySelectorAll('[data-a="exe-flag"]').forEach(b => b.classList.toggle('on', !!e[b.dataset.k]));
  },
  'exe-hide': () => { const e = ex(sheetCtx.exEdit.id); e.hidden = !e.hidden; save('exercises'); closeSheet(); render(); toast(e.hidden ? 'Hidden' : 'Visible again'); },
  'exe-save': () => {
    const e = sheetCtx.exEdit; e.name = $('#exe-name').value.trim(); e.type = $('#exe-type').value;
    if (!e.name) return toast('Please enter a name');
    if (!e.primary.length) return toast('Please pick at least one muscle');
    const i = S.exercises.findIndex(x => x.id === e.id); if (i >= 0) S.exercises[i] = e; else S.exercises.push(e);
    rebuildEx(); save('exercises'); const after = sheetCtx.after; closeSheet(); if (after) after(e.id); else render(); toast('Exercise saved');
  },
  'exe-del': async () => {
    const id = sheetCtx.exEdit.id;
    if (S.sessions.some(s => s.entries.some(en => en.exId === id))) { const e = ex(id); e.hidden = true; save('exercises'); closeSheet(); render(); toast('Hidden (still used in past workouts)'); return; }
    if (await confirmBox('Delete exercise?', 'Delete', true)) { S.exercises = S.exercises.filter(x => x.id !== id); rebuildEx(); save('exercises'); render(); }
  },
  'new-ex': () => openExEditor(null),
  'edit-ex': d => openExEditor(d.id),
  'all-ex': () => openPicker(id => openExEditor(id)),
  'new-plan': () => openPlanEditor(null),
  'edit-plan': d => openPlanEditor(d.id),
  'pl-add': d => { const b = d.block; planScroll = $('#sheet').scrollTop; openPicker(id => { addToBlock(editTpl, { exId: id, sets: ex(id).split ? 4 : 3, reps: ex(id).type === 't' && !ex(id).assist ? 30 : 10, rest: S.settings.defaultRest, uni: UNI.has(id) }, b); drawPlanEditor(); }, drawPlanEditor); },
  'pl-uni': (d, el) => { const it = editTpl.items[+d.i]; it.uni = !it.uni; el.classList.toggle('on', it.uni); },
  'pl-del': d => { editTpl.items.splice(+d.i, 1); normGroups(editTpl); drawPlanEditor(); },
  'pl-up': d => { moveItem(editTpl, +d.i, -1); drawPlanEditor(); },
  'pl-down': d => { moveItem(editTpl, +d.i, 1); drawPlanEditor(); },
  'pl-save': () => {
    const t = editTpl; t.name = t.name.trim(); if (!t.name) return toast('Please enter a name');
    const isNew = t.isNew; delete t.isNew;
    if (isNew) S.templates.push(t); else S.templates[S.templates.findIndex(x => x.id === t.id)] = t;
    save('templates'); closeSheet(); render(); toast('Routine saved');
  },
  'pl-remove': () => { const id = editTpl.id; closeSheet(); deletePlanNow(id); },
  'wk': d => { S.weekOffset = Math.min(0, S.weekOffset + +d.d); render(true); },
  'science': showScience,
  'targets': openTargets,
  'target': d => openTarget(d.m, !!d.back),
  'target-save': () => {
    const lo = parseInt($('#tg-lo').value, 10), hi = parseInt($('#tg-hi').value, 10);
    if (!(lo >= 1) || !(hi <= 60)) return toast('Please enter numbers from 1 to 60');
    if (hi < lo) return toast('"To" must not be smaller than "From"');
    const [rl, rh] = MUSCLE_TARGETS[sheetCtx.target];
    setTarget(sheetCtx.target, lo === rl && hi === rh ? null : [lo, hi]); toast('Target saved');
  },
  'target-reset': () => setTarget(sheetCtx.target, null),
  'targets-reset': () => { const old = S.settings.targets; S.settings.targets = {}; save('settings'); render(); openTargets(); toast('Targets reset', 4000, { label: 'Undo', fn: () => { S.settings.targets = old; save('settings'); render(); if (!$('#modal').classList.contains('hidden')) openTargets(); } }); },
  'load-info': showLoadInfo,
  'load-detail': d => showLoadDetail(d.j),
  'easy-w': d => { S.settings.easyWeight = +d.v; save('settings'); render(); },
  'metric': d => { S.progMetric = d.m; render(); },
  'prog-side': d => { S.progSide = d.k; render(); },
  'prog-assist': d => { S.progAssist = d.k; render(); },
  'show-session': d => showSession(d.id),
  'add-weight': openWeightSheet,
  'save-weight': () => {
    const kg = num($('#bw-kg').value); if (!kg || kg < 20 || kg > 400) return toast('Please enter a valid weight');
    const dv = $('#bw-date').value; const d = dv ? new Date(dv + 'T08:00') : new Date();
    const isToday = new Date().toDateString() === d.toDateString();
    const t = isToday ? Date.now() : d.getTime();
    const same = S.body.findIndex(x => new Date(x.t).toDateString() === d.toDateString());
    if (same >= 0) S.body[same] = { ...S.body[same], kg, t }; else S.body.push({ id: uid(), t, kg });
    S.body.sort((a, b) => a.t - b.t); save('body'); closeSheet(); render(); toast(`${fmtNum(kg)} kg saved`);
  },
  'weight-list': openWeightList,
  'del-weight': d => { const idx = S.body.findIndex(x => x.id === d.id); const [r] = S.body.splice(idx, 1); save('body'); render(); openWeightList(); toast('Entry deleted', 4000, { label: 'Undo', fn: () => { S.body.push(r); S.body.sort((a, b) => a.t - b.t); save('body'); render(); } }); },
  'edit-session': () => {
    if (S.active) { closeSheet(); toast('Finish the current workout first'); return; }
    const s = clone(S.sessions.find(x => x.id === sheetCtx.sid));
    S.active = Object.assign(s, { editOf: s.id, entries: s.entries.map(en => ({ ...en, sets: en.sets.map(st => ({ ...st, done: true })) })) });
    save('active'); closeSheet(); S.tab = 'train'; render(true); window.scrollTo(0, 0);
  },
  'del-session': async () => { const id = sheetCtx.sid; if (await confirmBox('Delete this workout permanently?', 'Delete', true)) { S.sessions = S.sessions.filter(s => s.id !== id); save('sessions'); render(); toast('Deleted'); } },
  'export': exportData,
  'import': () => $('#import-file').click(),
  'toggle-sound': () => { S.settings.sound = !S.settings.sound; save('settings'); render(); if (S.settings.sound) { unlockAudio(); beep(); } },
  'toggle-awake': () => { S.settings.keepAwake = S.settings.keepAwake === false; save('settings'); render(); },
  'wipe': async () => {
    if (!(await confirmBox('Really delete ALL workouts, routines, weight entries and settings? This cannot be undone.', 'Delete everything', true))) return;
    S.sessions = []; S.templates = []; S.body = []; S.active = null; S.exercises = clone(DEFAULT_EXERCISES); S.settings = Object.assign({}, DEFAULT_SETTINGS);
    rebuildEx(); await save('sessions', 'templates', 'body', 'active', 'exercises', 'settings'); render(); toast('All data deleted');
  },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const fn = actions[el.dataset.a]; if (fn) fn(el.dataset, el);
});

/* ---------- Start ---------- */
load().then(() => {
  render(true); Timer.restore(); if (S.active) keepAwake();
}).catch(err => { $('#view').innerHTML = `<div class="empty">Error loading data: ${esc(err.message)}</div>`; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
