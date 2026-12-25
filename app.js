'use strict';

const KEY = 'petweight.v1';
const DAY = 86400000;

/* ---------- data ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) return JSON.parse(raw);
  const tate = { id: uid(), name: 'Tate' };
  return { pets: [tate, { id: uid() + 'x', name: 'test deleteMe' }], entries: [], lastPet: tate.id, dirty: false };
}
let db = load();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch { toast('Could not save. Phone storage may be full.'); return false; }
}

const petById = id => db.pets.find(p => p.id === id);
const currentPet = () => petById(db.lastPet) || db.pets[0];
const entriesFor = id => db.entries.filter(e => e.petId === id).sort((a, b) => a.date.localeCompare(b.date));

/* ---------- dates & numbers ---------- */
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const time = iso => Date.parse(iso + 'T00:00:00Z');
const fmtDate = iso => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(2, 4)}`;
const fmtW = w => w.toFixed(1);
const round1 = w => Math.round(w * 10) / 10;
const signed = d => { const r = round1(d); return r === 0 ? 'No change' : `${r > 0 ? '▲ +' : '▼ −'}${Math.abs(r).toFixed(1)} lb`; };

/* ---------- CSV ---------- */
const csvCell = s => /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;

function toCsv() {
  const rows = ['Pet,Date,Weight'];
  for (const p of db.pets) for (const e of entriesFor(p.id)) rows.push(`${csvCell(p.name)},${fmtDate(e.date)},${fmtW(e.weight)}`);
  return rows.join('\r\n') + '\r\n';
}

function parseCsvLine(line) {
  const out = []; let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cell); cell = ''; }
    else cell += c;
  }
  out.push(cell);
  return out.map(s => s.trim());
}

function parseDate(s) {
  let y, m, d, x;
  if ((x = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) [m, d, y] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else return null;
  if (y < 100) y += 2000;
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  const t = time(iso);
  return Number.isNaN(t) || new Date(t).getUTCDate() !== d ? null : iso;
}

function importCsv(text) {
  let added = 0, updated = 0, same = 0, bad = 0;
  const wasEmpty = !db.entries.length; // loading into an empty app needs no new backup: the file is one
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [name, ds, ws] = parseCsvLine(line);
    if (/^pet/i.test(name) && /^date$/i.test(ds)) continue;
    const date = parseDate(ds || ''), weight = round1(Number(ws));
    if (!name || !date || !(weight > 0)) { bad++; continue; }
    let pet = db.pets.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (!pet) db.pets.push(pet = { id: uid(), name });
    const old = db.entries.find(e => e.petId === pet.id && e.date === date);
    if (!old) { db.entries.push({ id: uid() + added, petId: pet.id, date, weight }); added++; }
    else if (old.weight !== weight) { old.weight = weight; updated++; }
    else same++;
  }
  if ((added || updated) && !wasEmpty) db.dirty = true;
  save();
  return `Imported: ${added} added, ${updated} updated, ${same} already there` + (bad ? `, ${bad} unreadable` : '');
}

/* ---------- UI helpers ---------- */
const $ = s => document.querySelector(s);
const view = $('#view');
const dlg = $('#dlg');

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(k => k !== null && k !== false && k !== undefined));
  return el;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

function ask({ title, body = [], ok = 'OK', danger = false, onOk }) {
  dlg.replaceChildren(h('form', {
    onsubmit: e => { e.preventDefault(); if (onOk() !== false) dlg.close(); }
  },
    h('h3', {}, title), body,
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { type: 'submit', class: danger ? 'danger' : 'primary' }, ok))));
  dlg.showModal();
}

const petChips = (selected, pick) => h('div', { class: 'chips' },
  db.pets.map(p => h('button', {
    type: 'button', 'aria-pressed': String(p.id === selected), onclick: () => pick(p.id)
  }, p.name)));

const choosePet = id => { db.lastPet = id; save(); render(); };

/* ---------- statistics ---------- */
function stats(list) {
  if (!list.length) return null;
  const last = list[list.length - 1], prev = list[list.length - 2];
  const now = time(today());
  const since = days => [...list].reverse().find(e => time(e.date) <= now - days * DAY);
  const year = list.filter(e => time(e.date) > now - 365 * DAY);
  return {
    last, prev, d90: since(90), d365: since(365),
    avg: year.length ? year.reduce((s, e) => s + e.weight, 0) / year.length : null,
    hi: list.reduce((a, b) => b.weight > a.weight ? b : a),
    lo: list.reduce((a, b) => b.weight < a.weight ? b : a),
    days: Math.round((now - time(last.date)) / DAY),
    count: list.length
  };
}

// Used by both the dashboard and the shared image, so the two always agree.
function statItems(s) {
  const change = ref => ref ? signed(s.last.weight - ref.weight) : '—';
  const from = ref => ref ? `since ${fmtDate(ref.date)}` : 'not enough history';
  return [
    ['Since last weigh-in', change(s.prev), from(s.prev)],
    ['About 90 days', change(s.d90), from(s.d90)],
    ['About a year', change(s.d365), from(s.d365)],
    ['Past-year average', s.avg === null ? '—' : `${fmtW(s.avg)} lb`, `${s.count} weigh-ins in all`],
    ['Highest', `${fmtW(s.hi.weight)} lb`, fmtDate(s.hi.date)],
    ['Lowest', `${fmtW(s.lo.weight)} lb`, fmtDate(s.lo.date)]
  ];
}

const tiles = s => h('div', { class: 'tiles' }, statItems(s).map(([label, value, detail]) =>
  h('div', { class: 'tile' }, h('span', {}, label), h('b', {}, value), h('span', {}, detail))));

/* ---------- chart ---------- */
// Monotone cubic (Fritsch–Carlson): the curve never overshoots the measured points.
function tangents(p) {
  const n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (p[i + 1].y - p[i].y) / (p[i + 1].x - p[i].x);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = d[0];
    else if (i === n - 1) m[i] = d[n - 2];
    else m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], r = Math.hypot(a, b);
    if (r > 3) { m[i] = 3 * a * d[i] / r; m[i + 1] = 3 * b * d[i] / r; }
  }
  return m;
}

function drawChart(ctx, W, H, list, c, picked) {
  ctx.clearRect(0, 0, W, H);
  ctx.font = '12px -apple-system, system-ui, sans-serif';
  const L = 34, R = 14, T = 26, B = 26;
  const ws = list.map(e => e.weight);
  let min = Math.min(...ws), max = Math.max(...ws);
  const step = [0.5, 1, 2, 5, 10, 20, 50].find(s => (max - min) / s <= 4) || 100;
  min = Math.floor((min - step / 4) / step) * step;
  max = Math.ceil((max + step / 4) / step) * step;
  const t0 = time(list[0].date), t1 = time(list[list.length - 1].date);
  const X = t => t1 === t0 ? (L + W - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R);
  const Y = w => T + (max - w) / (max - min) * (H - T - B);

  ctx.lineWidth = 1; ctx.strokeStyle = c.grid; ctx.fillStyle = c.muted;
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let v = min; v <= max + 1e-9; v += step) {
    ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(W - R, Y(v)); ctx.stroke();
    ctx.fillText(step < 1 ? v.toFixed(1) : String(v), L - 6, Y(v));
  }
  const monthYear = t => { const d = new Date(t); return `${d.getUTCMonth() + 1}/${String(d.getUTCFullYear()).slice(2)}`; };
  ctx.textBaseline = 'alphabetic';
  const ticks = t1 === t0 ? [t0] : [0, 1, 2, 3].map(i => t0 + (t1 - t0) * i / 3);
  ticks.forEach((t, i) => {
    ctx.textAlign = ticks.length === 1 ? 'center' : i === 0 ? 'left' : i === ticks.length - 1 ? 'right' : 'center';
    ctx.fillText(monthYear(t), X(t), H - 8);
  });

  const p = list.map(e => ({ x: X(time(e.date)), y: Y(e.weight), e }));
  if (p.length > 1) {
    const m = tangents(p);
    const path = () => {
      ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y);
      for (let i = 0; i < p.length - 1; i++) {
        const dx = (p[i + 1].x - p[i].x) / 3;
        ctx.bezierCurveTo(p[i].x + dx, p[i].y + m[i] * dx, p[i + 1].x - dx, p[i + 1].y - m[i + 1] * dx, p[i + 1].x, p[i + 1].y);
      }
    };
    path(); ctx.lineTo(p[p.length - 1].x, H - B); ctx.lineTo(p[0].x, H - B); ctx.closePath();
    ctx.globalAlpha = .12; ctx.fillStyle = c.series; ctx.fill(); ctx.globalAlpha = 1;
    path(); ctx.strokeStyle = c.series; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
  }

  const dot = (q, r) => {
    ctx.beginPath(); ctx.arc(q.x, q.y, r + 2, 0, 7); ctx.fillStyle = c.card; ctx.fill();
    ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 7); ctx.fillStyle = c.series; ctx.fill();
  };
  const last = p[p.length - 1];
  const high = p.reduce((a, b) => b.e.weight > a.e.weight ? b : a);
  if (p.length <= 20) p.forEach(q => dot(q, 3.5));
  dot(high, 4); dot(last, 5);

  const label = (q, text) => {
    ctx.font = '600 13px -apple-system, system-ui, sans-serif';
    const half = ctx.measureText(text).width / 2;
    ctx.fillStyle = c.ink; ctx.textAlign = 'center';
    ctx.fillText(text, Math.min(Math.max(q.x, L + half), W - half - 2), Math.max(q.y - 11, 13));
  };
  if (picked !== undefined && p[picked]) {
    const q = p[picked];
    ctx.strokeStyle = c.muted; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(q.x, T); ctx.lineTo(q.x, H - B); ctx.stroke();
    dot(q, 5);
    label({ x: q.x, y: T }, `${fmtDate(q.e.date)} · ${fmtW(q.e.weight)} lb`);
  } else {
    label(last, fmtW(last.e.weight));
    if (high !== last && Math.abs(high.x - last.x) > 44) label(high, `High ${fmtW(high.e.weight)}`);
  }
  return p;
}

function theme() {
  const s = getComputedStyle(document.documentElement);
  const v = n => s.getPropertyValue('--' + n).trim();
  return { page: v('page'), card: v('card'), ink: v('ink'), ink2: v('ink2'), muted: v('muted'), grid: v('grid'), series: v('series') };
}

function chart(list, height = 240) {
  const canvas = h('canvas', { role: 'img', 'aria-label': `Weight chart, ${list.length} weigh-ins. The Data screen lists every value.` });
  canvas.style.height = height + 'px';
  let points = [];
  const paint = picked => {
    const W = canvas.clientWidth, dpr = window.devicePixelRatio || 1;
    if (!W) return;
    canvas.width = W * dpr; canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    points = drawChart(ctx, W, height, list, theme(), picked);
  };
  const pick = ev => {
    const x = ev.clientX - canvas.getBoundingClientRect().left;
    let best = 0;
    points.forEach((q, i) => { if (Math.abs(q.x - x) < Math.abs(points[best].x - x)) best = i; });
    paint(best);
  };
  canvas.addEventListener('pointerdown', pick);
  canvas.addEventListener('pointermove', ev => { if (ev.buttons || ev.pointerType === 'mouse') pick(ev); });
  canvas.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') paint(); });
  canvas.repaint = paint;
  requestAnimationFrame(() => paint());
  return canvas;
}

/* ---------- sharing ---------- */
// The image is built before the tap, because iOS only opens the share sheet straight from a tap.
function chartImage(pet, list) {
  const W = 540, H = 604, k = 2;
  const canvas = h('canvas', { width: W * k, height: H * k });
  const ctx = canvas.getContext('2d');
  ctx.scale(k, k);
  const c = theme();
  const plot = h('canvas', { width: (W - 32) * k, height: 300 * k });
  const pctx = plot.getContext('2d');
  pctx.scale(k, k);
  drawChart(pctx, W - 32, 300, list, c);
  // Statistics cover the whole history, even when the chart shows a shorter range.
  const all = entriesFor(pet.id);
  const last = all[all.length - 1], prev = all[all.length - 2];
  ctx.fillStyle = c.card; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = c.ink; ctx.font = '700 28px -apple-system, system-ui, sans-serif';
  ctx.fillText(`${pet.name} weight`, 20, 42, W - 40);
  ctx.fillStyle = c.ink2; ctx.font = '17px -apple-system, system-ui, sans-serif';
  ctx.fillText(`${fmtW(last.weight)} lb on ${fmtDate(last.date)}` + (prev ? `  ·  ${signed(last.weight - prev.weight)}` : ''), 20, 72, W - 40);
  ctx.drawImage(plot, 16, 96, W - 32, 300);
  const cw = (W - 32 - 16) / 3;
  statItems(stats(all)).forEach(([label, value, detail], i) => {
    const x = 16 + (i % 3) * (cw + 8), y = 412 + Math.floor(i / 3) * 92;
    ctx.fillStyle = c.page; ctx.fillRect(x, y, cw, 84);
    const line = (text, font, color, dy) => { ctx.font = `${font} -apple-system, system-ui, sans-serif`; ctx.fillStyle = color; ctx.fillText(text, x + 10, y + dy, cw - 20); };
    line(label, '13px', c.ink2, 22);
    line(value, '700 22px', c.ink, 51);
    line(detail, '13px', c.ink2, 72);
  });
  return new Promise(res => canvas.toBlob(res, 'image/png'));
}

function download(file) {
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function share(file, done) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); done && done(); }
    catch (e) { if (e.name !== 'AbortError') toast('Sharing did not work. Try again.'); }
  } else { download(file); done && done(); }
}

function shareButton(pet, list, cls = '') {
  const btn = h('button', { class: cls, disabled: true }, 'Share chart');
  chartImage(pet, list).then(blob => {
    const file = new File([blob], `${pet.name.replace(/[^\w-]+/g, '-')}-weight-${list[list.length - 1].date}.png`, { type: 'image/png' });
    btn.disabled = false;
    btn.onclick = () => share(file);
  });
  return btn;
}

function exportCsv() {
  const file = new File([toCsv()], `pet-weights-${today()}.csv`, { type: 'text/csv' });
  share(file, () => { db.dirty = false; save(); render(); });
}

/* ---------- screens ---------- */
let screen = 'home', range = 'all', draft = null;

function go(name) { screen = name; render(); window.scrollTo(0, 0); }

const importButton = () => h('button', { onclick: () => $('#file').click() }, 'Import history (CSV)');

const screens = {
  home() {
    const pet = currentPet();
    const list = pet ? entriesFor(pet.id) : [];
    const s = stats(list);
    return [
      petChips(pet?.id, choosePet),
      s ? h('div', { class: 'card' },
        h('div', { class: 'hero' }, fmtW(s.last.weight), h('small', {}, ' lb')),
        h('div', { class: 'sub' }, `${fmtDate(s.last.date)} · ${s.days === 0 ? 'today' : s.days === 1 ? 'yesterday' : s.days + ' days ago'}` + (s.prev ? ` · ${signed(s.last.weight - s.prev.weight)}` : '')),
        chart(list.slice(-12), 150))
        : h('div', { class: 'card' }, h('p', {}, pet ? `No weights for ${pet.name} yet.` : 'Add a pet to start.')),
      h('div', { class: 'stack' },
        h('button', { class: 'primary', disabled: !pet, onclick: () => { draft = null; go('enter'); } }, 'Enter Weight'),
        h('div', { class: 'row' },
          h('button', { onclick: () => go('chart') }, 'Chart'),
          h('button', { onclick: () => go('data') }, 'Data'),
          h('button', { onclick: () => go('pets') }, 'Pets')),
        !db.entries.length && importButton()),
      db.dirty && h('p', { class: 'note' }, 'You have changes that are not backed up. ', h('button', { class: 'link', onclick: exportCsv }, 'Back up now')),
      s && [h('h2', {}, 'Statistics'), tiles(s)]
    ];
  },

  enter() {
    const pet = currentPet();
    const list = entriesFor(pet.id);
    const last = list[list.length - 1];
    draft ||= { date: today(), weight: last ? fmtW(last.weight) : '' };
    const weight = h('input', {
      class: 'weight', id: 'weight', inputMode: 'decimal', value: draft.weight, placeholder: '0.0', autocomplete: 'off',
      oninput: e => { draft.weight = e.target.value; }, onfocus: e => e.target.select()
    });
    const bump = d => h('button', {
      type: 'button',
      onclick: () => {
        const v = Number(weight.value.replace(',', '.')) || 0;
        draft.weight = weight.value = fmtW(Math.max(0, round1(v + d)));
      }
    }, (d > 0 ? '+' : '−') + Math.abs(d));
    const date = h('input', { type: 'date', id: 'date', value: draft.date, onchange: e => { draft.date = e.target.value; } });
    return [
      h('label', {}, 'Pet'),
      petChips(pet.id, id => { draft = { date: draft.date, weight: '' }; const l = entriesFor(id).pop(); if (l) draft.weight = fmtW(l.weight); choosePet(id); }),
      h('label', { htmlFor: 'date' }, 'Date of weighing'), date,
      h('label', { htmlFor: 'weight' }, last ? `Weight in lb (last: ${fmtW(last.weight)} on ${fmtDate(last.date)})` : 'Weight in lb'),
      weight,
      h('div', { class: 'steps' }, [-1, -0.1, 0.1, 1].map(bump)),
      h('div', { class: 'stack' }, h('button', { class: 'primary', onclick: () => confirmEntry(pet) }, 'Next'))
    ];
  },

  saved() {
    const pet = currentPet();
    const list = entriesFor(pet.id);
    return [
      h('div', { class: 'card' }, chart(list, 280)),
      h('p', { class: 'note' }, 'Tap Share chart, then Save Image to put it in Photos. Tap it again and choose Messages to text your family.'),
      h('div', { class: 'stack' },
        shareButton(pet, list, 'primary'),
        h('button', { onclick: exportCsv }, 'Back up data'),
        h('button', { onclick: () => go('home') }, 'Done'))
    ];
  },

  chart() {
    const pet = currentPet();
    const all = pet ? entriesFor(pet.id) : [];
    const days = { '6m': 183, '1y': 365 }[range];
    const list = days ? all.filter(e => time(e.date) > time(today()) - days * DAY) : all;
    return [
      petChips(pet?.id, choosePet),
      h('div', { class: 'chips' }, [['6m', '6 months'], ['1y', '1 year'], ['all', 'All']].map(([k, t]) =>
        h('button', { 'aria-pressed': String(range === k), onclick: () => { range = k; render(); } }, t))),
      h('div', { class: 'card' }, list.length ? chart(list, 320) : h('p', {}, 'No weights in this range.')),
      list.length > 0 && h('p', { class: 'note' }, 'Touch the chart to see any weigh-in.'),
      list.length > 0 && h('div', { class: 'stack' }, shareButton(pet, list))
    ];
  },

  data() {
    const rows = [...db.entries].sort((a, b) => b.date.localeCompare(a.date));
    return [
      h('div', { class: 'row' }, h('button', { onclick: exportCsv, disabled: !rows.length }, 'Export CSV'), importButton()),
      rows.length
        ? h('ul', {}, rows.map(e => h('li', {},
          h('span', {}, `${petById(e.petId).name} · ${fmtDate(e.date)}`),
          h('b', {}, fmtW(e.weight)),
          h('button', { onclick: () => editEntry(e) }, 'Edit'),
          h('button', { class: 'danger', onclick: () => deleteEntry(e) }, 'Delete'))))
        : h('p', { class: 'note' }, 'No data yet.')
    ];
  },

  pets() {
    return [
      h('ul', {}, db.pets.map(p => h('li', {},
        h('span', {}, p.name),
        h('button', { onclick: () => editPet(p) }, 'Rename'),
        h('button', { class: 'danger', onclick: () => deletePet(p) }, 'Delete')))),
      h('div', { class: 'stack' }, h('button', { class: 'primary', onclick: () => editPet() }, 'Add pet'))
    ];
  }
};

const titles = { home: 'Pet Weight', enter: 'Enter Weight', saved: 'Saved', chart: 'Chart', data: 'Weight Data', pets: 'Pets' };

function render() {
  $('#title').textContent = titles[screen];
  $('#back').hidden = screen === 'home';
  view.replaceChildren(...screens[screen]().flat().filter(Boolean));
}

/* ---------- actions ---------- */
function readWeight(text) {
  const w = round1(Number(String(text).trim().replace(',', '.')));
  return w > 0 && w < 1000 ? w : null;
}

function confirmEntry(pet) {
  const weight = readWeight(draft.weight);
  if (weight === null) return toast('Enter a weight above 0.');
  if (!draft.date) return toast('Choose a date.');
  const date = draft.date;
  const old = db.entries.find(e => e.petId === pet.id && e.date === date);
  ask({
    title: 'Do you want to enter this data?',
    body: [
      h('div', { class: 'big' }, `${pet.name}, ${fmtDate(date)}, ${fmtW(weight)}`),
      old && h('p', { class: 'note' }, `This replaces ${fmtW(old.weight)} already entered for that date.`),
      date > today() && h('p', { class: 'note' }, 'That date is in the future.')
    ],
    ok: 'Accept',
    onOk() {
      if (old) old.weight = weight;
      else db.entries.push({ id: uid(), petId: pet.id, date, weight });
      db.dirty = true;
      if (save()) { draft = null; go('saved'); }
    }
  });
}

function editEntry(entry) {
  const date = h('input', { type: 'date', value: entry.date, required: true });
  const weight = h('input', { inputMode: 'decimal', value: fmtW(entry.weight) });
  ask({
    title: `Edit ${petById(entry.petId).name}`,
    body: [h('label', {}, 'Date'), date, h('label', {}, 'Weight (lb)'), weight],
    ok: 'Save',
    onOk() {
      const w = readWeight(weight.value);
      if (w === null || !date.value) { toast('Enter a date and a weight above 0.'); return false; }
      if (db.entries.some(e => e !== entry && e.petId === entry.petId && e.date === date.value)) { toast('There is already a weight for that date.'); return false; }
      entry.date = date.value; entry.weight = w; db.dirty = true; save(); render();
    }
  });
}

function deleteEntry(entry) {
  ask({
    title: 'Delete this weigh-in?',
    body: [h('div', { class: 'big' }, `${petById(entry.petId).name}, ${fmtDate(entry.date)}, ${fmtW(entry.weight)}`)],
    ok: 'Delete', danger: true,
    onOk() { db.entries = db.entries.filter(e => e !== entry); db.dirty = true; save(); render(); }
  });
}

function editPet(pet) {
  const name = h('input', { value: pet?.name || '', maxLength: 40, placeholder: 'Pet name' });
  ask({
    title: pet ? 'Rename pet' : 'Add pet',
    body: [name], ok: 'Save',
    onOk() {
      const n = name.value.trim();
      if (!n) { toast('Enter a name.'); return false; }
      if (db.pets.some(p => p !== pet && p.name.toLowerCase() === n.toLowerCase())) { toast('That name is already used.'); return false; }
      if (pet) { pet.name = n; db.dirty = true; }
      else { const p = { id: uid(), name: n }; db.pets.push(p); db.lastPet = p.id; }
      save(); render();
    }
  });
}

function deletePet(pet) {
  const count = entriesFor(pet.id).length;
  ask({
    title: `Delete ${pet.name}?`,
    body: [h('p', {}, count ? `This also permanently deletes ${count} weigh-in${count === 1 ? '' : 's'}.` : 'This pet has no weigh-ins.')],
    ok: 'Delete', danger: true,
    onOk() {
      db.pets = db.pets.filter(p => p !== pet);
      db.entries = db.entries.filter(e => e.petId !== pet.id);
      if (count) db.dirty = true;
      save(); render();
    }
  });
}

/* ---------- start ---------- */
$('#back').addEventListener('click', () => { draft = null; go('home'); });
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  const msg = importCsv(await f.text());
  e.target.value = '';
  render(); toast(msg);
});
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => document.querySelectorAll('#view canvas').forEach(c => c.repaint()), 150);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
if (navigator.storage?.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
