// Weight: log sheet, dashboard tile and the progress graph (used on the dashboard and Nutrition).
import { state, update, uid, dateKey, addDays, parseKey, fmtDay, unit, fromKg, toKg, fmtWeight, weighIns, removeWithUndo } from '../store.js';
import { esc, icon, clamp, openSheet, invalid, haptic, empty } from '../ui.js';

let range = '3m';
const RANGES = [['1m', '1M', 30, 'month'], ['3m', '3M', 91, '3 months'], ['1y', '1Y', 365, 'year'], ['all', 'All', 0, '']];

const dayNum = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const fmtAxis = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fmtAxisYear = new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' });
const fmtTip = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export function weightSheet(entry) {
  const isNew = !entry;
  const last = weighIns().at(-1);
  const u = unit();
  openSheet({
    title: isNew ? 'Log weight' : 'Edit weigh-in',
    submit: isNew ? 'Log it' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Weight</span>
        <input name="value" value="${entry ? fmtWeight(entry.kg) : ''}" inputmode="decimal" placeholder="${last ? fmtWeight(last.kg) : '0.0'}" enterkeyhint="done" ${isNew ? 'data-autofocus' : ''}><em>${u}</em></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${entry?.date || dateKey()}" max="${dateKey()}"></label>`,
    onSubmit(d, form) {
      const v = parseFloat(String(d.value).replace(',', '.'));
      if (!(v > 0 && v < 1500)) return invalid(form, 'value');
      const date = d.date && d.date <= dateKey() ? d.date : dateKey();
      update((s) => {
        // One weigh-in per day: a new one for the same date replaces the old.
        s.weights = s.weights.filter((w) => w === entry || w.date !== date);
        if (entry) Object.assign(entry, { date, kg: toKg(v) });
        else s.weights.push({ id: uid(), date, kg: toKg(v) });
      });
    },
    onDanger: () => removeWithUndo('weights', entry, 'Weigh-in deleted'),
  });
}

/** Change between the first and last weigh-in of a list, in display units. */
function change(pts) {
  if (pts.length < 2) return null;
  const a = fromKg(pts[0].kg), b = fromKg(pts.at(-1).kg);
  const goal = state.settings.weightGoal ? fromKg(state.settings.weightGoal) : null;
  const diff = b - a;
  const toward = goal == null || Math.abs(diff) < 0.05 ? null : Math.abs(b - goal) < Math.abs(a - goal);
  return { diff, toward };
}
const changeChip = (c, label) => {
  if (!c) return '';
  const flat = Math.abs(c.diff) < 0.05;
  const cls = c.toward == null ? '' : c.toward ? 'good' : 'bad';
  return `<span class="chip ${cls}">${flat ? '' : icon(c.diff < 0 ? 'down' : 'up')}${flat ? 'No change' : `${Math.abs(c.diff).toFixed(1)} ${unit()}`}${label ? ` · ${label}` : ''}</span>`;
};

function niceStep(raw) {
  for (const s of [0.5, 1, 2, 5, 10, 20, 50, 100]) if (s >= raw) return s;
  return 200;
}

