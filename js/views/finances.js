// Personal finances: monthly cash flow, budget, spending by category, accounts and net worth.
// (Business money lives on each business page and is kept separate.)
import { state, update, uid, dateKey, monthKey, fmtDay, money, moneyExact, removeWithUndo } from '../store.js';
import { esc, icon, clamp, openSheet, invalid, haptic, seg, empty, $ } from '../ui.js';

const OUT = [['housing', 'Housing'], ['food', 'Food & dining'], ['transport', 'Transport'], ['bills', 'Bills & utilities'], ['health', 'Health'],
  ['shopping', 'Shopping'], ['fun', 'Entertainment'], ['travel', 'Travel'], ['other', 'Other']];
const IN = [['salary', 'Salary'], ['business', 'Business'], ['investments', 'Investments'], ['gift', 'Gifts'], ['other', 'Other']];
export const MONEY_CATS = { out: OUT, in: IN };
const cats = (type) => (type === 'in' ? IN : OUT);
const catLabel = (t) => cats(t.type).find((c) => c[0] === t.cat)?.[1] || 'Other';
const amount = (v) => Math.max(0, parseFloat(String(v).replace(/[^0-9.,]/g, '').replace(',', '.')) || 0);

let month = monthKey();
const monthDate = (k) => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1); };
const shiftMonth = (k, n) => { const d = monthDate(k); d.setMonth(d.getMonth() + n); return monthKey(d); };
const fmtMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const fmtMonthName = new Intl.DateTimeFormat(undefined, { month: 'long' });
const fmtMonthShort = new Intl.DateTimeFormat(undefined, { month: 'short' });

/** Income, spending and the entries for one month. */
export function monthMoney(m = monthKey()) {
  const out = { inc: 0, out: 0, net: 0, items: [] };
  for (const t of state.money) {
    if (!t.date.startsWith(m)) continue;
    if (t.type === 'in') out.inc += t.amount; else out.out += t.amount;
    out.items.push(t);
  }
  out.net = out.inc - out.out;
  return out;
}

export function netWorth() {
  return state.accounts.reduce((sum, a) => sum + (a.kind === 'debt' ? -a.balance : a.balance), 0);
}

/** Budget progress bar, shared with the dashboard. */
export function budgetMeter(spent, m = monthKey()) {
  const budget = state.settings.budget || 0;
  if (!budget) return '';
  const left = budget - spent;
  const d = monthDate(m);
  const daysLeft = m === monthKey() ? new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - new Date().getDate() + 1 : 0;
  return `<div class="budget">
    <div class="macro-top"><span><b>${money(spent)}</b> of ${money(budget)}</span><span class="${left < 0 ? 'bad' : ''}">${left < 0 ? `${money(-left)} over` : `${money(left)} left`}</span></div>
    <div class="meter big"><i style="transform:scaleX(${clamp(spent / budget).toFixed(3)});${left < 0 ? 'background:var(--rose)' : ''}"></i></div>
    ${daysLeft > 0 && left > 0 ? `<p class="muted">About ${money(left / daysLeft)} a day for the ${daysLeft} day${daysLeft === 1 ? '' : 's'} left</p>` : ''}
  </div>`;
}

const options = (type, cat) => cats(type).map(([id, label]) => `<option value="${id}" ${id === cat ? 'selected' : ''}>${esc(label)}</option>`).join('');

