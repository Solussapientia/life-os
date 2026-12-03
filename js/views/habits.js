import { state, update, uid, dateKey, lastDays, weekdayLetter, habitDone, habitsDoneCount, streak, removeWithUndo } from '../store.js';
import { esc, icon, ring, openSheet, haptic, invalid, swatches, SWATCHES, empty } from '../ui.js';

function habitSheet(h) {
  const isNew = !h;
  const v = h || { name: '', color: SWATCHES[state.habits.length % SWATCHES.length] };
  openSheet({
    title: isNew ? 'New habit' : 'Edit habit',
    submit: isNew ? 'Add habit' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Habit</span>
        <input name="name" value="${esc(v.name)}" placeholder="Read 20 minutes, train, meditate…" enterkeyhint="done" ${isNew ? 'data-autofocus' : ''}></label>
      <div class="field"><span>Colour</span>${swatches('color', v.color)}</div>`,
    onSubmit(d, form) {
      const name = d.name.trim();
      if (!name) return invalid(form, 'name');
      update((s) => {
        if (isNew) s.habits.push({ id: uid(), name, color: d.color || SWATCHES[0], createdAt: Date.now() });
        else Object.assign(h, { name, color: d.color || h.color });
      });
    },
    onDanger: () => removeWithUndo('habits', h, 'Habit deleted'),
  });
}

export function toggleHabit(id, day = dateKey()) {
  const on = !habitDone(id, day);
  haptic(on ? 12 : 6);
  update((s) => {
    const log = (s.habitLog[day] ||= {});
    if (on) log[id] = true; else delete log[id];
  });
}

export default {
  title: () => 'Habits',

  render() {
    const today = dateKey();
    const days = lastDays(7, today);
    const total = state.habits.length;
    const done = habitsDoneCount(today);
    const best = Math.max(0, ...state.habits.map((h) => streak(h.id)));

    const rows = state.habits.map((h) => {
      const st = streak(h.id);
      const month = lastDays(30, today).filter((d) => habitDone(h.id, d)).length;
      const on = habitDone(h.id, today);
      return `<div class="row habit ${on ? 'done' : ''}" data-key="habit-${h.id}" style="--hc:${esc(h.color)}">
        <button class="check big" data-action="habit-toggle" data-id="${h.id}" data-date="${today}" aria-pressed="${on}" aria-label="${esc(h.name)} today">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.500 12.600 3.600 3.600 7.400-8.200"/></svg>
        </button>
        <button class="row-main" data-action="habit-edit" data-id="${h.id}">
          <span class="row-title">${esc(h.name)}</span>
          <span class="row-meta"><span class="chip ${st ? 'hot' : ''}">${icon('flame')}${st} day${st === 1 ? '' : 's'}</span><span class="chip">${Math.round((month / 30) * 100)}% of last 30</span></span>
        </button>
        <div class="heat" aria-label="Last 28 days: ${lastDays(28, today).filter((d) => habitDone(h.id, d)).length} done" title="Last 28 days, oldest first">
          ${lastDays(28, today).map((d) => `<i class="${habitDone(h.id, d) ? 'on' : ''}"></i>`).join('')}
        </div>
        <div class="week" aria-label="Last 7 days">
          ${days.map((d) => `<button class="day ${habitDone(h.id, d) ? 'on' : ''} ${d === today ? 'today' : ''}" data-action="habit-toggle" data-id="${h.id}" data-date="${d}" aria-pressed="${habitDone(h.id, d)}" aria-label="${d}">${weekdayLetter(d)}</button>`).join('')}
        </div>
      </div>`;
    }).join('');

    return `
      <div class="page-head">
        <p>${total ? `<b>${done}</b> of ${total} done today` : 'Small things, done daily'}</p>
        <button class="btn primary" data-action="habit-new" aria-label="New habit">${icon('plus')}<span>New habit</span></button>
      </div>
      ${total ? `<div class="grid">
        <section class="card c-4 statline">
          ${ring({ size: 64, stroke: 7, value: total ? done / total : 0, color: 'var(--violet)' })}
          <div><span class="muted">Today</span><strong>${done}<small> / ${total}</small></strong></div>
        </section>
        <section class="card c-4 statline">
          <div class="stat-ic hot">${icon('flame')}</div>
          <div><span class="muted">Best current streak</span><strong>${best}<small> day${best === 1 ? '' : 's'}</small></strong></div>
        </section>
        <section class="card c-4 statline">
          <div class="stat-ic">${icon('target')}</div>
          <div><span class="muted">This week</span><strong>${days.reduce((a, d) => a + habitsDoneCount(d), 0)}<small> / ${total * 7} check-ins</small></strong></div>
        </section>
        <section class="card c-12 list">
          <div class="list-cols"><span>Habit</span><span class="heat-label">Last 4 weeks</span><span>This week</span></div>
          ${rows}
        </section>
      </div>` : `<div class="card">${empty('habits', 'Build your first habit', 'Pick one small thing to do every day. Tap it off daily and watch the streak grow.',
        `<button class="btn primary" data-action="habit-new" aria-label="New habit">${icon('plus')}<span>New habit</span></button>`)}</div>`}`;
  },

  actions: {
    'habit-new': () => habitSheet(null),
    'habit-edit'(el) { const h = state.habits.find((x) => x.id === el.dataset.id); if (h) habitSheet(h); },
    'habit-toggle'(el) { toggleHabit(el.dataset.id, el.dataset.date); },
  },
};
