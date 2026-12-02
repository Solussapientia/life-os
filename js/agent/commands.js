// Every action an agent can take in Life OS, as one registry of named commands.
// Each command declares its parameters, so validation, the help text and the
// agent guide are all generated from this file and cannot drift apart.
//
// Commands change `state` directly and return { message, data }. The engine
// (engine.js) wraps them with validation, saving, undo and the activity log.
import {
  state, uid, dateKey, addDays, parseKey, monthKey, lastDays, doneOn, sortTasks, nutrition, habitDone, streak, totals,
  unit, fromKg, toKg, fmtWeight, weighIns, money, PRIORITY,
} from '../store.js';
import { monthMoney, netWorth, MONEY_CATS } from '../views/finances.js';
import { summarise, compact } from '../clips-math.js';

export class AgentError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; this.extra = extra; }
}
const fail = (code, message, extra) => { throw new AgentError(code, message, extra); };

/* ---------- text + date helpers ---------- */
export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const round1 = (n) => Math.round(n * 10) / 10;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const isoOk = (y, m, d) => { const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d; };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Reads a date the way a person would say it. `dir` decides which way a bare weekday points. */
export function parseDate(value, dir = 'future') {
  const s = norm(value);
  const today = dateKey();
  if (['today', 'now', 'tonight', 'this morning', 'this evening'].includes(s)) return today;
  if (['tomorrow', 'tmrw', 'tmr'].includes(s)) return addDays(today, 1);
  if (s === 'yesterday') return addDays(today, -1);
  if (s === 'next week') return addDays(today, 7);
  if (s === 'last week') return addDays(today, -7);
  let m;
  if ((m = s.match(/^([+-]\d{1,4})d?$/))) return addDays(today, +m[1]);
  if ((m = s.match(/^in (\d{1,4}) (day|week)s?$/))) return addDays(today, +m[1] * (m[2] === 'week' ? 7 : 1));
  if ((m = s.match(/^(\d{1,4}) (day|week)s? ago$/))) return addDays(today, -m[1] * (m[2] === 'week' ? 7 : 1));
  if ((m = s.match(/^(next |last |this )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/))) {
    const idx = DAYS.findIndex((d) => d.startsWith(m[2]));
    const cur = parseKey(today).getDay();
    const way = m[1] === 'last ' ? 'past' : m[1] === 'next ' ? 'future' : dir;
    if (way === 'past') return addDays(today, -((cur - idx + 7) % 7));
    const diff = (idx - cur + 7) % 7;
    return addDays(today, diff === 0 && m[1] !== 'this ' ? 7 : diff);
  }
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)) && isoOk(+m[1], +m[2], +m[3])) return iso(+m[1], +m[2], +m[3]);
  const year = parseKey(today).getFullYear();
  const guessYear = (mo, d, y) => {
    if (y) return y < 100 ? 2000 + y : y;
    const k = iso(year, mo, d);
    if (dir === 'past' && k > today) return year - 1;
    if (dir === 'future' && k < addDays(today, -30)) return year + 1;
    return year;
  };
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) {
    const y = guessYear(+m[1], +m[2], m[3] ? +m[3] : 0);
    if (isoOk(y, +m[1], +m[2])) return iso(y, +m[1], +m[2]);
  }
  if ((m = s.match(/^([a-z]{3})[a-z]* (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/)) || (m = s.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3})[a-z]*(?:,? (\d{4}))?$/))) {
    const word = isNaN(m[1]) ? m[1] : m[2], day = isNaN(m[1]) ? +m[2] : +m[1];
    const mo = MONTHS.indexOf(word) + 1;
    if (mo) { const y = guessYear(mo, day, m[3] ? +m[3] : 0); if (isoOk(y, mo, day)) return iso(y, mo, day); }
  }
  return fail('invalid_params', `Could not read the date "${value}". Use YYYY-MM-DD, today, tomorrow, yesterday, +3, -2, a weekday name, or a date like "Dec 5".`);
}