export function moneySheet(t, preset = {}) {
  const isNew = !t;
  const v = t || { type: preset.type || 'out', amount: '', cat: '', label: '', date: dateKey() };
  const root = openSheet({
    title: isNew ? 'Add transaction' : 'Edit transaction',
    submit: isNew ? 'Add' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <div class="field"><span>Type</span>${seg('type', [['out', 'Expense'], ['in', 'Income']], v.type)}</div>
      <label class="field"><span>Amount</span>
        <input name="amount" value="${esc(v.amount)}" inputmode="decimal" placeholder="0.00" enterkeyhint="next" ${isNew ? 'data-autofocus' : ''}></label>
      <div class="field-row">
        <label class="field"><span>Category</span><select name="cat">${options(v.type, v.cat)}</select></label>
        <label class="field"><span>Date</span><input type="date" name="date" value="${esc(v.date)}"></label>
      </div>
      <label class="field"><span>Note</span><input name="label" value="${esc(v.label)}" placeholder="Optional" enterkeyhint="done"></label>`,
    onSubmit(d, form) {
      const amt = amount(d.amount);
      if (!amt) return invalid(form, 'amount');
      const type = d.type === 'in' ? 'in' : 'out';
      const fields = { type, amount: amt, cat: cats(type).some((c) => c[0] === d.cat) ? d.cat : 'other', label: d.label.trim(), date: d.date || dateKey() };
      update((s) => {
        if (isNew) s.money.push({ id: uid(), ...fields });
        else Object.assign(t, fields);
      });
    },
    onDanger: () => removeWithUndo('money', t, 'Transaction deleted'),
  });
  // Income and expenses have different categories.
  root.addEventListener('change', (e) => { if (e.target.name === 'type') $('select[name="cat"]', root).innerHTML = options(e.target.value); });
}

function accountSheet(a) {
  const isNew = !a;
  const v = a || { name: '', kind: 'asset', balance: '' };
  openSheet({
    title: isNew ? 'Add account' : 'Edit account',
    submit: isNew ? 'Add' : 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Name</span><input name="name" value="${esc(v.name)}" placeholder="Checking, savings, credit card…" enterkeyhint="next" ${isNew ? 'data-autofocus' : ''}></label>
      <div class="field"><span>Type</span>${seg('kind', [['asset', 'I own this'], ['debt', 'I owe this']], v.kind)}</div>
      <label class="field"><span>Current balance</span><input name="balance" value="${esc(v.balance)}" inputmode="decimal" placeholder="0" enterkeyhint="done"></label>`,
    onSubmit(d, form) {
      const name = d.name.trim();
      if (!name) return invalid(form, 'name');
      const fields = { name, kind: d.kind === 'debt' ? 'debt' : 'asset', balance: amount(d.balance) };
      update((s) => {
        if (isNew) s.accounts.push({ id: uid(), ...fields });
        else Object.assign(a, fields);
      });
    },
    onDanger: () => removeWithUndo('accounts', a, 'Account deleted'),
  });
}

function budgetSheet() {
  openSheet({
    title: 'Monthly budget',
    body: `<p class="sheet-text">How much you plan to spend each month. Leave it empty to remove the budget.</p>
      <label class="field"><span>Budget</span><input name="budget" value="${state.settings.budget || ''}" inputmode="decimal" placeholder="0" enterkeyhint="done" data-autofocus></label>`,
    onSubmit(d) { update((s) => { s.settings.budget = Math.round(amount(d.budget)); }); },
  });
}

