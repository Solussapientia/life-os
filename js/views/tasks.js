import { state, update, uid, dateKey, addDays, fmtDay, doneOn, sortTasks, areaInfo, removeWithUndo, PRIORITY } from '../store.js';
import { esc, icon, openSheet, haptic, invalid, seg, empty } from '../ui.js';

let filter = 'today';

const find = (id) => state.tasks.find((t) => t.id === id);

/** One task row. Shared by the dashboard and business pages. */
export function taskRow(t, { area = true } = {}) {
  const today = dateKey();
  const overdue = !t.done && t.due && t.due < today;
  const a = areaInfo(t.area);
  const chips = [
    t.due ? `<span class="chip ${overdue ? 'bad' : ''}">${icon('calendar')}${esc(fmtDay(t.due))}</span>` : '',
    area ? `<span class="chip"><i class="dot" style="background:${esc(a.color)}"></i>${esc(a.label)}</span>` : '',
    t.prio ? `<span class="chip p${t.prio}">${icon('flag')}${PRIORITY[t.prio]}</span>` : '',
  ].join('');
  return `<div class="row task ${t.done ? 'done' : ''}" data-key="task-${t.id}" data-flip>
    <button class="check" data-action="task-toggle" data-id="${t.id}" aria-pressed="${t.done}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}: ${esc(t.title)}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.500 12.600 3.600 3.600 7.400-8.200"/></svg>
    </button>
    <button class="row-main" data-action="task-edit" data-id="${t.id}">
      <span class="row-title">${esc(t.title)}</span>
      ${chips ? `<span class="row-meta">${chips}</span>` : ''}
    </button>
  </div>`;
}