const shiftMonth = (k, n) => { const [y, m] = k.split('-').map(Number); return monthKey(new Date(y, m - 1 + n, 1)); };
export function parseMonth(value) {
  const s = norm(value);
  const now = monthKey();
  if (['this', 'this month', 'current', 'now', ''].includes(s)) return now;
  if (['last', 'last month', 'previous'].includes(s)) return shiftMonth(now, -1);
  let m;
  if ((m = s.match(/^-(\d{1,3})$/))) return shiftMonth(now, -m[1]);
  if ((m = s.match(/^(\d{4})-(\d{1,2})(-\d{1,2})?$/)) && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${String(+m[2]).padStart(2, '0')}`;
  if ((m = s.match(/^([a-z]{3})[a-z]*(?: (\d{4}))?$/)) && MONTHS.includes(m[1])) {
    const mo = MONTHS.indexOf(m[1]) + 1;
    let y = m[2] ? +m[2] : +now.slice(0, 4);
    if (!m[2] && iso(y, mo, 1).slice(0, 7) > now) y -= 1;
    return `${y}-${String(mo).padStart(2, '0')}`;
  }
  return fail('invalid_params', `Could not read the month "${value}". Use YYYY-MM, "this", "last", or a month name.`);
}

/* ---------- parameter kinds ---------- */
const str = (desc, o = {}) => ({ type: 'string', desc, ...o });
const text = (desc, o = {}) => ({ type: 'text', desc, ...o });
const num = (desc, o = {}) => ({ type: 'number', desc, ...o });
const int = (desc, o = {}) => ({ type: 'integer', desc, ...o });
const bool = (desc, o = {}) => ({ type: 'boolean', desc, ...o });
const day = (desc, o = {}) => ({ type: 'date', desc, dir: 'future', ...o });
const past = (desc, o = {}) => ({ type: 'date', desc, dir: 'past', ...o });
const month = (desc = 'Month: YYYY-MM, "this", "last" or a month name. Default: this month.', o = {}) => ({ type: 'month', desc, ...o });
const oneOf = (values, desc, o = {}) => ({ type: 'enum', values, desc, ...o });
const list = (desc, o = {}) => ({ type: 'list', desc, ...o });
const req = (spec) => ({ ...spec, required: true });
const ID = str('Exact id of the item, taken from a list command.');
const MATCH = str('Words from the item. Must match exactly one item, otherwise the reply lists the candidates.');

/** Find one item by id or by text. Never guesses between several. */
function pick(items, p, label, what, brief = (x) => ({ id: x.id, label: label(x) })) {
  if (p.id) return items.find((x) => x.id === p.id) || fail('not_found', `No ${what} has the id "${p.id}".`);
  if (!p.match) return fail('missing_param', `Say which ${what}: pass "match" (words from it) or "id".`);
  const q = norm(p.match);
  let hits = items.filter((x) => norm(label(x)) === q);
  if (!hits.length) hits = items.filter((x) => norm(label(x)).includes(q));
  if (!hits.length) {
    const words = q.split(' ').filter((w) => w.length > 2);
    const near = items.filter((x) => words.some((w) => norm(label(x)).includes(w))).slice(0, 6).map(brief);
    return fail('not_found', `No ${what} matches "${p.match}".`, near.length ? { similar: near } : {});
  }
  if (hits.length > 1) {
    return fail('ambiguous', `${hits.length} ${what}s match "${p.match}". Run the command again with the "id" of the one you mean.`, { candidates: hits.slice(0, 10).map(brief) });
  }
  return hits[0];
}

/* ---------- registry ---------- */
export const COMMANDS = new Map();
export const GROUPS = [];
let group = '';
function section(name, about) { group = name; GROUPS.push({ name, about }); }
function def(name, summary, params, run, o = {}) {
  COMMANDS.set(name, { name, group, summary, params: params || {}, run, mutates: o.mutates !== false && !o.read, ...o });
}
const read = { read: true };

/* =========================================================================
   Overview
   ========================================================================= */
section('Overview', 'Start here. "status" gives the whole picture for today in one call.');

const PRIO = { none: 0, low: 1, medium: 2, high: 3 };
const prioWord = (n) => PRIORITY[n || 0].toLowerCase();
const areaName = (id) => state.businesses.find((b) => b.id === id)?.name || 'Personal';
const bizLabel = (b) => b.name;
function areaId(v) {
  if (v == null || v === '' || norm(v) === 'personal' || norm(v) === 'me') return 'personal';
  return pick(state.businesses, state.businesses.some((b) => b.id === v) ? { id: v } : { match: v }, bizLabel, 'business').id;
}
const taskOut = (t) => ({
  id: t.id, title: t.title, due: t.due || null, overdue: !t.done && !!t.due && t.due < dateKey(), priority: prioWord(t.prio),
  area: areaName(t.area), notes: t.notes || '', done: !!t.done, completed_at: t.doneAt ? new Date(t.doneAt).toISOString() : null,
});
const foodOut = (x) => ({ id: x.id, date: x.date, meal: x.meal, name: x.name, calories: x.kcal, protein: x.p || 0, carbs: x.c || 0, fat: x.f || 0 });
const dayTotals = (d) => { const t = nutrition(d); return { date: d, calories: Math.round(t.kcal), protein: round1(t.p), carbs: round1(t.c), fat: round1(t.f), entries: t.items.length }; };
const weightOut = (w) => ({ id: w.id, date: w.date, weight: round1(fromKg(w.kg)), unit: unit() });
const habitOut = (h, d = dateKey()) => ({
  id: h.id, name: h.name, done: habitDone(h.id, d), streak_days: streak(h.id),
  last_7_days: lastDays(7, d).map((k) => ({ date: k, done: habitDone(h.id, k) })),
});
const catLabel = (type, id) => MONEY_CATS[type].find((c) => c[0] === id)?.[1] || 'Other';
const moneyOut = (t) => ({ id: t.id, date: t.date, type: t.type === 'in' ? 'income' : 'expense', amount: t.amount, category: catLabel(t.type, t.cat), note: t.label || '' });
const accountOut = (a) => ({ id: a.id, name: a.name, kind: a.kind, balance: a.balance });
const bizOut = (b, m = monthKey()) => {
  const t = totals(b.id, m);
  return { id: b.id, name: b.name, month: m, income: t.inc, expenses: t.out, net: t.net, monthly_goal: b.goal || 0, open_tasks: state.tasks.filter((x) => x.area === b.id && !x.done).length };
};
const txnOut = (t) => ({ id: t.id, business: areaName(t.biz), date: t.date, type: t.type === 'in' ? 'income' : 'expense', amount: t.amount, description: t.label || '' });
const noteOut = (n, full) => ({
  id: n.id, title: n.title, pinned: !!n.pinned, updated: new Date(n.updatedAt).toISOString(),
  ...(full ? { body: n.body } : { preview: n.body.slice(0, 140) }),
});

function financeSummary(m) {
  const c = monthMoney(m);
  const byCat = {};
  for (const t of c.items) if (t.type === 'out') byCat[catLabel('out', t.cat)] = round1((byCat[catLabel('out', t.cat)] || 0) + t.amount);
  const budget = state.settings.budget || 0;
  return {
    month: m, income: round1(c.inc), spent: round1(c.out), saved: round1(c.net), budget: budget || null,
    budget_left: budget ? round1(budget - c.out) : null, spending_by_category: byCat, transactions: c.items.length,
  };
}
function weightSummary() {
  const all = weighIns();
  const last = all.at(-1);
  if (!last) return { latest: null, unit: unit(), goal: state.settings.weightGoal ? round1(fromKg(state.settings.weightGoal)) : null };
  const since = (days) => { const first = all.find((w) => w.date >= addDays(dateKey(), -days)); return first && first !== last ? round1(fromKg(last.kg) - fromKg(first.kg)) : null; };
  const goal = state.settings.weightGoal ? fromKg(state.settings.weightGoal) : null;
  return {
    latest: round1(fromKg(last.kg)), unit: unit(), date: last.date, change_7_days: since(7), change_30_days: since(30), change_90_days: since(90),
    goal: goal == null ? null : round1(goal), to_goal: goal == null ? null : round1(fromKg(last.kg) - goal), weigh_ins: all.length,
  };
}

def('status', 'Everything about today in one reply: tasks, calories, weight, habits, money and businesses. Use it before answering "how am I doing?" or to find the names of things.', {}, () => {
  const today = dateKey();
  const open = state.tasks.filter((t) => !t.done);
  const s = state.settings;
  const food = dayTotals(today);
  return {
    message: `Today is ${today}. ${plural(open.filter((t) => t.due && t.due <= today).length, 'task')} due, ${food.calories} of ${s.calGoal} kcal eaten.`,
    data: {
      date: today, time: new Date().toTimeString().slice(0, 5), name: state.profile.name || null,
      tasks: {
        overdue: sortTasks(open.filter((t) => t.due && t.due < today)).map(taskOut),
        due_today: sortTasks(open.filter((t) => t.due === today)).map(taskOut),
        completed_today: state.tasks.filter((t) => doneOn(t, today)).length, open_total: open.length,
      },
      nutrition: { ...food, goals: { calories: s.calGoal, protein: s.protein, carbs: s.carbs, fat: s.fat }, calories_left: s.calGoal - food.calories },
      weight: weightSummary(),
      habits: state.habits.map((h) => ({ id: h.id, name: h.name, done_today: habitDone(h.id, today), streak_days: streak(h.id) })),
      finances: { ...financeSummary(monthKey()), net_worth: state.accounts.length ? round1(netWorth()) : null, currency: s.currency },
      businesses: state.businesses.map((b) => bizOut(b)),
      notes: state.notes.length,
    },
  };
}, read);

def('search', 'Find anything by text across tasks, notes, foods, habits, transactions, accounts and businesses.', { q: req(str('Text to look for.')), limit: int('Most results per kind. Default 8.', { min: 1, max: 50 }) }, (p) => {
  const q = norm(p.q), n = p.limit || 8;
  const has = (...parts) => parts.some((x) => norm(x).includes(q));
  const data = {
    tasks: state.tasks.filter((t) => has(t.title, t.notes)).slice(-n).map(taskOut),
    notes: state.notes.filter((x) => has(x.title, x.body)).slice(-n).map((x) => noteOut(x)),
    foods: state.foods.filter((x) => has(x.name)).slice(-n).map(foodOut),
    habits: state.habits.filter((h) => has(h.name)).map((h) => habitOut(h)),
    transactions: state.money.filter((t) => has(t.label, catLabel(t.type, t.cat))).slice(-n).map(moneyOut),
    accounts: state.accounts.filter((a) => has(a.name)).map(accountOut),
    businesses: state.businesses.filter((b) => has(b.name, b.notes)).map((b) => bizOut(b)),
    business_transactions: state.txns.filter((t) => has(t.label)).slice(-n).map(txnOut),
  };
  const count = Object.values(data).reduce((a, x) => a + x.length, 0);
  return { message: `${plural(count, 'result')} for "${p.q}".`, data };
}, { ...read, primary: 'q' });

def('export', 'Return all Life OS data as JSON (read only). Useful for analysis or a backup.', {}, () => ({ message: 'All data returned.', data: JSON.parse(JSON.stringify(state)) }), read);

def('go', 'Show a page of the app so the person can see it.', { page: req(oneOf(['dashboard', 'tasks', 'nutrition', 'habits', 'finances', 'notes', 'businesses', 'clips', 'settings', 'agent'], 'Page to open.')), business: str('With page=businesses: open this business.') }, (p) => {
  let hash = { dashboard: '#/', businesses: '#/business', clips: '#/clips' }[p.page] || `#/${p.page}`;
  if (p.page === 'businesses' && p.business) hash = `#/business/${areaId(p.business)}`;
  if (typeof location !== 'undefined') setTimeout(() => { location.hash = hash; }, 0);
  return { message: `Showing ${p.page}.`, data: { hash } };
}, { ...read, primary: 'page' });

/* =========================================================================
   Tasks
   ========================================================================= */
section('Tasks', 'To-dos. A task has a title, an optional due date, a priority and an area (Personal or one of the businesses).');

const TASK_FIELDS = {
  due: day('Due date. Use "none" for no date.', { clearable: true }),
  priority: oneOf(['none', 'low', 'medium', 'high'], 'Priority.', { alias: ['prio'], synonyms: { med: 'medium', urgent: 'high', normal: 'none', 0: 'none', 1: 'low', 2: 'medium', 3: 'high' } }),
  area: str('"Personal" or the name of a business.', { alias: ['business', 'project'] }),
  notes: text('Extra detail.', { alias: ['note'] }),
};
const taskLabel = (t) => t.title;
const openTasks = () => state.tasks.filter((t) => !t.done);
function newTask(p) {
  const t = { id: uid(), title: p.title, due: p.due ?? dateKey(), area: areaId(p.area), prio: PRIO[p.priority] ?? 0, notes: p.notes || '', done: false, doneAt: null, createdAt: Date.now() };
  state.tasks.push(t);
  return t;
}

