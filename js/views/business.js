import { state, update, uid, dateKey, monthKey, fmtDay, totals, money, sortTasks, removeWithUndo } from '../store.js';
import { esc, icon, openSheet, invalid, seg, SWATCHES, empty, panel, cell, meter } from '../ui.js';
import { taskRow } from './tasks.js';
import { clipsData } from '../clips.js';
import { summarise, compact } from '../clips-math.js';

const find = (id) => state.businesses.find((b) => b.id === id);
const amount = (v) => Math.max(0, parseFloat(String(v).replace(/[^0-9.,]/g, '').replace(',', '.')) || 0);
const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'long' });
const monthShort = new Intl.DateTimeFormat(undefined, { month: 'short' });

function bizSheet(b) {
  const isNew = !b;
  const v = b || { name: '', color: SWATCHES[(state.businesses.length + 1) % SWATCHES.length], goal: '' };
  openSheet({
    title: isNew ? 'New business' : 'Edit business',
    submit: isNew ? 'Create' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Name</span>
        <input name="name" value="${esc(v.name)}" placeholder="Company or project name" enterkeyhint="next" ${isNew ? 'data-autofocus' : ''}></label>
      <label class="field"><span>Monthly revenue goal</span>
        <input name="goal" value="${esc(v.goal || '')}" inputmode="decimal" placeholder="Optional"></label>
`,
    onSubmit(d, form) {
      const name = d.name.trim();
      if (!name) return invalid(form, 'name');
      const fields = { name, goal: amount(d.goal), color: v.color };
      if (isNew) {
        const id = uid();
        update((s) => s.businesses.push({ id, ...fields, notes: '' }));
        location.hash = '#/business/' + id;
      } else update(() => Object.assign(b, fields));
    },
    onDanger() {
      removeWithUndo('businesses', b, 'Business deleted');
      location.hash = '#/business';
    },
  });
}

function txnSheet(t, preset = {}) {
  const isNew = !t;
  const v = t || { type: preset.type || 'in', amount: '', label: '', date: dateKey() };
  openSheet({
    title: isNew ? 'Add transaction' : 'Edit transaction',
    submit: isNew ? 'Add' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <div class="field"><span>Type</span>${seg('type', [['in', 'Income'], ['out', 'Expense']], v.type)}</div>
      <label class="field"><span>Amount</span>
        <input name="amount" value="${esc(v.amount)}" inputmode="decimal" placeholder="0" enterkeyhint="next" ${isNew ? 'data-autofocus' : ''}></label>
      <label class="field"><span>Description</span><input name="label" value="${esc(v.label)}" placeholder="Client invoice, software, ads…" enterkeyhint="done"></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${esc(v.date)}"></label>`,
    onSubmit(d, form) {
      const amt = amount(d.amount);
      if (!amt) return invalid(form, 'amount');
      const fields = { type: d.type === 'out' ? 'out' : 'in', amount: amt, label: d.label.trim(), date: d.date || dateKey() };
      update((s) => {
        if (isNew) s.txns.push({ id: uid(), biz: preset.biz, ...fields });
        else Object.assign(t, fields);
      });
    },
    onDanger: () => removeWithUndo('txns', t, 'Transaction deleted'),
  });
}

const mark = (b, cls = '') => `<span class="mark ${cls}">${esc(b.name.trim()[0]?.toUpperCase() || '?')}</span>`;
const openFor = (id) => state.tasks.filter((x) => x.area === id && !x.done).length;

/** Every business on one line each, with this month's money. */
function listView() {
  const add = `<button class="btn primary" data-action="biz-new">${icon('plus')}<span>New business</span></button>`;
  const data = clipsData();
  const clips = data ? summarise(data, { days: 7 }) : null;
  const clipsRow = `<a class="r" href="#/clips" data-key="clips-row"><span class="mark">${icon('play')}</span>
    <span class="two"><span>Clip stats</span><small>${clips ? `${data.accounts.length} channel${data.accounts.length === 1 ? '' : 's'} through Post for Me` : 'Views and engagement for your clipping channels'}</small></span>
    ${clips ? `${clips.broken.length ? `<span class="tag bad bad">${clips.broken.length} failing</span>` : ''}<span class="r-m">${clips.total.clips} clips, 7 days</span><b>${compact(clips.total.views)} views</b>` : ''}${icon('right')}</a>`;
  if (!state.businesses.length) {
    return `<section class="panel">${empty('briefcase', 'No businesses yet', 'Add one to track its income, costs, goal and tasks in one place.', add)}</section>
      <section class="panel">${clipsRow}</section>`;
  }
  const all = totals();
  return `
    <div class="head"><p class="head-t">${monthLabel.format(new Date())} · <b>${money(all.net)}</b> net across ${state.businesses.length}</p><span class="sp"></span>${add}</div>
    <div class="strip" style="--n:3">
      ${cell({ k: 'Income this month', v: money(all.inc) })}
      ${cell({ k: 'Costs this month', v: money(all.out) })}
      ${cell({ k: 'Net this month', v: `<span class="${all.net < 0 ? 'bad' : ''}">${money(all.net)}</span>` })}
    </div>
    <section class="panel">
      <div class="sub">Business<span class="r-m">this month</span></div>
      ${state.businesses.map((b) => {
        const t = totals(b.id), n = openFor(b.id);
        return `<a class="r" href="#/business/${b.id}" data-key="biz-${b.id}">${mark(b)}
          <span class="two"><span>${esc(b.name)}</span><small>${n} open task${n === 1 ? '' : 's'} · in ${money(t.inc)} · out ${money(t.out)}${b.goal ? ` · ${Math.round((t.inc / b.goal) * 100)}% of ${money(b.goal)} goal` : ''}</small>
            ${b.goal ? meter(t.inc / b.goal) : ''}</span>
          <b class="${t.net < 0 ? 'bad' : ''}">${money(t.net)}</b>${icon('right')}</a>`;
      }).join('')}
    </section>
    <section class="panel">${clipsRow}</section>`;
}

