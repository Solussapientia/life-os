// Finances: one month of personal money. What came in, what went out, where it went, and what you own.
// (Business money lives on each business page and is kept separate.)
import { state, update, uid, dateKey, monthKey, fmtDay, money, moneyExact, removeWithUndo } from '../store.js';
import { esc, icon, openSheet, invalid, haptic, seg, empty, panel, cell, meter, $ } from '../ui.js';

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
    const name = fmtMonthName.format(monthDate(month));

    // Spending by category, largest first.
    const byCat = new Map();
    for (const t of m.items) if (t.type === 'out') byCat.set(t.cat, (byCat.get(t.cat) || 0) + t.amount);
    const ranked = [...byCat].sort((a, b) => b[1] - a[1]);

    // Six months ending now (or at the month on screen, if it is older than that).
    const end = shiftMonth(now, -5) <= month ? now : month;
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(end, i - 5));
    const series = months.map((k) => monthMoney(k));
    const max = Math.max(1, ...series.map((x) => Math.max(x.inc, x.out)));

    const txns = [...m.items].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    const accounts = [...state.accounts].sort((a, b) => (a.kind === b.kind ? b.balance - a.balance : a.kind === 'asset' ? -1 : 1));
    const worth = netWorth();
    const rate = m.inc > 0 && m.net > 0 ? `${Math.round((m.net / m.inc) * 100)}% of income kept` : '';
    const d = monthDate(month);
    const daysLeft = month === now ? new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - new Date().getDate() + 1 : 0;

    return `
      <div class="head">
        <div class="step">
          <button class="icon-btn" data-action="fin-month" data-by="-1" aria-label="Previous month">${icon('left')}</button>
          <button class="step-l wide" data-action="fin-month" data-by="0" title="Back to this month">${esc(fmtMonth.format(d))}</button>
          <button class="icon-btn" data-action="fin-month" data-by="1" aria-label="Next month" ${month >= now ? 'disabled' : ''}>${icon('right')}</button>
        </div>
        <span class="sp"></span>
        <button class="btn" data-action="money-new" data-type="in">${icon('plus')}<span>Income</span></button>
        <button class="btn primary" data-action="money-new" data-type="out">${icon('plus')}<span>Expense</span></button>
      </div>
      <div class="strip many" style="--n:5">
        ${cell({ k: 'Income', v: money(m.inc) })}
        ${cell({ k: 'Spent', v: money(m.out) })}
        ${cell({ k: m.net < 0 ? 'Overspent' : 'Saved', v: `<span class="${m.net < 0 ? 'bad' : ''}">${money(Math.abs(m.net))}</span>`, n: rate })}
        ${budget ? cell({ action: 'budget-edit', k: 'Budget', ic: 'settings', v: `<span class="${m.out > budget ? 'bad' : ''}">${money(Math.abs(budget - m.out))}</span><small> ${m.out > budget ? 'over' : 'left'}</small>`,
            n: daysLeft > 0 && m.out < budget ? `about ${money((budget - m.out) / daysLeft)} a day for ${daysLeft} more day${daysLeft === 1 ? '' : 's'}` : `of ${money(budget)}`, bar: m.out / budget, over: m.out > budget })
          : cell({ action: 'budget-edit', k: 'Budget', ic: 'plus', v: '<small>Not set</small>', n: 'press to set a monthly budget' })}
        ${cell({ k: 'Net worth', v: accounts.length ? `<span class="${worth < 0 ? 'bad' : ''}">${worth < 0 ? '−' : ''}${money(Math.abs(worth))}</span>` : '–', n: accounts.length ? `across ${accounts.length} account${accounts.length === 1 ? '' : 's'}` : 'add accounts below' })}
      </div>
      <div class="cols side">
        ${panel(`Transactions · ${esc(name)}`, `<span class="aside">${txns.length || 'none'}</span>`,
          txns.slice(0, 100).map((t) => `<button class="r" data-key="money-${t.id}" data-flip data-action="money-edit" data-id="${t.id}">
            <span class="mark ${t.type === 'in' ? '' : 'dim'}">${icon(t.type === 'in' ? 'up' : 'down')}</span>
            <span class="r-t">${esc(t.label || catLabel(t))}</span>
            ${t.label ? `<span class="r-m">${esc(catLabel(t))}</span>` : ''}<span class="r-m fig">${esc(fmtDay(t.date))}</span>
            <b>${t.type === 'in' ? '+' : '−'}${moneyExact(t.amount)}</b>
          </button>`).join('') || empty('wallet', `Nothing logged for ${name}`, 'Add what you earn and spend to see where your money goes.'))}
        <div class="stack">
          ${panel('Where it went', `<span class="aside">${ranked.length ? `<b>${money(m.out)}</b> spent` : ''}</span>`, ranked.length
            ? `<div class="pb">${ranked.map(([cat, sum]) => `<div class="line" data-key="cat-${cat}" data-flip><div class="line-t"><span>${esc(catLabel({ type: 'out', cat }))}</span><span class="fig"><b>${money(sum)}</b> · ${Math.round((sum / m.out) * 100)}%</span></div>${meter(sum / ranked[0][1])}</div>`).join('')}</div>`
            : `<p class="none">No spending logged for ${esc(name)} yet.</p>`)}
          ${panel('Six months', `<span class="legend"><i></i>In<i class="o"></i>Out</span>`, `<div class="pb"><div class="bars">
            ${months.map((k, i) => { const label = `${fmtMonth.format(monthDate(k))}: in ${money(series[i].inc)}, out ${money(series[i].out)}`; return `<button class="b ${k === month ? 'on' : ''}" data-action="fin-goto" data-month="${k}" aria-label="${esc(label)}" title="${esc(label)}">
              <div class="pair"><i style="height:${(100 * series[i].inc / max).toFixed(1)}%"></i><i class="o" style="height:${(100 * series[i].out / max).toFixed(1)}%"></i></div><span>${esc(fmtMonthShort.format(monthDate(k)))}</span></button>`; }).join('')}
          </div></div><p class="pf">Press a month to open it.</p>`)}
          ${panel('Accounts', `<button class="btn sm" data-action="account-new">${icon('plus')}<span>Add</span></button>`,
            accounts.map((a) => `<button class="r" data-key="acct-${a.id}" data-flip data-action="account-edit" data-id="${a.id}">
              <span class="r-t">${esc(a.name)}</span><span class="r-m">${a.kind === 'debt' ? 'owed' : 'owned'}</span><b>${a.kind === 'debt' ? '−' : ''}${money(a.balance)}</b></button>`).join('')
            || `<p class="none">Add your accounts, savings and debts to see your net worth. You update the balances by hand.</p>`)}
        </div>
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