def('tasks.list', 'List tasks.', {
  filter: oneOf(['open', 'today', 'overdue', 'upcoming', 'anytime', 'done', 'all'], 'Which tasks. "today" includes overdue ones. Default: open.', { alias: ['show', 'status'] }),
  area: str('Only this area: "Personal" or a business name.'),
  q: str('Only tasks containing this text.'),
  limit: int('Most tasks to return. Default 50.', { min: 1, max: 500 }),
}, (p) => {
  const today = dateKey(), f = p.filter || 'open';
  let items = state.tasks.filter((t) => ({
    open: !t.done, today: !t.done && t.due && t.due <= today, overdue: !t.done && t.due && t.due < today, upcoming: !t.done && t.due > today,
    anytime: !t.done && !t.due, done: t.done, all: true,
  }[f]));
  if (p.area) { const a = areaId(p.area); items = items.filter((t) => (t.area || 'personal') === a); }
  if (p.q) items = items.filter((t) => norm(t.title + ' ' + t.notes).includes(norm(p.q)));
  items = f === 'done' ? items.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)) : sortTasks(items);
  return { message: `${plural(items.length, 'task')} (${f}).`, data: { count: items.length, tasks: items.slice(0, p.limit || 50).map(taskOut) } };
}, { ...read, primary: 'filter' });

def('tasks.add', 'Add a task. Due today unless you say otherwise.', { title: req(str('What needs doing.', { alias: ['task', 'name', 'text'] })), ...TASK_FIELDS }, (p) => {
  const t = newTask(p);
  return { message: `Added task "${t.title}"${t.due ? ` due ${t.due}` : ' with no due date'}.`, data: taskOut(t) };
}, { primary: 'title', example: { title: 'Call the bank', due: 'tomorrow', priority: 'high' } });

def('tasks.add_many', 'Add several tasks at once, sharing the same due date, priority and area.', { titles: req(list('The task titles: a JSON array, or one string with titles separated by | or new lines.', { alias: ['tasks', 'items'] })), ...TASK_FIELDS }, (p) => {
  const made = p.titles.map((title) => newTask({ ...p, title }));
  return { message: `Added ${plural(made.length, 'task')}.`, data: { tasks: made.map(taskOut) } };
}, { example: { titles: ['Book flights', 'Reserve hotel', 'Renew passport'], due: 'friday' } });

def('tasks.update', 'Change a task: title, due date, priority, area or notes.', { id: ID, match: MATCH, title: str('New title.'), ...TASK_FIELDS }, (p) => {
  const t = pick(state.tasks, p, taskLabel, 'task');
  if (p.title) t.title = p.title;
  if (p.due !== undefined) t.due = p.due;
  if (p.priority) t.prio = PRIO[p.priority];
  if (p.area !== undefined) t.area = areaId(p.area);
  if (p.notes !== undefined) t.notes = p.notes;
  return { message: `Updated task "${t.title}".`, data: taskOut(t) };
}, { primary: 'match', example: { match: 'call the bank', due: 'friday', priority: 'medium' } });

def('tasks.reschedule', 'Move a task to another day.', { id: ID, match: MATCH, due: req(day('New due date, or "none".', { clearable: true, alias: ['to', 'date'] })) }, (p) => {
  const t = pick(openTasks(), p, taskLabel, 'open task');
  t.due = p.due;
  return { message: `"${t.title}" is now ${t.due ? `due ${t.due}` : 'undated'}.`, data: taskOut(t) };
}, { primary: 'match', example: { match: 'dentist', due: '+7' } });

def('tasks.complete', 'Mark a task as done.', { id: ID, match: MATCH }, (p) => {
  const t = pick(openTasks(), p, taskLabel, 'open task');
  t.done = true; t.doneAt = Date.now();
  return { message: `Completed "${t.title}".`, data: taskOut(t) };
}, { primary: 'match', alias: ['tasks.done', 'tasks.check', 'tasks.finish'], example: { match: 'call the bank' } });

def('tasks.complete_all', 'Mark every open task in a group as done.', { filter: req(oneOf(['today', 'overdue'], '"today" (due today and overdue) or "overdue".')) }, (p) => {
  const today = dateKey();
  const items = openTasks().filter((t) => t.due && (p.filter === 'overdue' ? t.due < today : t.due <= today));
  for (const t of items) { t.done = true; t.doneAt = Date.now(); }
  return { message: `Completed ${plural(items.length, 'task')}.`, data: { tasks: items.map(taskOut) } };
}, { primary: 'filter' });

def('tasks.reopen', 'Mark a completed task as not done.', { id: ID, match: MATCH }, (p) => {
  const t = pick(state.tasks.filter((x) => x.done), p, taskLabel, 'completed task');
  t.done = false; t.doneAt = null;
  return { message: `Reopened "${t.title}".`, data: taskOut(t) };
}, { primary: 'match', alias: ['tasks.uncomplete'] });

def('tasks.delete', 'Delete a task.', { id: ID, match: MATCH }, (p) => {
  const t = pick(state.tasks, p, taskLabel, 'task');
  state.tasks.splice(state.tasks.indexOf(t), 1);
  return { message: `Deleted task "${t.title}".`, data: taskOut(t) };
}, { primary: 'match', alias: ['tasks.remove'] });

def('tasks.clear_completed', 'Delete completed tasks to tidy up.', { older_than_days: int('Only tasks completed more than this many days ago. Default 0 (all completed).', { min: 0 }) }, (p) => {
  const cutoff = Date.now() - (p.older_than_days || 0) * 864e5;
  const gone = state.tasks.filter((t) => t.done && (t.doneAt || 0) <= cutoff);
  state.tasks = state.tasks.filter((t) => !gone.includes(t));
  return { message: `Removed ${plural(gone.length, 'completed task')}.`, data: { removed: gone.length } };
});

/* =========================================================================
   Nutrition
   ========================================================================= */
section('Nutrition', 'The food log. Each entry has a name, calories and optional protein, carbs and fat in grams.');

const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const mealNow = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snack'; };
const FOOD_FIELDS = {
  calories: num('Calories (kcal).', { alias: ['kcal', 'cal', 'cals'], min: 0, max: 20000 }),
  protein: num('Protein in grams.', { alias: ['p'], min: 0, max: 2000 }),
  carbs: num('Carbohydrate in grams.', { alias: ['c', 'carb'], min: 0, max: 2000 }),
  fat: num('Fat in grams.', { alias: ['f'], min: 0, max: 2000 }),
  meal: oneOf(MEALS, 'Meal. Default: chosen from the time of day.', { synonyms: { snacks: 'snack', brunch: 'lunch', supper: 'dinner' } }),
};
const foodLabel = (x) => x.name;
const FOOD_DATE = past('Day of the entry. Default: today.', { alias: ['day', 'on'] });

def('food.log', 'Log something eaten or drunk. Estimate the calories and macros yourself if the person did not give them.', { name: req(str('What was eaten.', { alias: ['food', 'item'] })), ...FOOD_FIELDS, date: FOOD_DATE }, (p) => {
  const x = { id: uid(), date: p.date || dateKey(), meal: p.meal || mealNow(), name: p.name, kcal: Math.round(p.calories || 0), p: p.protein || 0, c: p.carbs || 0, f: p.fat || 0 };
  state.foods.push(x);
  const t = dayTotals(x.date);
  return { message: `Logged ${x.name} (${x.kcal} kcal) for ${x.meal}. ${x.date} total: ${t.calories} of ${state.settings.calGoal} kcal.`, data: { entry: foodOut(x), day: t } };
}, { primary: 'name', alias: ['food.add', 'nutrition.log'], example: { name: 'Chicken burrito bowl', calories: 720, protein: 45, carbs: 80, fat: 22, meal: 'lunch' } });

def('food.list', 'Show what was eaten on a day, with totals against the goals.', { date: FOOD_DATE }, (p) => {
  const d = p.date || dateKey(), s = state.settings;
  const t = dayTotals(d);
  return {
    message: `${plural(t.entries, 'entry')} on ${d}: ${t.calories} of ${s.calGoal} kcal.`,
    data: { ...t, goals: { calories: s.calGoal, protein: s.protein, carbs: s.carbs, fat: s.fat }, calories_left: s.calGoal - t.calories, entries: nutrition(d).items.map(foodOut) },
  };
}, { ...read, primary: 'date' });

