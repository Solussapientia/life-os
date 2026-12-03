// Tasks: one list, filtered by when it is due and by area. Type and press Enter to add.
import { state, update, uid, dateKey, addDays, fmtDay, doneOn, sortTasks, areaInfo, removeWithUndo, PRIORITY } from '../store.js';
import { esc, icon, openSheet, haptic, invalid, seg, empty, panel, pick, TICK } from '../ui.js';

let when = 'today';
let area = ''; // '' = every area

const find = (id) => state.tasks.find((t) => t.id === id);
const areasList = () => [['personal', 'Personal'], ...state.businesses.map((b) => [b.id, b.name])];

/** One task on one line: tick, title, then area, priority and due date. Shared with the dashboard and business pages. */
export function taskRow(t, { area: showArea = true } = {}) {
  const late = !t.done && t.due && t.due < dateKey();
  return `<div class="r task ${t.done ? 'done' : ''}" data-key="task-${t.id}" data-flip>
    <button class="check" data-action="task-toggle" data-id="${t.id}" aria-pressed="${t.done}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}: ${esc(t.title)}">${TICK}</button>
    <button class="r-body" data-action="task-edit" data-id="${t.id}">
      <span class="r-t">${esc(t.title)}</span>
      ${t.prio >= 2 && !t.done ? `<span class="tag ${t.prio === 3 ? 'on' : ''}">${PRIORITY[t.prio]}</span>` : ''}
      ${showArea && t.area && t.area !== 'personal' ? `<span class="r-m">${esc(areaInfo(t.area).label)}</span>` : ''}
      ${t.due && !t.done ? `<span class="r-m fig ${late ? 'bad' : ''}">${esc(fmtDay(t.due))}</span>` : ''}
    </button>
  </div>`;
}