export function taskSheet(t, preset = {}) {
  const isNew = !t;
  const v = t || { title: '', due: preset.due ?? '', area: preset.area ?? 'personal', prio: 0, notes: '' };
  const areas = [['personal', 'Personal'], ...state.businesses.map((b) => [b.id, b.name])];
  openSheet({
    title: isNew ? 'New task' : 'Edit task',
    submit: isNew ? 'Add task' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Task</span>
        <input name="title" value="${esc(v.title)}" placeholder="What needs doing?" enterkeyhint="done" ${isNew ? 'data-autofocus' : ''}></label>
      <div class="field-row">
        <label class="field"><span>Due</span><input type="date" name="due" value="${esc(v.due)}"></label>
        <label class="field"><span>Area</span><select name="area">${areas
          .map(([id, label]) => `<option value="${esc(id)}" ${id === v.area ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
      </div>
      <div class="field"><span>Priority</span>${seg('prio', PRIORITY.map((p, i) => [i, p]), v.prio)}</div>
      <label class="field"><span>Notes</span><textarea name="notes" rows="3" placeholder="Optional">${esc(v.notes)}</textarea></label>`,
    onSubmit(d, form) {
      const title = d.title.trim();
      if (!title) return invalid(form, 'title');
      const fields = { title, due: d.due || '', area: d.area || 'personal', prio: +d.prio || 0, notes: d.notes.trim() };
      update((s) => {
        if (isNew) s.tasks.push({ id: uid(), ...fields, done: false, doneAt: null, createdAt: Date.now() });
        else Object.assign(t, fields);
      });
    },
    onDanger: () => removeWithUndo('tasks', t, 'Task deleted'),
  });
}

const group = (key, label, list, opts) =>
  list.length ? `<h3 class="group-title" data-key="g-${key}" data-flip>${label}<span>${list.length}</span></h3>${list.map((t) => taskRow(t, opts)).join('')}` : '';

export default {
  title: () => 'Tasks',

  render() {
    const today = dateKey();
    const open = state.tasks.filter((t) => !t.done);
    const overdue = sortTasks(open.filter((t) => t.due && t.due < today));
    const dueToday = sortTasks(open.filter((t) => t.due === today));
    const upcoming = sortTasks(open.filter((t) => t.due > today));
    const anytime = sortTasks(open.filter((t) => !t.due));
    const doneToday = state.tasks.filter((t) => doneOn(t, today));
    const done = state.tasks.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

    const tabs = [
      ['today', 'Today', overdue.length + dueToday.length],
      ['upcoming', 'Upcoming', upcoming.length],
      ['anytime', 'Anytime', anytime.length],
      ['done', 'Done', done.length],
    ];
    const active = tabs.findIndex((t) => t[0] === filter);

    let list = '';
    if (filter === 'today') {
      list = group('overdue', 'Overdue', overdue) + group('today', 'Today', dueToday) + group('donetoday', 'Completed today', doneToday);
      if (!list) list = empty('tasks', 'Nothing due today', 'Add a task above, or enjoy the clear runway.');
    } else if (filter === 'upcoming') {
      const tomorrow = addDays(today, 1), week = addDays(today, 7);
      list = group('tomorrow', 'Tomorrow', upcoming.filter((t) => t.due === tomorrow))
        + group('week', 'Next 7 days', upcoming.filter((t) => t.due > tomorrow && t.due <= week))
        + group('later', 'Later', upcoming.filter((t) => t.due > week));
      if (!list) list = empty('calendar', 'Nothing scheduled', 'Tasks with a future due date show up here.');
    } else if (filter === 'anytime') {
      list = anytime.map((t) => taskRow(t)).join('') || empty('tasks', 'No open tasks', 'Tasks without a due date live here.');
    } else {
      list = done.slice(0, 100).map((t) => taskRow(t)).join('') || empty('check', 'Nothing completed yet', 'Finished tasks collect here.');
    }

    const left = overdue.length + dueToday.length;
    return `
      <div class="page-head">
        <p>${left ? `<b>${left}</b> due today${overdue.length ? ` · <b class="bad">${overdue.length}</b> overdue` : ''}` : 'All clear for today'} · ${doneToday.length} completed</p>
        <button class="btn primary" data-action="task-new" aria-label="New task">${icon('plus')}<span>New task</span></button>
      </div>
      <form class="quick" data-form="task-quick">
        ${icon('plus')}
        <input name="title" placeholder="Add a task and press Enter" aria-label="Add a task" enterkeyhint="done" autocomplete="off">
        <button class="btn soft sm" type="submit">Add</button>
      </form>
      <div class="tabs" role="tablist" style="--n:${tabs.length};--i:${active}">
        ${tabs.map(([id, label, n]) => `<button role="tab" aria-selected="${id === filter}" class="${id === filter ? 'on' : ''}" data-action="task-filter" data-filter="${id}">${label}<span>${n}</span></button>`).join('')}
      </div>
      <div class="card list">${list}</div>`;
  },

  actions: {
    'task-toggle'(el) {
      const t = find(el.dataset.id);
      if (!t) return;
      const done = !t.done;
      // Flip the row in place first so the check animates, then re-flow the list.
      el.closest('.task')?.classList.toggle('done', done);
      el.setAttribute('aria-pressed', done);
      haptic(done ? 12 : 6);
      update(() => { t.done = done; t.doneAt = done ? Date.now() : null; }, 420);
    },
    'task-edit'(el) { const t = find(el.dataset.id); if (t) taskSheet(t); },
    'task-new'(el) {
      const due = el.dataset.due ?? (filter === 'today' ? dateKey() : filter === 'upcoming' ? addDays(dateKey(), 1) : '');
      taskSheet(null, { due, area: el.dataset.area });
    },
    'task-filter'(el) { filter = el.dataset.filter; haptic(4); update(() => {}); },
  },

  forms: {
    'task-quick'(form, d) {
      const title = (d.title || '').trim();
      if (!title) return;
      const area = form.dataset.area || 'personal';
      const due = form.dataset.due ?? (filter === 'upcoming' ? addDays(dateKey(), 1) : filter === 'anytime' ? '' : dateKey());
      form.reset();
      haptic();
      update((s) => s.tasks.push({ id: uid(), title, due, area, prio: 0, notes: '', done: false, doneAt: null, createdAt: Date.now() }));
    },
  },
};
