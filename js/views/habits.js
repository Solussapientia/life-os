// Habits: one row each. Tick today on the left; the last seven days sit on the right and can be corrected.
import { state, update, uid, dateKey, lastDays, weekdayLetter, habitDone, habitsDoneCount, streak, removeWithUndo } from '../store.js';
import { esc, icon, openSheet, haptic, invalid, SWATCHES, empty, cell, TICK } from '../ui.js';

function habitSheet(h) {
  const isNew = !h;
  openSheet({
    title: isNew ? 'New habit' : 'Edit habit',
    submit: isNew ? 'Add habit' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `<label class="field"><span>Habit</span>
      <input name="name" value="${esc(h?.name || '')}" placeholder="Read 20 minutes, train, meditate…" enterkeyhint="done" ${isNew ? 'data-autofocus' : ''}></label>
      <p class="sheet-text">Keep it small enough to do every day.</p>`,
    onSubmit(d, form) {
      const name = d.name.trim();
      if (!name) return invalid(form, 'name');
      update((s) => {
        if (isNew) s.habits.push({ id: uid(), name, color: SWATCHES[s.habits.length % SWATCHES.length], createdAt: Date.now() });
        else h.name = name;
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
    const month = lastDays(30, today);
    const total = state.habits.length;
    const done = habitsDoneCount(today);
    const add = `<button class="btn primary" data-action="habit-new">${icon('plus')}<span>New habit</span></button>`;
    if (!total) return `<section class="panel">${empty('habits', 'No habits yet', 'Pick one small thing to do every day, then tick it off here.', add)}</section>`;

    const best = Math.max(0, ...state.habits.map((h) => streak(h.id)));
    const weekDone = days.reduce((a, d) => a + habitsDoneCount(d), 0);

    return `
      <div class="head"><p class="head-t"><b>${done} of ${total}</b> done today</p><span class="sp"></span>${add}</div>
      <div class="strip" style="--n:3">
        ${cell({ k: 'Today', v: `${done}<small> / ${total}</small>`, bar: done / total })}
        ${cell({ k: 'This week', v: `${weekDone}<small> / ${total * 7} ticks</small>`, bar: weekDone / (total * 7) })}
        ${cell({ k: 'Longest streak right now', v: `${best}<small> day${best === 1 ? '' : 's'}</small>` })}
      </div>
      <section class="panel">
        <div class="sub">Habit<span class="sp"></span><span class="habit-n">Streak · 30 days</span>
          <span class="week" aria-hidden="true">${days.map((d) => `<span class="${d === today ? 'now' : ''}">${weekdayLetter(d)}</span>`).join('')}</span></div>
        ${state.habits.map((h) => {
          const on = habitDone(h.id, today), st = streak(h.id);
          const share = Math.round((month.filter((d) => habitDone(h.id, d)).length / 30) * 100);
          return `<div class="r habit-row ${on ? 'done' : ''}" data-key="habit-${h.id}">
            <button class="check lg" data-action="habit-toggle" data-id="${h.id}" data-date="${today}" aria-pressed="${on}" aria-label="${esc(h.name)}, today">${TICK}</button>
            <button class="r-body" data-action="habit-edit" data-id="${h.id}"><span class="r-t">${esc(h.name)}</span></button>
            <span class="habit-n"><b>${st}d</b> · ${share}%</span>
            <div class="week" aria-label="Last 7 days">${days.map((d) => `<button class="${habitDone(h.id, d) ? 'on' : ''} ${d === today ? 'now' : ''}" data-action="habit-toggle" data-id="${h.id}" data-date="${d}" aria-pressed="${habitDone(h.id, d)}" aria-label="${d}">${weekdayLetter(d)}</button>`).join('')}</div>
          </div>`;
        }).join('')}
        <p class="pf">Press a habit's name to rename or delete it. Press a day to fix a tick you missed.</p>
      </section>`;
  },

  actions: {
    'habit-new': () => habitSheet(null),
    'habit-edit'(el) { const h = state.habits.find((x) => x.id === el.dataset.id); if (h) habitSheet(h); },
    'habit-toggle'(el) { toggleHabit(el.dataset.id, el.dataset.date); },
  },
};