export function taskSheet(t, preset = {}) {
  const isNew = !t;
  const v = t || { title: '', due: preset.due ?? '', area: preset.area || 'personal', prio: 0, notes: '' };
  openSheet({
    title: isNew ? 'New task' : 'Edit task',
    submit: isNew ? 'Add task' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Task</span>
        <input name="title" value="${esc(v.title)}" placeholder="What needs doing?" enterkeyhint="done" ${isNew ? 'data-autofocus' : ''}></label>
      <div class="field-row">
        <label class="field"><span>Due</span><input type="date" name="due" value="${esc(v.due)}"></label>
        <label class="field"><span>Area</span><select name="area">${areasList()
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

const section = (key, label, list, cls = '') => (list.length
  ? `<div class="sub ${cls}" data-key="s-${key}" data-flip>${label}<span class="fig">${list.length}</span></div>${list.map((t) => taskRow(t, { area: !area })).join('')}` : '');

export default {
  title: () => 'Tasks',

  render() {
    const today = dateKey();
    const areas = areasList();
    if (area && !areas.some(([id]) => id === area)) area = '';
    const mine = state.tasks.filter((t) => !area || (t.area || 'personal') === area);
    const open = mine.filter((t) => !t.done);
    const late = sortTasks(open.filter((t) => t.due && t.due < today));
    const now = sortTasks(open.filter((t) => t.due === today));
    const later = sortTasks(open.filter((t) => t.due > today));
    const someday = sortTasks(open.filter((t) => !t.due));
    const doneToday = mine.filter((t) => doneOn(t, today));
    const done = mine.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

    let list;
    if (when === 'today') {
      list = section('late', 'Overdue', late, 'bad') + section('now', 'Due today', now) + section('fin', 'Done today', doneToday)
        || empty('tasks', 'Nothing due today', 'Type a task above and press Enter.');
    } else if (when === 'later') {
      const tomorrow = addDays(today, 1), week = addDays(today, 7);
      list = section('tom', 'Tomorrow', later.filter((t) => t.due === tomorrow))
        + section('week', 'Next 7 days', later.filter((t) => t.due > tomorrow && t.due <= week))
        + section('far', 'After that', later.filter((t) => t.due > week))
        || empty('calendar', 'Nothing scheduled', 'Tasks with a future date show up here.');
    } else if (when === 'someday') {
      list = someday.map((t) => taskRow(t, { area: !area })).join('') || empty('tasks', 'Nothing here', 'Tasks without a date live here.');
    } else {
      list = done.slice(0, 100).map((t) => taskRow(t, { area: !area })).join('') || empty('check', 'Nothing finished yet', 'Tasks you tick off collect here.');
    }

    const adds = { today: 'for today', later: 'for tomorrow', someday: 'with no date', done: 'for today' }[when];
    const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const perDay = week.map((d) => mine.filter((t) => doneOn(t, d)).length);
    const peak = Math.max(3, ...perDay);
    const everyOpen = state.tasks.filter((t) => !t.done);

    return `
      <div class="head">
        ${pick('task-when', 'when', [['today', 'Today', late.length + now.length], ['later', 'Upcoming', later.length], ['someday', 'No date', someday.length], ['done', 'Done', done.length]], when, 'When')}
        <span class="sp"></span>
        <button class="btn primary" data-action="task-new" ${area ? `data-area="${esc(area)}"` : ''}>${icon('plus')}<span>New task</span></button>
      </div>
      <div class="cols side">
        <section class="panel">
          <form class="add" data-form="task-quick" ${area ? `data-area="${esc(area)}"` : ''}>
            ${icon('plus')}
            <input name="title" placeholder="Add a task ${adds}${area ? ` in ${esc(areaInfo(area).label)}` : ''}, then press Enter" aria-label="Add a task" enterkeyhint="done" autocomplete="off">
            <kbd>↵</kbd>
          </form>
          ${list}
        </section>
        <div class="stack">
          ${areas.length > 1 ? panel('Area', area ? `<button class="link" data-action="task-area" data-area="">Show all</button>` : '<span class="aside">open tasks</span>',
            [['', 'Everything', everyOpen.length], ...areas.map(([id, label]) => [id, label, everyOpen.filter((t) => (t.area || 'personal') === id).length])]
              .map(([id, label, n]) => `<button class="r ${id === area ? 'done-not' : ''}" data-action="task-area" data-area="${esc(id)}" aria-pressed="${id === area}" data-key="area-${esc(id)}">
                <span class="mark ${id === area ? '' : 'dim'}">${id === area ? icon('check') : ''}</span><span class="r-t">${esc(label)}</span><b>${n}</b></button>`).join('')) : ''}
          ${panel('Finished this week', `<span class="aside"><b>${perDay.reduce((a, b) => a + b, 0)}</b> done</span>`,
            `<div class="pb"><div class="bars">${week.map((d, i) => `<div class="b ${d === today ? 'on' : ''}" title="${perDay[i]} done"><i style="height:${(100 * perDay[i] / peak).toFixed(1)}%"></i><span>${'SMTWTFS'[new Date(d + 'T12:00').getDay()]}</span></div>`).join('')}</div></div>`)}
        </div>
      </div>`;
  },

  actions: {
    'task-toggle'(el) {
      const t = find(el.dataset.id);
      if (!t) return;
      const done = !t.done;
      // Tick the box in place first so it animates, then let the list re-flow.
      el.closest('.task')?.classList.toggle('done', done);
      el.setAttribute('aria-pressed', done);
      haptic(done ? 12 : 6);
      update(() => { t.done = done; t.doneAt = done ? Date.now() : null; }, 380);
    },
    'task-edit'(el) { const t = find(el.dataset.id); if (t) taskSheet(t); },
    'task-new'(el) {
      const due = el.dataset.due ?? (when === 'later' ? addDays(dateKey(), 1) : when === 'someday' ? '' : dateKey());
      taskSheet(null, { due, area: el.dataset.area });
    },
    'task-when'(el) { when = el.dataset.when; haptic(4); update(() => {}); },
    'task-area'(el) { area = el.dataset.area; haptic(4); update(() => {}); },
  },

  forms: {
    'task-quick'(form, d) {
      const title = (d.title || '').trim();
      if (!title) return;
      const due = form.dataset.due ?? (when === 'later' ? addDays(dateKey(), 1) : when === 'someday' ? '' : dateKey());
      form.reset();
      haptic();
      update((s) => s.tasks.push({ id: uid(), title, due, area: form.dataset.area || 'personal', prio: 0, notes: '', done: false, doneAt: null, createdAt: Date.now() }));
    },
  },
};