/** One business: its month in figures, then its tasks, money and notes. */
function detailView(b) {
  const t = totals(b.id);
  const txns = state.txns.filter((x) => x.biz === b.id).sort((a, c) => c.date.localeCompare(a.date) || c.id.localeCompare(a.id));
  const open = sortTasks(state.tasks.filter((x) => x.area === b.id && !x.done));
  const done = state.tasks.filter((x) => x.area === b.id && x.done).sort((a, c) => (c.doneAt || 0) - (a.doneAt || 0)).slice(0, 5);
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return d; });
  const series = months.map((d) => totals(b.id, monthKey(d)));
  const max = Math.max(1, ...series.map((x) => Math.max(x.inc, x.out)));

  return `
    <div class="head">
      <a class="back" href="#/business">${icon('left')}<span>Businesses</span></a>
      ${mark(b, 'lg')}<h2>${esc(b.name)}</h2>
      <span class="sp"></span>
      <button class="btn" data-action="biz-edit" data-id="${b.id}">${icon('settings')}<span>Edit</span></button>
    </div>
    <div class="strip" style="--n:4">
      ${cell({ k: `Net, ${monthLabel.format(new Date())}`, v: `<span class="${t.net < 0 ? 'bad' : ''}">${money(t.net)}</span>` })}
      ${cell({ k: 'Income', v: money(t.inc) })}
      ${cell({ k: 'Costs', v: money(t.out) })}
      ${b.goal ? cell({ action: 'biz-edit', data: `data-id="${b.id}"`, k: 'Monthly goal', v: `${Math.round((t.inc / b.goal) * 100)}%<small> of ${money(b.goal)}</small>`, bar: t.inc / b.goal })
        : cell({ action: 'biz-edit', data: `data-id="${b.id}"`, k: 'Monthly goal', ic: 'plus', v: '<small>Not set</small>', n: 'press to set one' })}
    </div>
    <div class="cols side">
      <div class="stack">
        ${panel('Tasks', `<span class="aside">${open.length} open</span>`, `
          <form class="add" data-form="task-quick" data-area="${b.id}" data-due="">
            ${icon('plus')}<input name="title" placeholder="Add a task for ${esc(b.name)}, then press Enter" aria-label="Add a task" enterkeyhint="done" autocomplete="off"><kbd>↵</kbd>
          </form>
          ${[...open, ...done].map((x) => taskRow(x, { area: false })).join('') || `<p class="none">No tasks for this business yet.</p>`}`)}
        ${panel('Money in and out', `<button class="btn sm" data-action="txn-new" data-biz="${b.id}" data-type="out">${icon('plus')}<span>Cost</span></button>
          <button class="btn primary sm" data-action="txn-new" data-biz="${b.id}" data-type="in">${icon('plus')}<span>Income</span></button>`,
          txns.slice(0, 60).map((x) => `<button class="r" data-key="txn-${x.id}" data-action="txn-edit" data-id="${x.id}">
            <span class="mark ${x.type === 'in' ? '' : 'dim'}">${icon(x.type === 'in' ? 'up' : 'down')}</span>
            <span class="r-t">${esc(x.label || (x.type === 'in' ? 'Income' : 'Cost'))}</span><span class="r-m fig">${esc(fmtDay(x.date))}</span>
            <b>${x.type === 'in' ? '+' : '−'}${money(x.amount)}</b></button>`).join('')
          || empty('up', 'Nothing logged yet', 'Add income and costs to see how this business is doing.'))}
      </div>
      <div class="stack">
        ${panel('Six months', `<span class="legend"><i></i>In<i class="o"></i>Out</span>`, `<div class="pb"><div class="bars">
          ${months.map((d, i) => `<div class="b ${i === 5 ? 'on' : ''}" title="${esc(monthLabel.format(d))}: in ${money(series[i].inc)}, out ${money(series[i].out)}"><div class="pair"><i style="height:${(100 * series[i].inc / max).toFixed(1)}%"></i><i class="o" style="height:${(100 * series[i].out / max).toFixed(1)}%"></i></div><span>${monthShort.format(d)}</span></div>`).join('')}
        </div></div>`)}
        ${panel('Notes', `<span class="aside">saved as you type</span>`, `<textarea class="notes-area" data-change="biz-notes" data-id="${b.id}" placeholder="Strategy, links, contacts, ideas…">${esc(b.notes || '')}</textarea>`)}
      </div>
    </div>`;
}

export default {
  title: (p) => find(p[0])?.name || 'Businesses',
  render(p) {
    const b = find(p[0]);
    return b ? detailView(b) : listView();
  },
  actions: {
    'biz-new': () => bizSheet(null),
    'biz-edit'(el) { const b = find(el.dataset.id); if (b) bizSheet(b); },
    'txn-new'(el) { txnSheet(null, { biz: el.dataset.biz, type: el.dataset.type }); },
    'txn-edit'(el) { const t = state.txns.find((x) => x.id === el.dataset.id); if (t) txnSheet(t); },
  },
  changes: {
    'biz-notes'(el) { const b = find(el.dataset.id); if (b) update(() => { b.notes = el.value; }); },
  },
};