function chart(pts, height) {
  const u = unit();
  const goal = state.settings.weightGoal ? fromKg(state.settings.weightGoal) : null;
  const vals = pts.map((p) => fromKg(p.kg));
  let lo = Math.min(...vals, goal ?? Infinity), hi = Math.max(...vals, goal ?? -Infinity);
  const span = Math.max(hi - lo, u === 'kg' ? 1.5 : 3);
  const mid = (lo + hi) / 2;
  lo = mid - span * 0.68; hi = mid + span * 0.68;

  const d0 = dayNum(pts[0].date), d1 = Math.max(dayNum(dateKey()), dayNum(pts.at(-1).date));
  const X = (p) => (d1 === d0 || pts.length === 1 ? 50 : ((dayNum(p.date) - d0) / (d1 - d0)) * 100);
  const Y = (v) => ((v - lo) / (hi - lo)) * 100;

  const xy = pts.map((p, i) => [+X(p).toFixed(2), +Y(vals[i]).toFixed(2)]);
  // A soft curve through the points: each segment eases out of one weigh-in and into the next, never overshooting either.
  const line = xy.map(([x, y], i) => {
    const yy = (100 - y).toFixed(2);
    if (!i) return `M${x} ${yy}`;
    const [px, py] = xy[i - 1], mx = ((px + x) / 2).toFixed(2);
    return `C${mx} ${(100 - py).toFixed(2)} ${mx} ${yy} ${x} ${yy}`;
  }).join('');
  const area = `${line}L${xy.at(-1)[0]} 100L${xy[0][0]} 100Z`;
  const step = niceStep((hi - lo) / 5);
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const [lx, ly] = xy.at(-1);
  const data = pts.map((p, i) => [xy[i][0], xy[i][1], fmtTip.format(parseKey(p.date)), `${vals[i].toFixed(1)} ${u}`]);
  const midDate = new Date((d0 + (d1 - d0) / 2) * 864e5 + 432e5);
  const longSpan = d1 - d0 > 200;
  const axis = (d) => (longSpan ? fmtAxisYear : fmtAxis).format(d);

  return `<div class="wchart" style="--h:${height}px">
    <div class="wc-y" aria-hidden="true">${ticks.map((v) => `<span style="bottom:${Y(v).toFixed(2)}%">${Number.isInteger(step) ? v : v.toFixed(1)}</span>`).join('')}</div>
    <div class="wc-plot" data-points="${esc(JSON.stringify(data))}" role="img" aria-label="Weight over time, from ${esc(data[0][3])} to ${esc(data.at(-1)[3])}">
      ${ticks.map((v) => `<i class="wc-grid" style="bottom:${Y(v).toFixed(2)}%"></i>`).join('')}
      ${goal != null ? `<i class="wc-goal ${Math.abs(vals[0] - goal) > Math.abs(vals.at(-1) - goal) ? 'left' : ''}" style="bottom:${Y(goal).toFixed(2)}%"><span>Goal ${+goal.toFixed(1)}</span></i>` : ''}
      <svg class="wc-svg" data-key="line-${range}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="wc-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.2"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient></defs>
        ${pts.length > 1 ? `<path class="wc-area" d="${area}"/><path class="wc-line" d="${line}" vector-effect="non-scaling-stroke"/>` : ''}
      </svg>
      ${pts.length > 1 && pts.length <= 14 ? xy.slice(0, -1).map(([x, y]) => `<i class="wc-dot sm" style="left:${x}%;bottom:${y}%"></i>`).join('') : ''}
      <i class="wc-dot end" style="left:${lx}%;bottom:${ly}%"></i>
      <div class="wc-live" data-live><i class="wc-cross"></i><i class="wc-dot wc-hover"></i><div class="wc-tip"><b></b><span></span></div></div>
    </div>
    <div class="wc-x" aria-hidden="true">${pts.length > 1 && d1 > d0
      ? `<span>${axis(parseKey(pts[0].date))}</span>${d1 - d0 > 5 ? `<span>${axis(midDate)}</span>` : ''}<span>Today</span>`
      : `<span></span><span>${esc(fmtDay(pts[0].date))}</span><span></span>`}</div>
  </div>`;
}

