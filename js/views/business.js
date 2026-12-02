import { state, update, uid, dateKey, monthKey, fmtDay, totals, money, sortTasks, removeWithUndo } from '../store.js';
import { esc, icon, clamp, openSheet, invalid, seg, swatches, SWATCHES, empty } from '../ui.js';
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
      <div class="field"><span>Colour</span>${swatches('color', v.color)}</div>`,
    onSubmit(d, form) {
      const name = d.name.trim();
      if (!name) return invalid(form, 'name');
      const fields = { name, goal: amount(d.goal), color: d.color || v.color };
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

const badge = (b, cls = '') => `<span class="biz-badge ${cls}" style="--bc:${esc(b.color)}">${esc(b.name.trim()[0]?.toUpperCase() || '?')}</span>`;

const goalMeter = (b, inc) => b.goal
  ? `<div class="meter"><i style="transform:scaleX(${clamp(inc / b.goal).toFixed(3)});background:${esc(b.color)}"></i></div>
     <div class="meter-cap"><span>${Math.round((inc / b.goal) * 100)}% of goal</span><span>${money(b.goal)}</span></div>`
  : '';

/** A way into Clip stats from the Businesses page, with the week's headline numbers once they are known. */
function clipsCard() {
  const data = clipsData();
  const s = data ? summarise(data, { days: 7 }) : null;
  return `<a class="card c-12 biz clips-card" href="#/clips" data-key="clips-card">
    <div class="biz-top"><span class="biz-badge" style="--bc:var(--accent)">${icon('play')}</span>
      <div><h3>Clip stats</h3><span class="muted">${s ? `${data.accounts.length} channel${data.accounts.length === 1 ? '' : 's'} connected through Post for Me` : 'Views and engagement for every clipping channel connected to Post for Me'}</span></div>${icon('right', 'chev')}</div>
    ${s ? `<div class="kv four"><div><span>Views, 7 days</span><b>${compact(s.total.views)}</b></div><div><span>Clips posted</span><b>${s.total.clips}</b></div><div><span>Engagement</span><b>${compact(s.total.engagements)}</b></div><div><span>Avg per clip</span><b>${compact(s.total.avgViews)}</b></div></div>` : ''}
  </a>`;
}

function listView() {
  const all = totals();
  const cards = state.businesses.map((b) => {
    const t = totals(b.id);
    const open = state.tasks.filter((x) => x.area === b.id && !x.done).length;
    return `<a class="card c-6 biz" href="#/business/${b.id}" data-key="biz-${b.id}">
      <div class="biz-top">${badge(b)}<div><h3>${esc(b.name)}</h3><span class="muted">${open} open task${open === 1 ? '' : 's'}</span></div>${icon('right', 'chev')}</div>
      <div class="biz-num"><strong class="${t.net < 0 ? 'bad' : ''}">${money(t.net)}</strong><span class="muted">net this month</span></div>
      <div class="kv tight"><div><span>Income</span><b>${money(t.inc)}</b></div><div><span>Expenses</span><b>${money(t.out)}</b></div></div>
      ${goalMeter(b, t.inc)}
    </a>`;
  }).join('');

  return `
    <div class="page-head">
      <p>${state.businesses.length ? `${monthLabel.format(new Date())} · <b>${money(all.net)}</b> net across ${state.businesses.length}` : 'Everything you run, in one place'}</p>
      <button class="btn primary" data-action="biz-new" aria-label="New business">${icon('plus')}<span>New business</span></button>
    </div>
    ${state.businesses.length ? `<div class="grid">
      <section class="card c-4 statline"><div class="stat-ic good">${icon('up')}</div><div><span class="muted">Income this month</span><strong>${money(all.inc)}</strong></div></section>
      <section class="card c-4 statline"><div class="stat-ic bad">${icon('down')}</div><div><span class="muted">Expenses this month</span><strong>${money(all.out)}</strong></div></section>
      <section class="card c-4 statline"><div class="stat-ic">${icon('briefcase')}</div><div><span class="muted">Net this month</span><strong class="${all.net < 0 ? 'bad' : ''}">${money(all.net)}</strong></div></section>
      ${cards}
      ${clipsCard()}
    </div>` : `<div class="grid">${clipsCard()}</div><div class="card top-gap">${empty('briefcase', 'Add your first business', 'Track income, expenses, goals and the tasks that move each business forward.',
      `<button class="btn primary" data-action="biz-new" aria-label="New business">${icon('plus')}<span>New business</span></button>`)}</div>`}`;
}

function detailView(b) {
  const t = totals(b.id);
  const txns = state.txns.filter((x) => x.biz === b.id).sort((a, c) => c.date.localeCompare(a.date) || c.id.localeCompare(a.id));
  const open = sortTasks(state.tasks.filter((x) => x.area === b.id && !x.done));
  const done = state.tasks.filter((x) => x.area === b.id && x.done).sort((a, c) => (c.doneAt || 0) - (a.doneAt || 0)).slice(0, 5);

  // Six months of income vs expenses.
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return d; });
  const series = months.map((d) => totals(b.id, monthKey(d)));
  const max = Math.max(1, ...series.map((s) => Math.max(s.inc, s.out)));

  return `
    <div class="page-head">
      <a class="back" href="#/business">${icon('left')}<span>Businesses</span></a>
      <button class="btn soft" data-action="biz-edit" data-id="${b.id}" aria-label="Edit">${icon('settings')}<span>Edit</span></button>
    </div>
    <div class="grid">
      <section class="card c-12 biz-hero" style="--bc:${esc(b.color)}">
        ${badge(b, 'lg')}
        <div class="biz-hero-main"><h2>${esc(b.name)}</h2><span class="muted">${monthLabel.format(new Date())} · ${open.length} open task${open.length === 1 ? '' : 's'}</span></div>
        <div class="biz-hero-num"><strong class="${t.net < 0 ? 'bad' : ''}">${money(t.net)}</strong><span class="muted">net this month</span></div>
        ${b.goal ? `<div class="biz-hero-goal">${goalMeter(b, t.inc)}</div>` : ''}
      </section>

      <section class="card c-7">
        <header class="card-head"><h3>Transactions</h3>
          <div class="btn-row"><button class="btn soft sm" data-action="txn-new" data-biz="${b.id}" data-type="out">${icon('minus')}<span>Expense</span></button>
          <button class="btn primary sm" data-action="txn-new" data-biz="${b.id}" data-type="in">${icon('plus')}<span>Income</span></button></div></header>
        <div class="kv"><div><span>Income</span><b class="good">${money(t.inc)}</b></div><div><span>Expenses</span><b>${money(t.out)}</b></div></div>
        <div class="list flush">${txns.slice(0, 40).map((x) => `<button class="row txn" data-key="txn-${x.id}" data-action="txn-edit" data-id="${x.id}">
          <span class="txn-ic ${x.type}">${icon(x.type === 'in' ? 'up' : 'down')}</span>
          <span class="row-main"><span class="row-title">${esc(x.label || (x.type === 'in' ? 'Income' : 'Expense'))}</span><span class="row-meta"><span class="chip">${esc(fmtDay(x.date))}</span></span></span>
          <b class="${x.type === 'in' ? 'good' : ''}">${x.type === 'in' ? '+' : '−'}${money(x.amount)}</b>
        </button>`).join('') || empty('up', 'No transactions yet', 'Add income and expenses to see how this business is doing.')}</div>
      </section>

      <section class="card c-5">
        <header class="card-head"><h3>Six months</h3><span class="legend"><i class="lg-in"></i>In<i class="lg-out"></i>Out</span></header>
        <div class="bars pair">
          ${months.map((d, i) => `<div class="bar ${i === 5 ? 'on' : ''}"><div class="pair-bars"><i style="height:${(100 * series[i].inc / max).toFixed(1)}%"></i><i class="out" style="height:${(100 * series[i].out / max).toFixed(1)}%"></i></div><span>${monthShort.format(d)}</span></div>`).join('')}
        </div>
      </section>

      <section class="card c-7">
        <header class="card-head"><h3>Tasks</h3><span class="muted">${open.length} open</span></header>
        <form class="quick inset" data-form="task-quick" data-area="${b.id}" data-due="">
          ${icon('plus')}<input name="title" placeholder="Add a task for ${esc(b.name)}" aria-label="Add a task" enterkeyhint="done" autocomplete="off">
          <button class="btn soft sm" type="submit">Add</button>
        </form>
        <div class="list flush">${[...open, ...done].map((x) => taskRow(x, { area: false })).join('') || `<p class="muted pad">No tasks for this business yet.</p>`}</div>
      </section>

      <section class="card c-5">
        <header class="card-head"><h3>Notes</h3><span class="muted">Saved automatically</span></header>
        <textarea class="notes-area" data-change="biz-notes" data-id="${b.id}" placeholder="Strategy, links, contacts, ideas…">${esc(b.notes || '')}</textarea>
      </section>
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