def('food.update', 'Correct a food entry.', { id: ID, match: MATCH, date: FOOD_DATE, name: str('New name.'), ...FOOD_FIELDS, move_to: past('Move the entry to this day.') }, (p) => {
  const pool = p.id ? state.foods : state.foods.filter((x) => x.date === (p.date || dateKey()));
  const x = pick(pool, p, foodLabel, 'food entry');
  if (p.name) x.name = p.name;
  if (p.calories !== undefined) x.kcal = Math.round(p.calories);
  if (p.protein !== undefined) x.p = p.protein;
  if (p.carbs !== undefined) x.c = p.carbs;
  if (p.fat !== undefined) x.f = p.fat;
  if (p.meal) x.meal = p.meal;
  if (p.move_to) x.date = p.move_to;
  return { message: `Updated ${x.name} (${x.kcal} kcal).`, data: { entry: foodOut(x), day: dayTotals(x.date) } };
}, { primary: 'match', example: { match: 'burrito', calories: 650 } });

def('food.delete', 'Remove a food entry.', { id: ID, match: MATCH, date: FOOD_DATE }, (p) => {
  const pool = p.id ? state.foods : state.foods.filter((x) => x.date === (p.date || dateKey()));
  const x = pick(pool, p, foodLabel, 'food entry');
  state.foods.splice(state.foods.indexOf(x), 1);
  return { message: `Removed ${x.name} from ${x.date}.`, data: { entry: foodOut(x), day: dayTotals(x.date) } };
}, { primary: 'match', alias: ['food.remove'] });

def('food.repeat', 'Log a food again, copying the calories and macros from the last time it was logged.', { match: req(str('Words from the earlier food name.', { alias: ['name', 'food'] })), meal: FOOD_FIELDS.meal, date: FOOD_DATE }, (p) => {
  const q = norm(p.match);
  const prev = [...state.foods].reverse().find((x) => norm(x.name) === q) || [...state.foods].reverse().find((x) => norm(x.name).includes(q))
    || fail('not_found', `"${p.match}" has not been logged before. Use food.log with calories instead.`);
  const x = { ...prev, id: uid(), date: p.date || dateKey(), meal: p.meal || mealNow() };
  state.foods.push(x);
  return { message: `Logged ${x.name} again (${x.kcal} kcal).`, data: { entry: foodOut(x), day: dayTotals(x.date) } };
}, { primary: 'match', example: { match: 'oats' } });

def('food.known', 'List foods logged before, with their calories and macros, so repeats stay consistent.', { q: str('Only foods containing this text.'), limit: int('Default 30.', { min: 1, max: 200 }) }, (p) => {
  const seen = new Map();
  for (let i = state.foods.length - 1; i >= 0; i--) {
    const x = state.foods[i], k = norm(x.name);
    if (p.q && !k.includes(norm(p.q))) continue;
    if (!seen.has(k)) seen.set(k, { name: x.name, calories: x.kcal, protein: x.p || 0, carbs: x.c || 0, fat: x.f || 0, last_logged: x.date, times: 0 });
    seen.get(k).times++;
  }
  const foods = [...seen.values()].slice(0, p.limit || 30);
  return { message: `${plural(foods.length, 'known food')}.`, data: { foods } };
}, { ...read, primary: 'q', alias: ['food.history'] });

