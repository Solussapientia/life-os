import { state, update, uid, dateKey, addDays, fmtDay, lastDays, weekdayShort, nutrition, num, removeWithUndo } from '../store.js';
import { esc, icon, ring, clamp, openSheet, haptic, invalid, seg, empty } from '../ui.js';

let day = dateKey();

const MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack', 'Snacks']];
const mealNow = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snack'; };
const n = (v) => Math.max(0, parseFloat(String(v).replace(',', '.')) || 0);

export function foodSheet(item, preset = {}) {
  const isNew = !item;
  const v = item || { name: '', kcal: '', p: '', c: '', f: '', meal: preset.meal || mealNow() };
  const date = item?.date || preset.date || dateKey();
  openSheet({
    title: isNew ? 'Log food' : 'Edit entry',
    submit: isNew ? 'Log it' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Food</span>
        <input name="name" value="${esc(v.name)}" placeholder="Chicken bowl, latte, …" enterkeyhint="next" ${isNew ? 'data-autofocus' : ''}></label>
      <label class="field"><span>Calories</span>
        <input name="kcal" value="${esc(v.kcal)}" inputmode="numeric" pattern="[0-9]*" placeholder="0"><em>kcal</em></label>
      <div class="field"><span>Meal</span>${seg('meal', MEALS, v.meal)}</div>
      <div class="field-row three">
        <label class="field"><span>Protein</span><input name="p" value="${esc(v.p || '')}" inputmode="decimal" placeholder="0"><em>g</em></label>
        <label class="field"><span>Carbs</span><input name="c" value="${esc(v.c || '')}" inputmode="decimal" placeholder="0"><em>g</em></label>
        <label class="field"><span>Fat</span><input name="f" value="${esc(v.f || '')}" inputmode="decimal" placeholder="0"><em>g</em></label>
      </div>`,
    onSubmit(d, form) {
      const name = d.name.trim();
      if (!name) return invalid(form, 'name');
      const fields = { name, kcal: Math.round(n(d.kcal)), p: n(d.p), c: n(d.c), f: n(d.f), meal: d.meal || 'snack' };
      update((s) => {
        if (isNew) s.foods.push({ id: uid(), date, ...fields });
        else Object.assign(item, fields);
      });
    },
    onDanger: () => removeWithUndo('foods', item, 'Entry deleted'),
  });
}

/** Calories ring with the remaining number in the middle. */
export function calorieRing(total, goal, size = 148) {
  const left = goal - total;
  return `<div class="bigring" style="--s:${size}px">
    ${ring({ size, stroke: 12, value: goal ? total / goal : 0, color: left < 0 ? 'var(--rose)' : 'var(--amber)' })}
    <div class="bigring-mid"><strong>${num(Math.abs(left))}</strong><span>${left < 0 ? 'kcal over' : 'kcal left'}</span></div>
  </div>`;
}

export function macroBars(t) {
  const s = state.settings;
  return [['Protein', t.p, s.protein, 'var(--accent)'], ['Carbs', t.c, s.carbs, 'var(--blue)'], ['Fat', t.f, s.fat, 'var(--violet)']]
    .map(([label, v, goal, color]) => `<div class="macro">
      <div class="macro-top"><span>${label}</span><span><b>${num(v)}</b> / ${goal} g</span></div>
      <div class="meter"><i style="transform:scaleX(${clamp(goal ? v / goal : 0).toFixed(3)});background:${color}"></i></div>
    </div>`).join('');
}

export function waterCard(d = dateKey()) {
  const goal = state.settings.water;
  const have = state.water[d] || 0;
  const cups = Array.from({ length: Math.max(goal, have) }, (_, i) =>
    `<button class="cup ${i < have ? 'on' : ''}" data-action="water-set" data-date="${d}" data-n="${i + 1}" aria-label="${i + 1} glasses">${icon('drop')}</button>`).join('');
  return `<section class="card c-4" data-key="water">
    <header class="card-head"><h3>Water</h3><span class="muted"><b>${have}</b> / ${goal} glasses</span></header>
    <div class="cups">${cups}</div>
    <div class="btn-row">
      <button class="btn soft" data-action="water-add" data-date="${d}" data-by="-1" aria-label="Remove a glass">${icon('minus')}</button>
      <button class="btn soft grow" data-action="water-add" data-date="${d}" data-by="1">${icon('plus')}<span>Add a glass</span></button>
    </div>
  </section>`;
}

export default {
  title: () => 'Nutrition',

  render() {
    const today = dateKey();
    if (day > today) day = today;
    const s = state.settings;
    const t = nutrition(day);

    const meals = MEALS.map(([id, label]) => {
      const items = t.items.filter((x) => x.meal === id);
      const sum = items.reduce((a, x) => a + x.kcal, 0);
      return `<div class="meal" data-key="meal-${id}">
        <div class="meal-head"><h4>${label}</h4><span class="muted">${sum ? num(sum) + ' kcal' : ''}</span>
          <button class="icon-btn sm" data-action="food-new" data-meal="${id}" aria-label="Add to ${label}">${icon('plus')}</button></div>
        ${items.map((x) => `<button class="row food" data-key="food-${x.id}" data-action="food-edit" data-id="${x.id}">
          <span class="row-title">${esc(x.name)}</span>
          <span class="food-macros">${x.p || x.c || x.f ? `P ${num(x.p)} · C ${num(x.c)} · F ${num(x.f)}` : ''}</span>
          <b>${num(x.kcal)}</b>
        </button>`).join('')}
      </div>`;
    }).join('');

    // Most recent distinct foods, for one-tap logging.
    const seen = new Set();
    const recent = [];
    for (let i = state.foods.length - 1; i >= 0 && recent.length < 8; i--) {
      const k = state.foods[i].name.toLowerCase();
      if (!seen.has(k)) { seen.add(k); recent.push(state.foods[i]); }
    }

    const days = lastDays(7, today);
    const week = days.map((d) => nutrition(d).kcal);
    const max = Math.max(s.calGoal * 1.15, ...week, 1);
    const avg = week.filter(Boolean);

    return `
      <div class="page-head">
        <div class="daynav">
          <button class="icon-btn" data-action="food-day" data-by="-1" aria-label="Previous day">${icon('left')}</button>
          <button class="daynav-label" data-action="food-day" data-by="0">${esc(fmtDay(day))}</button>
          <button class="icon-btn" data-action="food-day" data-by="1" aria-label="Next day" ${day >= today ? 'disabled' : ''}>${icon('right')}</button>
        </div>
        <button class="btn primary" data-action="food-new" aria-label="Log food">${icon('plus')}<span>Log food</span></button>
      </div>
      <div class="grid">
        <section class="card c-8 summary">
          ${calorieRing(t.kcal, s.calGoal)}
          <div class="summary-side">
            <div class="kv"><div><span>Eaten</span><b>${num(t.kcal)}</b></div><div><span>Goal</span><b>${num(s.calGoal)}</b></div></div>
            ${macroBars(t)}
          </div>
        </section>
        ${waterCard(day)}
        <section class="card c-8">
          <header class="card-head"><h3>Meals</h3></header>
          ${meals}
          ${recent.length ? `<div class="recent"><span class="muted">Quick add</span><div class="chips">${recent
            .map((x) => `<button class="chip tap" data-action="food-again" data-id="${x.id}">${icon('plus')}${esc(x.name)} · ${num(x.kcal)}</button>`).join('')}</div></div>` : ''}
        </section>
        <section class="card c-4">
          <header class="card-head"><h3>Last 7 days</h3><span class="muted">${avg.length ? 'avg ' + num(avg.reduce((a, b) => a + b, 0) / avg.length) : 'no data yet'}</span></header>
          <div class="bars" style="--g:${(s.calGoal / max).toFixed(3)}">
            <i class="goal-line"></i>
            ${days.map((d, i) => `<div class="bar ${d === day ? 'on' : ''}"><i style="height:${(100 * week[i] / max).toFixed(1)}%;${week[i] > s.calGoal ? 'background:var(--rose)' : ''}"></i><span>${weekdayShort(d)[0]}</span></div>`).join('')}
          </div>
        </section>
      </div>
      ${t.items.length || state.foods.length ? '' : empty('food', 'Start your food log', 'Log what you eat and Life OS tracks calories and macros against your goals.')}`;
  },

  actions: {
    'food-new'(el) { foodSheet(null, { meal: el.dataset.meal, date: location.hash.includes('nutrition') ? day : dateKey() }); },
    'food-edit'(el) { const x = state.foods.find((f) => f.id === el.dataset.id); if (x) foodSheet(x); },
    'food-again'(el) {
      const x = state.foods.find((f) => f.id === el.dataset.id);
      if (!x) return;
      haptic();
      update((s) => s.foods.push({ ...x, id: uid(), date: day, meal: mealNow() }));
    },
    'food-day'(el) {
      const by = +el.dataset.by;
      const next = by ? addDays(day, by) : dateKey();
      if (next > dateKey() || next === day) return;
      day = next;
      haptic(4);
      update(() => {});
    },
    'water-add'(el) {
      const d = el.dataset.date || dateKey();
      haptic();
      update((s) => { s.water[d] = Math.max(0, (s.water[d] || 0) + +el.dataset.by); });
    },
    'water-set'(el) {
      const d = el.dataset.date || dateKey();
      const k = +el.dataset.n;
      haptic();
      update((s) => { s.water[d] = s.water[d] === k ? k - 1 : k; });
    },
  },
};
