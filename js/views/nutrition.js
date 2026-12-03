// Nutrition: what was eaten on one day against the goals, meal by meal.
import { state, update, uid, dateKey, addDays, fmtDay, lastDays, weekdayShort, nutrition, num, removeWithUndo } from '../store.js';
import { esc, icon, openSheet, haptic, invalid, seg, panel, cell, meter } from '../ui.js';
import { weightPanel } from './weight.js';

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

/** Protein, carbs and fat against their goals, as three labelled bars. */
export function macroLines(t) {
  const s = state.settings;
  return [['Protein', t.p, s.protein], ['Carbs', t.c, s.carbs], ['Fat', t.f, s.fat]]
    .map(([label, v, goal]) => `<div class="line"><div class="line-t"><span>${label}</span><span class="fig"><b>${num(v)}</b> / ${goal} g</span></div>${meter(goal ? v / goal : 0)}</div>`).join('');
}

export default {
  title: () => 'Nutrition',

  render() {
    const today = dateKey();
    if (day > today) day = today;
    const s = state.settings;
    const t = nutrition(day);
    const left = s.calGoal - t.kcal;

    const meals = MEALS.map(([id, label]) => {
      const items = t.items.filter((x) => x.meal === id);
      const sum = items.reduce((a, x) => a + x.kcal, 0);
      return `<div class="sub" data-key="meal-${id}">${label}<span class="r-m fig">${sum ? `${num(sum)} kcal` : ''}</span>
          <button class="icon-btn" data-action="food-new" data-meal="${id}" aria-label="Add to ${label}">${icon('plus')}</button></div>
        ${items.map((x) => `<button class="r" data-key="food-${x.id}" data-action="food-edit" data-id="${x.id}">
          <span class="r-t">${esc(x.name)}</span>
          <span class="r-m fig">${x.p || x.c || x.f ? `P${num(x.p)} C${num(x.c)} F${num(x.f)}` : ''}</span><b>${num(x.kcal)}</b>
        </button>`).join('') || `<button class="r" data-action="food-new" data-meal="${id}"><span class="r-t faint">Nothing logged</span></button>`}`;
    }).join('');

    // The most recent distinct foods, for logging the same thing again in one press.
    const seen = new Set();
    const again = [];
    for (let i = state.foods.length - 1; i >= 0 && again.length < 8; i--) {
      const k = state.foods[i].name.toLowerCase();
      if (!seen.has(k)) { seen.add(k); again.push(state.foods[i]); }
    }

    const days = lastDays(7, today);
    const week = days.map((d) => nutrition(d).kcal);
    const max = Math.max(s.calGoal * 1.15, ...week, 1);
    const logged = week.filter(Boolean);
    const macro = (label, v, goal) => cell({ k: label, v: `${num(v)}<small> / ${goal} g</small>`, bar: goal ? v / goal : 0 });

    return `
      <div class="head">
        <div class="step">
          <button class="icon-btn" data-action="food-day" data-by="-1" aria-label="Previous day">${icon('left')}</button>
          <button class="step-l" data-action="food-day" data-by="0" title="Back to today">${esc(fmtDay(day))}</button>
          <button class="icon-btn" data-action="food-day" data-by="1" aria-label="Next day" ${day >= today ? 'disabled' : ''}>${icon('right')}</button>
        </div>
        <span class="sp"></span>
        <button class="btn primary" data-action="food-new">${icon('plus')}<span>Log food</span></button>
      </div>
      <div class="strip">
        ${cell({ k: left < 0 ? 'Calories over' : 'Calories left', v: `<span class="${left < 0 ? 'bad' : ''}">${num(Math.abs(left))}</span>`, n: `${num(t.kcal)} eaten of ${num(s.calGoal)}`, bar: s.calGoal ? t.kcal / s.calGoal : 0, over: left < 0 })}
        ${macro('Protein', t.p, s.protein)}${macro('Carbs', t.c, s.carbs)}${macro('Fat', t.f, s.fat)}
      </div>
      <div class="cols side">
        ${panel(`Meals · ${esc(fmtDay(day))}`, '', `${meals}
          ${again.length ? `<div class="sub">Log again</div><div class="pb"><div class="tags">${again
            .map((x) => `<button class="tag" data-action="food-again" data-id="${x.id}">${icon('plus')}${esc(x.name)} · ${num(x.kcal)}</button>`).join('')}</div></div>` : ''}`)}
        <div class="stack">
          ${panel('Last 7 days', `<span class="aside">${logged.length ? `average <b>${num(logged.reduce((a, b) => a + b, 0) / logged.length)}</b> kcal` : 'nothing logged yet'}</span>`,
            `<div class="pb"><div class="bars" style="--g:${(s.calGoal / max).toFixed(3)}"><i class="goal-line" title="Your goal"></i>
              ${days.map((d, i) => `<div class="b ${d === day ? 'on' : ''} ${week[i] > s.calGoal ? 'over' : ''}" title="${num(week[i])} kcal"><i style="height:${(100 * week[i] / max).toFixed(1)}%"></i><span>${weekdayShort(d)[0]}</span></div>`).join('')}
            </div></div>`)}
          ${weightPanel({ height: 130, list: true })}
        </div>
      </div>`;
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
  },
};