def('nutrition.summary', 'Calories and macros per day over a period, with the average.', { days: int('How many days back, including today. Default 7.', { min: 1, max: 365 }) }, (p) => {
  const days = lastDays(p.days || 7).map(dayTotals);
  const logged = days.filter((d) => d.entries);
  const avg = (k) => (logged.length ? Math.round(logged.reduce((a, d) => a + d[k], 0) / logged.length) : 0);
  const s = state.settings;
  return {
    message: `Average ${avg('calories')} kcal over ${plural(logged.length, 'logged day')} (goal ${s.calGoal}).`,
    data: { goals: { calories: s.calGoal, protein: s.protein, carbs: s.carbs, fat: s.fat }, average: { calories: avg('calories'), protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat') }, days_logged: logged.length, days },
  };
}, { ...read, primary: 'days' });

def('nutrition.set_goals', 'Set the daily calorie and macro goals.', {
  calories: int('Daily calories.', { alias: ['kcal'], min: 500, max: 10000 }), protein: int('Protein grams.', { min: 0, max: 1000 }),
  carbs: int('Carb grams.', { min: 0, max: 2000 }), fat: int('Fat grams.', { min: 0, max: 1000 }),
}, (p) => {
  const s = state.settings;
  if (p.calories === undefined && p.protein === undefined && p.carbs === undefined && p.fat === undefined) fail('missing_param', 'Pass at least one of calories, protein, carbs, fat.');
  if (p.calories !== undefined) s.calGoal = p.calories;
  if (p.protein !== undefined) s.protein = p.protein;
  if (p.carbs !== undefined) s.carbs = p.carbs;
  if (p.fat !== undefined) s.fat = p.fat;
  return { message: `Goals: ${s.calGoal} kcal, ${s.protein} g protein, ${s.carbs} g carbs, ${s.fat} g fat.`, data: { calories: s.calGoal, protein: s.protein, carbs: s.carbs, fat: s.fat } };
});

/* =========================================================================
   Weight
   ========================================================================= */
section('Weight', 'Weigh-ins, one per day. Values are in the person\'s unit unless you pass "unit".');

const UNIT = oneOf(['lb', 'kg'], 'Unit of the value. Default: the unit set in the app.', { synonyms: { lbs: 'lb', pounds: 'lb', pound: 'lb', kgs: 'kg', kilos: 'kg', kilograms: 'kg' } });
const kgOf = (value, u) => (u ? (u === 'kg' ? value : value / 2.2046226218) : toKg(value));

def('weight.log', 'Record a weigh-in. A second one on the same day replaces the first.', { value: req(num('The weight.', { alias: ['weight', 'kg', 'lb', 'lbs'], min: 1, max: 1500 })), unit: UNIT, date: past('Day of the weigh-in. Default: today.', { alias: ['day', 'on'] }) }, (p) => {
  const date = p.date || dateKey();
  if (date > dateKey()) fail('invalid_params', 'A weigh-in cannot be in the future.');
  state.weights = state.weights.filter((w) => w.date !== date);
  const w = { id: uid(), date, kg: kgOf(p.value, p.unit) };
  state.weights.push(w);
  const s = weightSummary();
  return { message: `Logged ${fmtWeight(w.kg)} ${unit()} for ${date}.${s.to_goal != null ? ` ${Math.abs(s.to_goal)} ${unit()} ${s.to_goal === 0 ? 'at goal' : 'from goal'}.` : ''}`, data: { entry: weightOut(w), summary: s } };
}, { primary: 'value', alias: ['weight.add'], example: { value: 178.4 } });

def('weight.list', 'List weigh-ins, newest first.', { days: int('How many days back. Default 30. Use 0 for everything.', { min: 0, max: 5000 }) }, (p) => {
  const n = p.days ?? 30;
  const all = weighIns().filter((w) => !n || w.date >= addDays(dateKey(), -n)).reverse();
  return { message: `${plural(all.length, 'weigh-in')}.`, data: { unit: unit(), summary: weightSummary(), entries: all.map(weightOut) } };
}, { ...read, primary: 'days' });

def('weight.summary', 'Latest weight, the change over 7, 30 and 90 days, and the distance from the goal.', {}, () => {
  const s = weightSummary();
  return { message: s.latest == null ? 'No weigh-ins yet.' : `Latest ${s.latest} ${s.unit} on ${s.date}.`, data: s };
}, read);

def('weight.delete', 'Remove a weigh-in.', { date: past('Day of the weigh-in. Default: today.'), id: ID }, (p) => {
  const w = p.id ? state.weights.find((x) => x.id === p.id) : state.weights.find((x) => x.date === (p.date || dateKey()));
  if (!w) fail('not_found', `No weigh-in on ${p.date || dateKey()}.`);
  state.weights.splice(state.weights.indexOf(w), 1);
  return { message: `Removed the weigh-in for ${w.date}.`, data: weightOut(w) };
}, { primary: 'date', alias: ['weight.remove'] });

def('weight.set_goal', 'Set or clear the goal weight.', { value: req(num('Goal weight, or 0 to remove the goal.', { alias: ['goal', 'weight'], min: 0, max: 1500 })), unit: UNIT }, (p) => {
  state.settings.weightGoal = p.value ? kgOf(p.value, p.unit) : 0;
  return { message: p.value ? `Goal weight set to ${fmtWeight(state.settings.weightGoal)} ${unit()}.` : 'Goal weight removed.', data: weightSummary() };
}, { primary: 'value' });

def('weight.set_unit', 'Show weights in pounds or kilograms. Stored weigh-ins are converted, not changed.', { unit: req(UNIT) }, (p) => {
  state.settings.weightUnit = p.unit;
  return { message: `Weights now shown in ${p.unit}.`, data: weightSummary() };
}, { primary: 'unit' });

/* =========================================================================
   Habits
   ========================================================================= */
section('Habits', 'Things done daily. Checking a habit off each day builds its streak.');

const COLORS = { teal: '#3DDBC8', blue: '#6FA8FF', purple: '#A891FF', pink: '#FB7A8E', amber: '#F4B352', green: '#4FD58A', orange: '#F58A5B', magenta: '#E879C9' };
const COLOR = oneOf(Object.keys(COLORS), 'Colour.', { alias: ['colour'], synonyms: { violet: 'purple', red: 'pink', rose: 'pink', yellow: 'amber', mint: 'teal' } });
const habitLabel = (h) => h.name;
const HABIT_DATE = past('Day. Default: today.', { alias: ['day', 'on'] });
function setHabit(h, d, done) {
  const log = (state.habitLog[d] ||= {});
  if (done) log[h.id] = true; else delete log[h.id];
}

def('habits.list', 'List habits with today\'s status, streaks and the last 7 days.', { date: HABIT_DATE }, (p) => {
  const d = p.date || dateKey();
  const habits = state.habits.map((h) => habitOut(h, d));
  return { message: `${habits.filter((h) => h.done).length} of ${habits.length} habits done on ${d}.`, data: { date: d, habits } };
}, { ...read, primary: 'date' });

def('habits.add', 'Create a habit to track daily.', { name: req(str('The habit.', { alias: ['habit', 'title'] })), color: COLOR }, (p) => {
  if (state.habits.some((h) => norm(h.name) === norm(p.name))) fail('conflict', `There is already a habit called "${p.name}".`);
  const h = { id: uid(), name: p.name, color: COLORS[p.color] || Object.values(COLORS)[state.habits.length % 8], createdAt: Date.now() };
  state.habits.push(h);
  return { message: `Added habit "${h.name}".`, data: habitOut(h) };
}, { primary: 'name', example: { name: 'Read 20 minutes' } });

def('habits.check', 'Mark a habit as done for a day.', { id: ID, match: MATCH, date: HABIT_DATE, done: bool('false to un-check instead. Default true.') }, (p) => {
  const h = pick(state.habits, p, habitLabel, 'habit');
  const d = p.date || dateKey();
  if (d > dateKey()) fail('invalid_params', 'A habit cannot be checked off for a future day.');
  setHabit(h, d, p.done !== false);
  return { message: `${h.name}: ${p.done !== false ? 'done' : 'not done'} on ${d}. Streak ${plural(streak(h.id), 'day')}.`, data: habitOut(h, d) };
}, { primary: 'match', alias: ['habits.done', 'habits.complete', 'habits.log'], example: { match: 'read' } });

def('habits.uncheck', 'Mark a habit as not done for a day.', { id: ID, match: MATCH, date: HABIT_DATE }, (p) => {
  const h = pick(state.habits, p, habitLabel, 'habit');
  const d = p.date || dateKey();
  setHabit(h, d, false);
  return { message: `${h.name}: not done on ${d}.`, data: habitOut(h, d) };
}, { primary: 'match' });

def('habits.check_all', 'Mark every habit as done for a day.', { date: HABIT_DATE }, (p) => {
  const d = p.date || dateKey();
  if (d > dateKey()) fail('invalid_params', 'Habits cannot be checked off for a future day.');
  for (const h of state.habits) setHabit(h, d, true);
  return { message: `All ${plural(state.habits.length, 'habit')} done on ${d}.`, data: { date: d, habits: state.habits.map((h) => habitOut(h, d)) } };
}, { primary: 'date' });

def('habits.update', 'Rename a habit or change its colour.', { id: ID, match: MATCH, name: str('New name.'), color: COLOR }, (p) => {
  const h = pick(state.habits, p, habitLabel, 'habit');
  if (p.name) h.name = p.name;
  if (p.color) h.color = COLORS[p.color];
  return { message: `Updated habit "${h.name}".`, data: habitOut(h) };
}, { primary: 'match', alias: ['habits.rename'] });

def('habits.delete', 'Delete a habit and stop tracking it.', { id: ID, match: MATCH }, (p) => {
  const h = pick(state.habits, p, habitLabel, 'habit');
  state.habits.splice(state.habits.indexOf(h), 1);
  return { message: `Deleted habit "${h.name}".`, data: { id: h.id, name: h.name } };
}, { primary: 'match', alias: ['habits.remove'] });

/* =========================================================================
   Finances (personal)
   ========================================================================= */
section('Finances', 'Personal money: income, spending, a monthly budget and account balances. Business money is separate (see Businesses).');

const KIND = oneOf(['expense', 'income'], 'expense or income.', { alias: ['kind'], synonyms: { out: 'expense', spend: 'expense', spent: 'expense', in: 'income', earned: 'income', earning: 'income' } });
const AMOUNT = num('Amount of money, as a plain number.', { alias: ['value', 'price', 'cost', 'total'], min: 0.01, max: 1e9 });
const MONEY_DATE = past('Day it happened. Default: today.', { alias: ['day', 'on'] });
const CAT_WORDS = {
  out: { groceries: 'food', grocery: 'food', restaurant: 'food', restaurants: 'food', dining: 'food', coffee: 'food', lunch: 'food', dinner: 'food', takeout: 'food', rent: 'housing', mortgage: 'housing',
    home: 'housing', gas: 'transport', fuel: 'transport', uber: 'transport', taxi: 'transport', car: 'transport', transit: 'transport', parking: 'transport', utilities: 'bills', phone: 'bills', internet: 'bills',
    subscription: 'bills', subscriptions: 'bills', insurance: 'bills', electric: 'bills', doctor: 'health', pharmacy: 'health', gym: 'health', medical: 'health', clothes: 'shopping', clothing: 'shopping',
    amazon: 'shopping', entertainment: 'fun', movies: 'fun', games: 'fun', bar: 'fun', drinks: 'fun', flight: 'travel', flights: 'travel', hotel: 'travel', vacation: 'travel', misc: 'other' },
  in: { paycheck: 'salary', wages: 'salary', pay: 'salary', wage: 'salary', freelance: 'business', consulting: 'business', client: 'business', dividends: 'investments', interest: 'investments', gifts: 'gift', refund: 'other' },
};
function catId(type, v) {
  if (v == null || v === '') return 'other';
  const q = norm(v), cats = MONEY_CATS[type];
  const hit = cats.find((c) => c[0] === q || norm(c[1]) === q) || (CAT_WORDS[type][q] && cats.find((c) => c[0] === CAT_WORDS[type][q])) || cats.find((c) => norm(c[1]).includes(q) || q.includes(c[0]));
  return hit ? hit[0] : fail('invalid_params', `Unknown ${type === 'in' ? 'income' : 'expense'} category "${v}". Use one of: ${cats.map((c) => c[1]).join(', ')}.`);
}
const moneyLabel = (t) => `${t.label || ''} ${catLabel(t.type, t.cat)}`;
function addMoney(type, p) {
  const t = { id: uid(), type, amount: round2(p.amount), cat: catId(type, p.category), label: p.note || '', date: p.date || dateKey() };
  state.money.push(t);
  const m = financeSummary(t.date.slice(0, 7));
  return {
    message: `${type === 'in' ? 'Income' : 'Expense'} of ${money2(t.amount)} added (${catLabel(type, t.cat)}${t.label ? `, ${t.label}` : ''}).${type === 'out' && m.budget ? ` ${money2(Math.abs(m.budget_left))} ${m.budget_left < 0 ? 'over' : 'left in'} the ${t.date.slice(0, 7)} budget.` : ''}`,
    data: { transaction: moneyOut(t), month: m },
  };
}
const round2 = (n) => Math.round(n * 100) / 100;
const money2 = (n) => (Number.isInteger(n) ? money(n) : `${money(Math.trunc(n))}.${String(Math.round(Math.abs(n % 1) * 100)).padStart(2, '0')}`);
const MONEY_FIELDS = { category: str('Category name. See money.categories. Default: Other.', { alias: ['cat'] }), note: str('What it was for.', { alias: ['label', 'description', 'desc', 'for', 'name'] }), date: MONEY_DATE };

def('money.expense', 'Record money spent.', { amount: req(AMOUNT), ...MONEY_FIELDS }, (p) => addMoney('out', p),
  { primary: 'amount', alias: ['money.spend', 'money.spent'], example: { amount: 42.5, category: 'Food & dining', note: 'Groceries' } });

def('money.income', 'Record money received.', { amount: req(AMOUNT), ...MONEY_FIELDS }, (p) => addMoney('in', p),
  { primary: 'amount', alias: ['money.earn', 'money.earned'], example: { amount: 5200, category: 'Salary', note: 'Paycheck' } });

def('money.add', 'Record a transaction when the type is given as a parameter.', { type: req(KIND), amount: req(AMOUNT), ...MONEY_FIELDS }, (p) => addMoney(p.type === 'income' ? 'in' : 'out', p));

def('money.list', 'List personal transactions for a month.', { month: month(), type: KIND, category: str('Only this category.'), q: str('Only transactions containing this text.'), limit: int('Default 50.', { min: 1, max: 1000 }) }, (p) => {
  const m = p.month || monthKey();
  let items = state.money.filter((t) => t.date.startsWith(m));
  if (p.type) items = items.filter((t) => t.type === (p.type === 'income' ? 'in' : 'out'));
  if (p.category) items = items.filter((t) => p.type ? t.cat === catId(t.type, p.category) : norm(catLabel(t.type, t.cat)).includes(norm(p.category)) || t.cat === norm(p.category));
  if (p.q) items = items.filter((t) => norm(moneyLabel(t)).includes(norm(p.q)));
  items.sort((a, b) => b.date.localeCompare(a.date));
  return { message: `${plural(items.length, 'transaction')} in ${m}.`, data: { summary: financeSummary(m), transactions: items.slice(0, p.limit || 50).map(moneyOut) } };
}, { ...read, primary: 'month' });

def('money.summary', 'Income, spending, savings, budget and spending by category for a month, plus net worth.', { month: month() }, (p) => {
  const s = financeSummary(p.month || monthKey());
  return { message: `${s.month}: ${money2(s.income)} in, ${money2(s.spent)} out, ${money2(Math.abs(s.saved))} ${s.saved < 0 ? 'overspent' : 'saved'}.`, data: { ...s, net_worth: state.accounts.length ? round1(netWorth()) : null, currency: state.settings.currency } };
}, { ...read, primary: 'month' });

def('money.update', 'Correct a personal transaction.', { id: ID, match: MATCH, month: month('Month to look in when using "match". Default: this month.'), amount: AMOUNT, category: MONEY_FIELDS.category, note: MONEY_FIELDS.note, date: MONEY_DATE, type: KIND }, (p) => {
  const pool = p.id ? state.money : state.money.filter((t) => t.date.startsWith(p.month || monthKey()));
  const t = pick(pool, p, moneyLabel, 'transaction', (x) => ({ id: x.id, label: `${x.date} ${money2(x.amount)} ${moneyLabel(x).trim()}` }));
  if (p.type) { const type = p.type === 'income' ? 'in' : 'out'; if (type !== t.type) { t.type = type; t.cat = catId(type, p.category); } }
  if (p.amount !== undefined) t.amount = round2(p.amount);
  if (p.category !== undefined) t.cat = catId(t.type, p.category);
  if (p.note !== undefined) t.label = p.note;
  if (p.date) t.date = p.date;
  return { message: `Updated: ${money2(t.amount)} ${catLabel(t.type, t.cat)} on ${t.date}.`, data: { transaction: moneyOut(t), month: financeSummary(t.date.slice(0, 7)) } };
}, { primary: 'match', example: { match: 'groceries', amount: 48.2 } });

def('money.delete', 'Delete a personal transaction.', { id: ID, match: MATCH, month: month('Month to look in when using "match". Default: this month.') }, (p) => {
  const pool = p.id ? state.money : state.money.filter((t) => t.date.startsWith(p.month || monthKey()));
  const t = pick(pool, p, moneyLabel, 'transaction', (x) => ({ id: x.id, label: `${x.date} ${money2(x.amount)} ${moneyLabel(x).trim()}` }));
  state.money.splice(state.money.indexOf(t), 1);
  return { message: `Deleted the ${money2(t.amount)} ${t.type === 'in' ? 'income' : 'expense'} from ${t.date}.`, data: { transaction: moneyOut(t) } };
}, { primary: 'match', alias: ['money.remove'] });

def('money.categories', 'List the expense and income categories.', {}, () => ({ message: 'Categories.', data: { expense: MONEY_CATS.out.map((c) => c[1]), income: MONEY_CATS.in.map((c) => c[1]) } }), read);

def('money.set_budget', 'Set the monthly spending budget. 0 removes it.', { amount: req(num('Monthly budget, or 0 for none.', { alias: ['budget', 'value'], min: 0, max: 1e9 })) }, (p) => {
  state.settings.budget = Math.round(p.amount);
  return { message: p.amount ? `Monthly budget set to ${money(p.amount)}.` : 'Budget removed.', data: financeSummary(monthKey()) };
}, { primary: 'amount', alias: ['budget.set'] });

const ACCOUNT_KIND = oneOf(['asset', 'debt'], 'asset (money you own) or debt (money you owe).', { alias: ['type'], synonyms: { owned: 'asset', savings: 'asset', checking: 'asset', cash: 'asset', owed: 'debt', loan: 'debt', credit: 'debt', liability: 'debt' } });
const BALANCE = num('Current balance, as a positive number.', { alias: ['amount', 'value'], min: 0, max: 1e12 });
const accountLabel = (a) => a.name;
const worth = () => ({ net_worth: round1(netWorth()), accounts: state.accounts.map(accountOut) });

def('accounts.list', 'List accounts, savings and debts with the net worth.', {}, () => ({ message: `Net worth ${money2(round1(netWorth()))} across ${plural(state.accounts.length, 'account')}.`, data: worth() }), { ...read, alias: ['networth', 'money.networth'] });

def('accounts.add', 'Add an account, savings pot or debt.', { name: req(str('Account name.')), kind: ACCOUNT_KIND, balance: BALANCE }, (p) => {
  if (state.accounts.some((a) => norm(a.name) === norm(p.name))) fail('conflict', `There is already an account called "${p.name}". Use accounts.set_balance to change it.`);
  const a = { id: uid(), name: p.name, kind: p.kind || 'asset', balance: round2(p.balance || 0) };
  state.accounts.push(a);
  return { message: `Added ${a.kind} account "${a.name}" at ${money2(a.balance)}.`, data: { account: accountOut(a), ...worth() } };
}, { primary: 'name', example: { name: 'Savings', kind: 'asset', balance: 12500 } });

def('accounts.set_balance', 'Set an account to a new balance.', { id: ID, match: MATCH, balance: req(BALANCE) }, (p) => {
  const a = pick(state.accounts, p, accountLabel, 'account');
  a.balance = round2(p.balance);
  return { message: `${a.name} is now ${money2(a.balance)}.`, data: { account: accountOut(a), ...worth() } };
}, { primary: 'match', alias: ['accounts.balance'], example: { match: 'savings', balance: 13100 } });

def('accounts.adjust', 'Add to or subtract from an account balance.', { id: ID, match: MATCH, by: req(num('Amount to add. Negative to subtract.', { alias: ['amount', 'delta'], min: -1e12, max: 1e12 })) }, (p) => {
  const a = pick(state.accounts, p, accountLabel, 'account');
  a.balance = Math.max(0, round2(a.balance + p.by));
  return { message: `${a.name} is now ${money2(a.balance)}.`, data: { account: accountOut(a), ...worth() } };
}, { primary: 'match' });

def('accounts.update', 'Rename an account or change whether it is an asset or a debt.', { id: ID, match: MATCH, name: str('New name.'), kind: ACCOUNT_KIND, balance: BALANCE }, (p) => {
  const a = pick(state.accounts, p, accountLabel, 'account');
  if (p.name) a.name = p.name;
  if (p.kind) a.kind = p.kind;
  if (p.balance !== undefined) a.balance = round2(p.balance);
  return { message: `Updated account "${a.name}".`, data: { account: accountOut(a), ...worth() } };
}, { primary: 'match' });

def('accounts.delete', 'Delete an account.', { id: ID, match: MATCH }, (p) => {
  const a = pick(state.accounts, p, accountLabel, 'account');
  state.accounts.splice(state.accounts.indexOf(a), 1);
  return { message: `Deleted account "${a.name}".`, data: worth() };
}, { primary: 'match', alias: ['accounts.remove'] });

/* =========================================================================
   Businesses
   ========================================================================= */
section('Businesses', 'Each business has its own income, expenses, monthly revenue goal, notes and tasks. Add a task for a business with tasks.add and area set to its name.');

const BIZ = req(str('Name of the business (or words from it).', { alias: ['biz', 'name', 'company'] }));
const theBiz = (p) => pick(state.businesses, state.businesses.some((b) => b.id === p.business) ? { id: p.business } : { match: p.business }, bizLabel, 'business');
function addTxn(type, p) {
  const b = theBiz(p);
  const t = { id: uid(), biz: b.id, type, amount: round2(p.amount), label: p.description || '', date: p.date || dateKey() };
  state.txns.push(t);
  return { message: `${b.name}: ${type === 'in' ? 'income' : 'expense'} of ${money2(t.amount)}${t.label ? ` (${t.label})` : ''} added.`, data: { transaction: txnOut(t), business: bizOut(b, t.date.slice(0, 7)) } };
}
const TXN_FIELDS = { amount: req(AMOUNT), description: str('What it was.', { alias: ['label', 'note', 'desc', 'for'] }), date: MONEY_DATE };
const txnLabel = (t) => t.label || (t.type === 'in' ? 'income' : 'expense');
const txnBrief = (x) => ({ id: x.id, label: `${x.date} ${money2(x.amount)} ${txnLabel(x)}` });

def('business.list', 'List businesses with this month\'s income, expenses, net and open tasks.', { month: month() }, (p) => {
  const items = state.businesses.map((b) => bizOut(b, p.month || monthKey()));
  return { message: `${plural(items.length, 'business')}.`, data: { businesses: items } };
}, { ...read, alias: ['businesses.list'] });

def('business.add', 'Create a business.', { name: req(str('Business name.')), goal: num('Monthly revenue goal.', { alias: ['monthly_goal'], min: 0, max: 1e12 }), color: COLOR }, (p) => {
  if (state.businesses.some((b) => norm(b.name) === norm(p.name))) fail('conflict', `There is already a business called "${p.name}".`);
  const b = { id: uid(), name: p.name, color: COLORS[p.color] || Object.values(COLORS)[(state.businesses.length + 1) % 8], goal: p.goal || 0, notes: '' };
  state.businesses.push(b);
  return { message: `Added business "${b.name}".`, data: bizOut(b) };
}, { primary: 'name', alias: ['businesses.add'], example: { name: 'Northwind Studio', goal: 12000 } });

def('business.update', 'Rename a business or change its monthly goal or colour.', { business: BIZ, new_name: str('New name.', { alias: ['rename'] }), goal: num('Monthly revenue goal. 0 removes it.', { min: 0, max: 1e12 }), color: COLOR }, (p) => {
  const b = theBiz(p);
  if (p.new_name) b.name = p.new_name;
  if (p.goal !== undefined) b.goal = p.goal;
  if (p.color) b.color = COLORS[p.color];
  return { message: `Updated business "${b.name}".`, data: bizOut(b) };
}, { primary: 'business' });

def('business.delete', 'Delete a business. Its tasks move to Personal and its transactions are removed.', { business: BIZ }, (p) => {
  const b = theBiz(p);
  state.businesses.splice(state.businesses.indexOf(b), 1);
  const gone = state.txns.filter((t) => t.biz === b.id).length;
  state.txns = state.txns.filter((t) => t.biz !== b.id);
  for (const t of state.tasks) if (t.area === b.id) t.area = 'personal';
  return { message: `Deleted business "${b.name}" and ${plural(gone, 'transaction')}.`, data: { id: b.id, name: b.name } };
}, { primary: 'business', alias: ['business.remove'] });

def('business.income', 'Record income for a business.', { business: BIZ, ...TXN_FIELDS }, (p) => addTxn('in', p),
  { alias: ['business.revenue', 'business.sale'], example: { business: 'Northwind', amount: 2400, description: 'Client invoice' } });

def('business.expense', 'Record an expense for a business.', { business: BIZ, ...TXN_FIELDS }, (p) => addTxn('out', p),
  { alias: ['business.cost'], example: { business: 'Northwind', amount: 89, description: 'Software' } });

def('business.transactions', 'List a business\'s transactions.', { business: BIZ, month: month('Only this month. Default: all months.'), limit: int('Default 50.', { min: 1, max: 1000 }) }, (p) => {
  const b = theBiz(p);
  let items = state.txns.filter((t) => t.biz === b.id);
  if (p.month) items = items.filter((t) => t.date.startsWith(p.month));
  items.sort((a, c) => c.date.localeCompare(a.date));
  return { message: `${plural(items.length, 'transaction')} for ${b.name}.`, data: { business: bizOut(b, p.month || monthKey()), transactions: items.slice(0, p.limit || 50).map(txnOut) } };
}, { ...read, primary: 'business' });

def('business.summary', 'Income, expenses, net, goal progress and open tasks for one business.', { business: BIZ, month: month() }, (p) => {
  const b = theBiz(p), o = bizOut(b, p.month || monthKey());
  return {
    message: `${b.name} in ${o.month}: ${money2(o.income)} in, ${money2(o.expenses)} out, net ${money2(o.net)}.`,
    data: { ...o, goal_progress: o.monthly_goal ? Math.round((o.income / o.monthly_goal) * 100) + '%' : null, notes: b.notes || '', tasks: sortTasks(state.tasks.filter((t) => t.area === b.id && !t.done)).map(taskOut) },
  };
}, { ...read, primary: 'business' });

def('business.update_transaction', 'Correct a business transaction.', { business: BIZ, id: ID, match: MATCH, amount: AMOUNT, description: TXN_FIELDS.description, date: MONEY_DATE, type: KIND }, (p) => {
  const b = theBiz(p);
  const t = pick(state.txns.filter((x) => x.biz === b.id), p, txnLabel, 'transaction', txnBrief);
  if (p.amount !== undefined) t.amount = round2(p.amount);
  if (p.description !== undefined) t.label = p.description;
  if (p.date) t.date = p.date;
  if (p.type) t.type = p.type === 'income' ? 'in' : 'out';
  return { message: `Updated: ${money2(t.amount)} ${txnLabel(t)} on ${t.date}.`, data: { transaction: txnOut(t), business: bizOut(b, t.date.slice(0, 7)) } };
});

def('business.delete_transaction', 'Delete a business transaction.', { business: BIZ, id: ID, match: MATCH }, (p) => {
  const b = theBiz(p);
  const t = pick(state.txns.filter((x) => x.biz === b.id), p, txnLabel, 'transaction', txnBrief);
  state.txns.splice(state.txns.indexOf(t), 1);
  return { message: `Deleted the ${money2(t.amount)} ${txnLabel(t)} from ${b.name}.`, data: { transaction: txnOut(t), business: bizOut(b) } };
});

def('business.set_notes', 'Replace or add to the notes kept on a business.', { business: BIZ, text: req(text('The text.', { alias: ['notes', 'note'] })), append: bool('true to add to the end instead of replacing. Default false.') }, (p) => {
  const b = theBiz(p);
  b.notes = p.append && b.notes ? `${b.notes}\n${p.text}` : p.text;
  return { message: `Notes for ${b.name} ${p.append ? 'added to' : 'saved'}.`, data: { business: b.name, notes: b.notes } };
}, { alias: ['business.notes'] });

/* =========================================================================
   Clip stats
   ========================================================================= */
section('Clip stats', 'Numbers for the clipping channels connected to Post for Me. They come from the last refresh of the Clip stats page on this device and are not fetched live, so check "updated".');

const clipCache = () => { try { return JSON.parse(localStorage.getItem('lifeos:clips')); } catch { return null; } };
const clipData = () => clipCache() || fail('not_ready', 'Clip stats have not been loaded on this device yet. Open the Clip stats page in Life OS (go page=clips) and try again.');
const CLIP_DAYS = int('Period in days, counted back from now: 7, 28 or 90. Use 0 for everything loaded. Default 7.', { min: 0, max: 365 });
const CLIP_PLATFORM = str('Only this platform, for example tiktok, youtube or instagram.');
const clipTotals = (t) => ({
  clips: t.clips, views: t.views, likes: t.likes, comments: t.comments, shares: t.shares, saves: t.saves,
  engagement_rate: Math.round(t.rate * 10000) / 10000, average_views_per_clip: Math.round(t.avgViews), watch_seconds: Math.round(t.watch), followers_gained: t.follows,
});
const clipOut = (p, accounts) => {
  const a = accounts.find((x) => x.id === p.account);
  return { text: p.text, platform: p.platform, channel: a?.username || a?.name || null, posted: p.at, url: p.url || null, ...(p.m ? { views: p.m.views, likes: p.m.likes, comments: p.m.comments, shares: p.m.shares, saves: p.m.saves } : { views: null }) };
};

def('clips.summary', 'Views, engagement and posting activity across every clipping channel, with a line per platform and per channel, and which channels need attention.', { days: CLIP_DAYS, platform: CLIP_PLATFORM }, (p) => {
  const data = clipData();
  const days = p.days ?? 7;
  const s = summarise(data, { days, platform: norm(p.platform || '') });
  return {
    message: `${compact(s.total.views)} views from ${plural(s.total.clips, 'clip')} across ${plural(s.accounts.length, 'channel')} ${days ? `in the last ${days} days` : 'in everything loaded'} (updated ${new Date(data.at).toISOString()}).`,
    data: {
      updated: new Date(data.at).toISOString(), period_days: days || null, totals: clipTotals(s.total),
      previous_period_clips: s.previous ? s.previous.clips : null,
      platforms: s.platforms.map((x) => ({ platform: x.platform, channels: x.accounts, ...clipTotals(x) })),
      channels: s.accounts.map((a) => ({ channel: a.username || a.name || a.id, platform: a.platform, status: a.broken && a.status === 'connected' ? 'posts failing' : a.status, posts_sent: a.posted?.checked ?? null, posts_failed: a.posted?.failed ?? null, ...clipTotals(a), days_since_last_clip: a.daysSincePost, best_clip_views: a.best?.m.views ?? null })),
      needs_attention: {
        disconnected: s.disconnected.map((a) => a.username || a.id),
        not_working: s.broken.map((a) => ({ channel: a.username || a.id, platform: a.platform, why: a.why, needs_reconnecting: a.reconnect, posts_failed: a.posted?.failed ?? null, posts_sent: a.posted?.checked ?? null, failing_since: a.failedSince })),
        quiet_for_over_3_days: s.quiet.map((a) => a.username || a.id),
      },
      posting_queue: data.pipeline ? { scheduled: data.pipeline.scheduled, processing: data.pipeline.processing, drafts: data.pipeline.draft, published: data.pipeline.processed, recent_failures: (data.health || []).reduce((n, h) => n + h.failed, 0), recent_posts_checked: (data.health || []).reduce((n, h) => n + h.checked, 0) } : null,
    },
  };
}, { ...read, primary: 'days', alias: ['clips.stats', 'clips.status'] });

def('clips.top', 'The best performing clips by views.', { days: CLIP_DAYS, platform: CLIP_PLATFORM, limit: int('How many clips. Default 10.', { min: 1, max: 50 }) }, (p) => {
  const data = clipData();
  const s = summarise(data, { days: p.days ?? 7, platform: norm(p.platform || '') });
  const all = data.posts.filter((x) => x.m && (!p.platform || x.platform === norm(p.platform)) && (!(p.days ?? 7) || Date.parse(x.at || 0) >= Date.now() - (p.days ?? 7) * 864e5));
  const top = all.sort((a, b) => b.m.views - a.m.views).slice(0, p.limit || 10);
  return { message: top.length ? `Top clip: ${compact(top[0].m.views)} views. ${plural(top.length, 'clip')} listed.` : 'No clips with numbers in that period.', data: { updated: new Date(data.at).toISOString(), totals: clipTotals(s.total), clips: top.map((x) => clipOut(x, data.accounts)) } };
}, { ...read, primary: 'limit', alias: ['clips.best'] });

/* =========================================================================
   Notes
   ========================================================================= */
section('Notes', 'Free-form notes with a title and body. Pinned notes stay at the top.');

const noteLabel = (n) => n.title;
const titleFrom = (title, body) => title || String(body || '').split('\n')[0].slice(0, 60) || 'Untitled';

def('notes.list', 'List notes, pinned first.', { q: str('Only notes containing this text.'), limit: int('Default 30.', { min: 1, max: 500 }) }, (p) => {
  let items = [...state.notes].sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
  if (p.q) items = items.filter((n) => norm(n.title + ' ' + n.body).includes(norm(p.q)));
  return { message: `${plural(items.length, 'note')}.`, data: { notes: items.slice(0, p.limit || 30).map((n) => noteOut(n)) } };
}, { ...read, primary: 'q' });

def('notes.get', 'Read one note in full.', { id: ID, match: MATCH }, (p) => {
  const n = pick(state.notes, p, noteLabel, 'note');
  return { message: `Note "${n.title}".`, data: noteOut(n, true) };
}, { ...read, primary: 'match', alias: ['notes.read'] });

def('notes.add', 'Write a new note.', { title: str('Title. Taken from the first line of the body if left out.'), body: text('The note text.', { alias: ['text', 'content', 'note'] }), pinned: bool('Pin it to the top.', { alias: ['pin'] }) }, (p) => {
  if (!p.title && !p.body) fail('missing_param', 'A note needs a title or a body.');
  const n = { id: uid(), title: titleFrom(p.title, p.body), body: p.body || '', pinned: !!p.pinned, updatedAt: Date.now() };
  state.notes.push(n);
  return { message: `Saved note "${n.title}".`, data: noteOut(n, true) };
}, { primary: 'title', alias: ['notes.create'], example: { title: 'Gift ideas', body: 'Mum: pottery class\nSam: headphones' } });

def('notes.append', 'Add a line of text to the end of an existing note.', { id: ID, match: MATCH, text: req(text('Text to add.', { alias: ['body', 'line'] })) }, (p) => {
  const n = pick(state.notes, p, noteLabel, 'note');
  n.body = n.body ? `${n.body}\n${p.text}` : p.text;
  n.updatedAt = Date.now();
  return { message: `Added to note "${n.title}".`, data: noteOut(n, true) };
}, { example: { match: 'gift ideas', text: 'Dad: fishing rod' } });

def('notes.update', 'Change a note\'s title or replace its body.', { id: ID, match: MATCH, title: str('New title.'), body: text('New body (replaces the old one).', { alias: ['text', 'content'] }), pinned: bool('Pin or unpin.', { alias: ['pin'] }) }, (p) => {
  const n = pick(state.notes, p, noteLabel, 'note');
  if (p.title) n.title = p.title;
  if (p.body !== undefined) n.body = p.body;
  if (p.pinned !== undefined) n.pinned = p.pinned;
  n.updatedAt = Date.now();
  return { message: `Updated note "${n.title}".`, data: noteOut(n, true) };
}, { primary: 'match' });

def('notes.pin', 'Pin a note to the top, or unpin it.', { id: ID, match: MATCH, pinned: bool('false to unpin. Default true.') }, (p) => {
  const n = pick(state.notes, p, noteLabel, 'note');
  n.pinned = p.pinned !== false;
  return { message: `${n.pinned ? 'Pinned' : 'Unpinned'} "${n.title}".`, data: noteOut(n) };
}, { primary: 'match' });

def('notes.delete', 'Delete a note.', { id: ID, match: MATCH }, (p) => {
  const n = pick(state.notes, p, noteLabel, 'note');
  state.notes.splice(state.notes.indexOf(n), 1);
  return { message: `Deleted note "${n.title}".`, data: { id: n.id, title: n.title } };
}, { primary: 'match', alias: ['notes.remove'] });

/* =========================================================================
   Settings
   ========================================================================= */
section('Settings', 'Profile and preferences.');

const prefs = () => {
  const s = state.settings;
  return {
    name: state.profile.name || null, theme: s.theme, currency: s.currency, weight_unit: unit(),
    goals: { calories: s.calGoal, protein: s.protein, carbs: s.carbs, fat: s.fat, weight: s.weightGoal ? round1(fromKg(s.weightGoal)) : null, monthly_budget: s.budget || null },
  };
};
def('settings.get', 'Read the profile, preferences and goals.', {}, () => ({ message: 'Settings.', data: prefs() }), read);

def('settings.set', 'Change the name used in the greeting, the theme or the currency.', {
  name: str('First name for the greeting.', { max: 40 }), theme: oneOf(['system', 'light', 'dark'], 'Appearance.', { synonyms: { auto: 'system' } }),
  currency: str('Three-letter currency code such as USD, EUR or GBP.'),
}, (p) => {
  if (p.name === undefined && !p.theme && !p.currency) fail('missing_param', 'Pass at least one of name, theme, currency.');
  if (p.name !== undefined) state.profile.name = p.name;
  if (p.theme) state.settings.theme = p.theme;
  if (p.currency) {
    const c = p.currency.toUpperCase();
    try { new Intl.NumberFormat(undefined, { style: 'currency', currency: c }); } catch { fail('invalid_params', `"${p.currency}" is not a currency code. Use one like USD, EUR or GBP.`); }
    state.settings.currency = c;
  }
  return { message: 'Settings saved.', data: prefs() };
});