export default {
  title: () => 'Finances',

  render() {
    const now = monthKey();
    if (month > now) month = now;
    const m = monthMoney(month);
    const budget = state.settings.budget || 0;

    // Spending by category, largest first.
    const byCat = new Map();
    for (const t of m.items) if (t.type === 'out') byCat.set(t.cat, (byCat.get(t.cat) || 0) + t.amount);
    const ranked = [...byCat].sort((a, b) => b[1] - a[1]);
    const top = ranked[0]?.[1] || 1;

    // Six months of cash flow, ending this month (or at the month being viewed if it is older).
    const end = shiftMonth(now, -5) <= month ? now : month;
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(end, i - 5));
    const series = months.map((k) => monthMoney(k));
    const max = Math.max(1, ...series.map((s) => Math.max(s.inc, s.out)));

    const txns = [...m.items].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    const accounts = [...state.accounts].sort((a, b) => (a.kind === b.kind ? b.balance - a.balance : a.kind === 'asset' ? -1 : 1));
    const rate = m.inc > 0 ? Math.round((m.net / m.inc) * 100) : null;

    return `
      <div class="page-head">
        <div class="daynav">
          <button class="icon-btn" data-action="fin-month" data-by="-1" aria-label="Previous month">${icon('left')}</button>
          <button class="daynav-label wide" data-action="fin-month" data-by="0">${esc(fmtMonth.format(monthDate(month)))}</button>
          <button class="icon-btn" data-action="fin-month" data-by="1" aria-label="Next month" ${month >= now ? 'disabled' : ''}>${icon('right')}</button>
        </div>
        <button class="btn primary" data-action="money-new" data-type="out" aria-label="Add transaction">${icon('plus')}<span>Add transaction</span></button>
      </div>
      <div class="grid">
        <section class="card c-4 statline"><div class="stat-ic good">${icon('up')}</div><div><span class="muted">Income</span><strong>${money(m.inc)}</strong></div></section>
        <section class="card c-4 statline"><div class="stat-ic bad">${icon('down')}</div><div><span class="muted">Spent</span><strong>${money(m.out)}</strong></div></section>
        <section class="card c-4 statline"><div class="stat-ic">${icon('wallet')}</div><div><span class="muted">${m.net < 0 ? 'Overspent' : 'Saved'}${rate != null && m.net > 0 ? ` · ${rate}% of income` : ''}</span>
          <strong class="${m.net < 0 ? 'bad' : ''}">${money(Math.abs(m.net))}</strong></div></section>

        <section class="card c-7">
          <header class="card-head"><h3>Spending</h3><button class="link" data-action="budget-edit">${budget ? 'Edit budget' : 'Set a budget'}${icon('right')}</button></header>
          ${budgetMeter(m.out, month)}
          ${ranked.length ? `<div class="stack">${ranked.map(([cat, sum]) => `<div class="macro" data-key="cat-${cat}" data-flip>
            <div class="macro-top"><span>${esc(catLabel({ type: 'out', cat }))}</span><span><b>${money(sum)}</b> · ${Math.round((sum / m.out) * 100)}%</span></div>
            <div class="meter"><i style="transform:scaleX(${(sum / top).toFixed(3)})"></i></div>
          </div>`).join('')}</div>` : `<p class="muted pad">No spending logged for ${esc(fmtMonthName.format(monthDate(month)))} yet.</p>`}
        </section>

        <section class="card c-5 fill">
          <header class="card-head"><h3>Six months</h3><span class="legend"><i class="lg-in"></i>In<i class="lg-out"></i>Out</span></header>
          <div class="bars pair">
            ${months.map((k, i) => {
              const label = `${fmtMonth.format(monthDate(k))}: in ${money(series[i].inc)}, out ${money(series[i].out)}`;
              return `<button class="bar ${k === month ? 'on' : ''}" data-action="fin-goto" data-month="${k}" aria-label="${esc(label)}" title="${esc(label)}">
                <div class="pair-bars"><i style="height:${(100 * series[i].inc / max).toFixed(1)}%"></i><i class="out" style="height:${(100 * series[i].out / max).toFixed(1)}%"></i></div>
                <span>${esc(fmtMonthShort.format(monthDate(k)))}</span></button>`;
            }).join('')}
          </div>
        </section>

        <section class="card c-7">
          <header class="card-head"><h3>Transactions</h3>
            <div class="btn-row"><button class="btn soft sm" data-action="money-new" data-type="out">${icon('minus')}<span>Expense</span></button>
            <button class="btn primary sm" data-action="money-new" data-type="in">${icon('plus')}<span>Income</span></button></div></header>
          <div class="list flush">${txns.slice(0, 80).map((t) => `<button class="row txn" data-key="money-${t.id}" data-flip data-action="money-edit" data-id="${t.id}">
            <span class="txn-ic ${t.type}">${icon(t.type === 'in' ? 'up' : 'down')}</span>
            <span class="row-main"><span class="row-title">${esc(t.label || catLabel(t))}</span>
              <span class="row-meta"><span class="chip">${esc(catLabel(t))}</span><span class="chip">${esc(fmtDay(t.date))}</span></span></span>
            <b class="${t.type === 'in' ? 'good' : ''}">${t.type === 'in' ? '+' : '−'}${moneyExact(t.amount)}</b>
          </button>`).join('') || empty('wallet', 'Nothing logged this month', 'Add income and expenses to see where your money goes.')}</div>
        </section>

        <section class="card c-5">
          <header class="card-head"><h3>Accounts</h3><button class="btn soft sm" data-action="account-new" aria-label="Add account">${icon('plus')}<span>Add</span></button></header>
          ${accounts.length ? `<div class="biz-num"><strong class="${netWorth() < 0 ? 'bad' : ''}">${netWorth() < 0 ? '−' : ''}${money(Math.abs(netWorth()))}</strong><span class="muted">net worth</span></div>
          <div class="list flush top-gap">${accounts.map((a) => `<button class="row" data-key="acct-${a.id}" data-flip data-action="account-edit" data-id="${a.id}">
            <span class="row-main"><span class="row-title">${esc(a.name)}</span><span class="row-meta"><span class="chip">${a.kind === 'debt' ? 'Owed' : 'Owned'}</span></span></span>
            <b>${a.kind === 'debt' ? '−' : ''}${money(a.balance)}</b>
          </button>`).join('')}</div>` : `<p class="muted pad">Add your accounts, savings and debts to see your net worth. Balances are updated by hand.</p>`}
        </section>
      </div>`;
  },

  actions: {
    'money-new'(el) { moneySheet(null, { type: el.dataset.type }); },
    'money-edit'(el) { const t = state.money.find((x) => x.id === el.dataset.id); if (t) moneySheet(t); },
    'account-new': () => accountSheet(null),
    'account-edit'(el) { const a = state.accounts.find((x) => x.id === el.dataset.id); if (a) accountSheet(a); },
    'budget-edit': budgetSheet,
    'fin-month'(el) {
      const by = +el.dataset.by;
      const next = by ? shiftMonth(month, by) : monthKey();
      if (next > monthKey() || next === month) return;
      month = next;
      haptic(4);
      update(() => {});
    },
    'fin-goto'(el) {
      if (el.dataset.month === month) return;
      month = el.dataset.month;
      haptic(4);
      update(() => {});
    },
  },
};