/** The weight card. `list` adds the recent weigh-ins (tap one to edit it). */
export function weightCard(cls = 'c-8', { height = 190, list = false } = {}) {
  const all = weighIns();
  const u = unit();
  const logBtn = `<button class="btn soft sm" data-action="weight-new" aria-label="Log weight">${icon('plus')}<span>Log</span></button>`;
  if (!all.length) {
    return `<section class="card ${cls} weight" data-key="weight">
      <header class="card-head"><h3>Weight</h3></header>
      ${empty('trend', 'Track your weight', 'Log a weigh-in and your progress graph appears here.', `<button class="btn primary" data-action="weight-new">${icon('plus')}<span>Log weight</span></button>`)}
    </section>`;
  }
  const r = RANGES.find((x) => x[0] === range);
  const today = dateKey();
  const pts = r[2] ? all.filter((w) => w.date >= addDays(today, -r[2])) : all;
  const last = all.at(-1);
  const goal = state.settings.weightGoal;
  const toGoal = goal ? fromKg(last.kg) - fromKg(goal) : null;

  return `<section class="card ${cls} weight" data-key="weight">
    <header class="card-head"><h3>Weight</h3>${logBtn}</header>
    <div class="w-top">
      <div class="w-now"><strong>${fmtWeight(last.kg)}<small> ${u}</small></strong><span class="muted">${esc(fmtDay(last.date))}</span></div>
      <div class="w-chips">
        ${changeChip(change(pts), r[3] ? `past ${r[3]}` : 'all time')}
        ${toGoal == null ? '' : Math.abs(toGoal) < 0.05 ? `<span class="chip good">${icon('check')}Goal reached</span>` : `<span class="chip">${icon('target')}${Math.abs(toGoal).toFixed(1)} ${u} to goal</span>`}
      </div>
      <div class="tabs mini" role="tablist" aria-label="Time range" style="--n:${RANGES.length};--i:${RANGES.indexOf(r)}">
        ${RANGES.map(([id, label]) => `<button role="tab" aria-selected="${id === range}" class="${id === range ? 'on' : ''}" data-action="weight-range" data-range="${id}">${label}</button>`).join('')}
      </div>
    </div>
    ${pts.length ? chart(pts, height) : `<p class="muted pad w-none" style="min-height:${height + 26}px">No weigh-ins in this range. Try a longer one, or log today's weight.</p>`}
    ${list ? `<div class="w-list"><span class="muted">Recent weigh-ins</span>${[...all].reverse().slice(0, 5).map((w, i, arr) => {
      const prev = arr[i + 1];
      const d = prev ? fromKg(w.kg) - fromKg(prev.kg) : 0;
      return `<button class="row food" data-key="w-${w.id}" data-action="weight-edit" data-id="${w.id}">
        <span class="row-title">${esc(fmtDay(w.date))}</span>
        <span class="food-macros">${prev && Math.abs(d) >= 0.05 ? `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}` : ''}</span>
        <b>${fmtWeight(w.kg)} ${u}</b></button>`;
    }).join('')}</div>` : ''}
  </section>`;
}

/** Dashboard tile: latest weight and the 30-day change. Tapping it logs a weigh-in. */
export function weightTile() {
  const all = weighIns();
  const last = all.at(-1);
  const month = all.filter((w) => w.date >= addDays(dateKey(), -30));
  const c = change(month);
  const sub = !last ? 'Tap to log' : c && Math.abs(c.diff) >= 0.05 ? `${c.diff < 0 ? '−' : '+'}${Math.abs(c.diff).toFixed(1)} ${unit()} in 30 days` : `Logged ${fmtDay(last.date).toLowerCase()}`;
  return `<button class="tile c-3" data-action="weight-new" aria-label="Log weight">
    <div class="tile-top"><span>Weight</span><i class="tile-plus">${icon('plus')}</i></div>
    <strong>${last ? fmtWeight(last.kg) : '–'}<em> ${unit()}</em></strong><small>${esc(sub)}</small></button>`;
}

/* ---------- hover / touch readout: a crosshair snaps to the nearest weigh-in ---------- */
let active = null, hideTimer;
function clearProbe() { active?.querySelector('.wc-live')?.classList.remove('probing'); active = null; }
function probe(e) {
  const plot = e.target.closest?.('.wc-plot');
  if (!plot) { if (active && e.pointerType === 'mouse') clearProbe(); return; }
  clearTimeout(hideTimer);
  if (plot.__src !== plot.dataset.points) { plot.__src = plot.dataset.points; plot.__pts = JSON.parse(plot.__src); }
  const pts = plot.__pts;
  const box = plot.getBoundingClientRect();
  const fx = ((e.clientX - box.left) / box.width) * 100;
  let best = pts[0];
  for (const p of pts) if (Math.abs(p[0] - fx) < Math.abs(best[0] - fx)) best = p;
  const cross = plot.querySelector('.wc-cross'), dot = plot.querySelector('.wc-hover'), tip = plot.querySelector('.wc-tip');
  cross.style.left = dot.style.left = best[0] + '%';
  dot.style.bottom = best[1] + '%';
  tip.firstChild.textContent = best[3];
  tip.lastChild.textContent = best[2];
  const half = tip.offsetWidth / 2;
  tip.style.left = clamp((best[0] / 100) * box.width, half - 36, box.width - half) + 'px';
  if (best[1] > 72) { tip.style.bottom = ''; tip.style.top = `calc(${100 - best[1]}% + 14px)`; }
  else { tip.style.top = ''; tip.style.bottom = `calc(${best[1]}% + 14px)`; }
  if (active && active !== plot) clearProbe();
  if (plot.__best !== best && e.pointerType !== 'mouse') haptic(3);
  plot.__best = best;
  active = plot;
  plot.querySelector('.wc-live').classList.add('probing');
}
document.addEventListener('pointermove', probe, { passive: true });
document.addEventListener('pointerdown', probe, { passive: true });
for (const type of ['pointerup', 'pointercancel']) {
  document.addEventListener(type, (e) => { if (active && e.pointerType !== 'mouse') hideTimer = setTimeout(clearProbe, 1600); }, { passive: true });
}

export default {
  actions: {
    'weight-new': () => weightSheet(null),
    'weight-edit'(el) { const w = state.weights.find((x) => x.id === el.dataset.id); if (w) weightSheet(w); },
    'weight-range'(el) { range = el.dataset.range; haptic(4); update(() => {}); },
  },
};
