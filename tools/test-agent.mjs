// Exercises every agent command and the engine around them: node tools/test-agent.mjs
import './agent-env.mjs';
import assert from 'node:assert/strict';

const { state, replaceState, dateKey, addDays, monthKey, flush } = await import('../js/store.js');
const { run, runLink, setAccess, access, activity, spec, guide } = await import('../js/agent/engine.js');
const { COMMANDS, parseDate, parseMonth } = await import('../js/agent/commands.js');

let passed = 0;
const failures = [];
const used = new Set();
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { failures.push(`${name}\n    ${String(e.message).split('\n').slice(0, 6).join('\n    ')}`); }
}
/** Run a command that must succeed. */
function ok(input) {
  const r = run(input);
  for (const x of r.results || [r]) if (x.command) used.add(x.command);
  assert.equal(r.ok, true, `expected success for ${JSON.stringify(input)}, got: ${JSON.stringify(r.error || r.message)}`);
  return r;
}
/** Run a command that must fail with this error code. */
function bad(input, code) {
  const r = run(input);
  assert.equal(r.ok, false, `expected failure for ${JSON.stringify(input)}`);
  assert.equal(r.error.code, code, `wrong error for ${JSON.stringify(input)}: ${r.error.message}`);
  return r;
}
const today = dateKey();
const reset = () => { replaceState(null); state.settings.weightUnit = 'lb'; state.settings.currency = 'USD'; localStorage.removeItem('lifeos:agent-undo'); };
reset();

/* ---------- dates ---------- */
test('dates: words and offsets', () => {
  assert.equal(parseDate('today'), today);
  assert.equal(parseDate('Tomorrow'), addDays(today, 1));
  assert.equal(parseDate('yesterday'), addDays(today, -1));
  assert.equal(parseDate('+3'), addDays(today, 3));
  assert.equal(parseDate('-2'), addDays(today, -2));
  assert.equal(parseDate('in 2 weeks'), addDays(today, 14));
  assert.equal(parseDate('3 days ago'), addDays(today, -3));
  assert.equal(parseDate('2027-01-05'), '2027-01-05');
  assert.equal(parseDate('2027-1-5'), '2027-01-05');
  assert.throws(() => parseDate('2027-02-30'));
  assert.throws(() => parseDate('soonish'));
});
test('dates: weekdays point forward for due dates and back for logs', () => {
  const dow = new Date().getDay();
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  assert.equal(parseDate(names[dow], 'future'), addDays(today, 7), 'same weekday means next week');
  assert.equal(parseDate(names[dow], 'past'), today, 'same weekday means today for logs');
  assert.equal(parseDate(names[(dow + 2) % 7], 'future'), addDays(today, 2));
  assert.equal(parseDate(names[(dow + 5) % 7], 'past'), addDays(today, -2));
  assert.equal(parseDate(names[(dow + 1) % 7].slice(0, 3), 'future'), addDays(today, 1));
  assert.equal(parseDate(`last ${names[(dow + 6) % 7]}`, 'future'), addDays(today, -1));
});
test('dates: month names and slashes', () => {
  const y = new Date().getFullYear();
  assert.match(parseDate('Dec 25', 'future'), /^\d{4}-12-25$/);
  assert.equal(parseDate('5 March 2027'), '2027-03-05');
  assert.equal(parseDate('3/9/2027'), '2027-03-09');
  assert.ok(parseDate('Jan 1', 'past') <= today);
  assert.ok(Number(parseDate('Jan 1', 'past').slice(0, 4)) <= y);
});
test('months', () => {
  assert.equal(parseMonth('this'), monthKey());
  assert.equal(parseMonth('2026-03'), '2026-03');
  assert.equal(parseMonth('2026-3'), '2026-03');
  assert.ok(parseMonth('last') < monthKey());
  assert.ok(parseMonth('march') <= monthKey());
  assert.throws(() => parseMonth('2026-13'));
});

/* ---------- tasks ---------- */
test('tasks: add, list, update, complete, reopen, delete', () => {
  const a = ok({ do: 'tasks.add', title: 'Call the bank', due: 'tomorrow', priority: 'high' });
  assert.equal(a.data.due, addDays(today, 1));
  assert.equal(a.data.priority, 'high');
  assert.equal(a.undoable, true);
  assert.equal(ok({ do: 'tasks.add', title: 'Water plants' }).data.due, today, 'due today by default');
  assert.equal(ok({ do: 'tasks.add', title: 'Someday thing', due: 'none' }).data.due, null);
  assert.equal(ok({ do: 'tasks.list' }).data.count, 3);
  assert.equal(ok({ do: 'tasks.list', filter: 'today' }).data.count, 1);
  assert.equal(ok({ do: 'tasks.list', filter: 'upcoming' }).data.count, 1);
  assert.equal(ok({ do: 'tasks.list', filter: 'anytime' }).data.count, 1);
  assert.equal(ok({ do: 'tasks.list', q: 'plants' }).data.tasks[0].title, 'Water plants');
  const u = ok({ do: 'tasks.update', match: 'bank', title: 'Call the bank about the loan', prio: 'med', notes: 'Ask for Sam' });
  assert.equal(u.data.priority, 'medium');
  assert.equal(u.data.notes, 'Ask for Sam');
  assert.equal(ok({ do: 'tasks.reschedule', match: 'plants', due: '+2' }).data.due, addDays(today, 2));
  const c = ok({ do: 'tasks.complete', match: 'loan' });
  assert.equal(c.data.done, true);
  assert.equal(ok({ do: 'tasks.list', filter: 'done' }).data.count, 1);
  bad({ do: 'tasks.complete', match: 'loan' }, 'not_found');
  assert.equal(ok({ do: 'tasks.reopen', id: c.data.id }).data.done, false);
  ok({ do: 'tasks.delete', match: 'someday' });
  assert.equal(state.tasks.length, 2);
});
test('tasks: add_many, complete_all, clear_completed', () => {
  const m = ok({ do: 'tasks.add_many', titles: ['One', 'Two', 'Three'], due: 'today' });
  assert.equal(m.data.tasks.length, 3);
  assert.equal(ok({ do: 'tasks.add_many', titles: 'Four | Five', due: 'yesterday' }).data.tasks.length, 2);
  assert.equal(ok({ do: 'tasks.complete_all', filter: 'overdue' }).data.tasks.length, 2);
  assert.ok(ok({ do: 'tasks.complete_all', filter: 'today' }).data.tasks.length >= 3);
  const before = state.tasks.length;
  const cleared = ok({ do: 'tasks.clear_completed' }).data.removed;
  assert.equal(state.tasks.length, before - cleared);
  assert.ok(cleared >= 5);
});
test('tasks: ambiguity is reported, never guessed', () => {
  ok({ do: 'tasks.add', title: 'Email Anna' });
  ok({ do: 'tasks.add', title: 'Email Ben' });
  const r = bad({ do: 'tasks.complete', match: 'email' }, 'ambiguous');
  assert.equal(r.error.candidates.length, 2);
  assert.equal(state.tasks.filter((t) => t.done).length, 0, 'nothing completed');
  ok({ do: 'tasks.complete', id: r.error.candidates[0].id });
  ok({ do: 'tasks.complete', match: 'Email Ben' });
  const none = bad({ do: 'tasks.complete', match: 'email zed' }, 'not_found');
  assert.ok(none.error.message.includes('email zed'));
});

/* ---------- nutrition ---------- */
test('food: log, list, update, repeat, known, delete, summary, goals', () => {
  const l = ok({ do: 'food.log', name: 'Oats with berries', kcal: '420', p: 18, c: 62, f: 11, meal: 'breakfast' });
  assert.equal(l.data.entry.calories, 420);
  assert.equal(l.data.day.calories, 420);
  ok({ do: 'food.log', name: 'Chicken bowl', calories: 680, protein: 48, date: 'yesterday', meal: 'supper' });
  assert.equal(state.foods.at(-1).meal, 'dinner');
  assert.equal(ok({ do: 'food.list' }).data.entries.length, 1);
  assert.equal(ok({ do: 'food.list', date: 'yesterday' }).data.calories, 680);
  assert.equal(ok({ do: 'food.update', match: 'oats', calories: 400 }).data.day.calories, 400);
  bad({ do: 'food.update', match: 'chicken', calories: 1 }, 'not_found'); // it is on yesterday, not today
  ok({ do: 'food.update', match: 'chicken', date: 'yesterday', calories: 700 });
  const rep = ok({ do: 'food.repeat', match: 'oats', meal: 'snack' });
  assert.equal(rep.data.entry.calories, 400);
  assert.equal(rep.data.day.calories, 800);
  bad({ do: 'food.repeat', match: 'lasagne' }, 'not_found');
  const known = ok({ do: 'food.known' }).data.foods;
  assert.equal(known.length, 2);
  assert.equal(known.find((f) => f.name.startsWith('Oats')).times, 2);
  bad({ do: 'food.delete', match: 'oats' }, 'ambiguous');
  ok({ do: 'food.delete', id: rep.data.entry.id });
  const s = ok({ do: 'nutrition.summary', days: 7 });
  assert.equal(s.data.days.length, 7);
  assert.equal(s.data.days_logged, 2);
  assert.equal(s.data.average.calories, 550);
  assert.equal(ok({ do: 'nutrition.set_goals', calories: 2400, protein: 170 }).data.calories, 2400);
  assert.equal(state.settings.protein, 170);
  bad({ do: 'nutrition.set_goals' }, 'missing_param');
  bad({ do: 'food.log', name: 'x', calories: 'lots' }, 'invalid_params');
});

/* ---------- weight ---------- */
test('weight: log, replace same day, units, list, summary, goal, delete', () => {
  ok({ do: 'weight.log', value: 180, date: '-10' });
  ok({ do: 'weight.log', value: 179 });
  const again = ok({ do: 'weight.log', value: 178.4 });
  assert.equal(state.weights.length, 2, 'one weigh-in per day');
  assert.equal(again.data.entry.weight, 178.4);
  assert.equal(again.data.summary.change_30_days, -1.6);
  ok({ do: 'weight.log', value: 80, unit: 'kg', date: 'yesterday' });
  assert.equal(Math.round(state.weights.at(-1).kg), 80);
  assert.equal(ok({ do: 'weight.list' }).data.entries.length, 3);
  assert.equal(ok({ do: 'weight.set_goal', value: 175 }).data.to_goal, 3.4);
  assert.equal(ok({ do: 'weight.summary' }).data.goal, 175);
  assert.equal(ok({ do: 'weight.set_unit', unit: 'kilos' }).data.unit, 'kg');
  assert.equal(ok({ do: 'weight.summary' }).data.latest, 80.9);
  ok({ do: 'weight.set_unit', unit: 'lb' });
  ok({ do: 'weight.delete', date: 'yesterday' });
  assert.equal(state.weights.length, 2);
  bad({ do: 'weight.delete', date: 'yesterday' }, 'not_found');
  bad({ do: 'weight.log', value: 180, date: 'tomorrow' }, 'invalid_params');
  bad({ do: 'weight.log' }, 'missing_param');
  ok({ do: 'weight.set_goal', value: 0 });
  assert.equal(state.settings.weightGoal, 0);
});

/* ---------- habits ---------- */
test('habits: add, check, streaks, uncheck, check_all, update, delete', () => {
  ok({ do: 'habits.add', name: 'Read 20 minutes', color: 'purple' });
  ok({ do: 'habits.add', name: 'Workout' });
  bad({ do: 'habits.add', name: 'workout' }, 'conflict');
  ok({ do: 'habits.check', match: 'read', date: 'yesterday' });
  const c = ok({ do: 'habits.check', match: 'read' });
  assert.equal(c.data.streak_days, 2);
  assert.equal(c.data.done, true);
  assert.equal(ok({ do: 'habits.list' }).data.habits.filter((h) => h.done).length, 1);
  assert.equal(ok({ do: 'habits.uncheck', match: 'read' }).data.done, false);
  assert.equal(ok({ do: 'habits.check', match: 'read', done: 'false' }).data.done, false);
  assert.equal(ok({ do: 'habits.check_all' }).data.habits.every((h) => h.done), true);
  bad({ do: 'habits.check', match: 'read', date: 'tomorrow' }, 'invalid_params');
  assert.equal(ok({ do: 'habits.update', match: 'workout', name: 'Train', colour: 'red' }).data.name, 'Train');
  ok({ do: 'habits.delete', match: 'train' });
  assert.equal(state.habits.length, 1);
});

/* ---------- finances ---------- */
test('money: expense, income, categories, list, summary, update, delete, budget', () => {
  ok({ do: 'money.set_budget', amount: 2000 });
  const e = ok({ do: 'money.expense', amount: '$42.50', category: 'groceries', note: 'Weekly shop' });
  assert.equal(e.data.transaction.amount, 42.5);
  assert.equal(e.data.transaction.category, 'Food & dining');
  assert.equal(e.data.month.budget_left, 1957.5);
  ok({ do: 'money.expense', amount: '1,450', category: 'rent' });
  assert.equal(state.money.at(-1).amount, 1450);
  assert.equal(state.money.at(-1).cat, 'housing');
  ok({ do: 'money.income', amount: 5200, category: 'paycheck', note: 'Salary' });
  ok({ do: 'money.add', type: 'spent', amount: 12, cat: 'fun', for: 'Cinema' });
  bad({ do: 'money.expense', amount: 5, category: 'spaceships' }, 'invalid_params');
  bad({ do: 'money.expense', amount: 0 }, 'invalid_params');
  const s = ok({ do: 'money.summary' }).data;
  assert.equal(s.income, 5200);
  assert.equal(s.spent, 1504.5);
  assert.equal(s.saved, 3695.5);
  assert.equal(s.spending_by_category.Housing, 1450);
  assert.equal(ok({ do: 'money.list' }).data.transactions.length, 4);
  assert.equal(ok({ do: 'money.list', type: 'income' }).data.transactions.length, 1);
  assert.equal(ok({ do: 'money.list', category: 'food' }).data.transactions.length, 1);
  assert.equal(ok({ do: 'money.update', match: 'weekly shop', amount: 48.2 }).data.transaction.amount, 48.2);
  ok({ do: 'money.delete', match: 'cinema' });
  assert.equal(state.money.length, 3);
  assert.ok(ok({ do: 'money.categories' }).data.expense.includes('Travel'));
  assert.equal(ok({ do: 'money.set_budget', amount: 0 }).data.budget, null);
});
test('accounts: add, set_balance, adjust, update, list, delete', () => {
  ok({ do: 'accounts.add', name: 'Savings', balance: 12500 });
  ok({ do: 'accounts.add', name: 'Credit card', type: 'credit', balance: 1340 });
  bad({ do: 'accounts.add', name: 'savings' }, 'conflict');
  assert.equal(ok({ do: 'accounts.list' }).data.net_worth, 11160);
  assert.equal(ok({ do: 'accounts.set_balance', match: 'savings', balance: 13000 }).data.net_worth, 11660);
  assert.equal(ok({ do: 'accounts.adjust', match: 'credit', by: -340 }).data.account.balance, 1000);
  assert.equal(ok({ do: 'accounts.update', match: 'credit', name: 'Visa' }).data.account.name, 'Visa');
  ok({ do: 'accounts.delete', match: 'visa' });
  assert.equal(ok({ do: 'networth' }).data.net_worth, 13000);
});

/* ---------- businesses ---------- */
test('business: add, income, expense, transactions, summary, corrections, notes, tasks, delete', () => {
  ok({ do: 'business.add', name: 'Northwind Studio', goal: 12000 });
  ok({ do: 'business.add', name: 'Bolt Coffee' });
  bad({ do: 'business.add', name: 'bolt coffee' }, 'conflict');
  ok({ do: 'business.income', business: 'northwind', amount: 2400, description: 'Acme invoice' });
  ok({ do: 'business.expense', biz: 'Northwind', amount: 89, label: 'Software' });
  const s = ok({ do: 'business.summary', business: 'northwind' }).data;
  assert.equal(s.net, 2311);
  assert.equal(s.goal_progress, '20%');
  assert.equal(ok({ do: 'business.transactions', business: 'northwind' }).data.transactions.length, 2);
  assert.equal(ok({ do: 'business.update_transaction', business: 'northwind', match: 'software', amount: 99 }).data.transaction.amount, 99);
  ok({ do: 'business.delete_transaction', business: 'northwind', match: 'software' });
  assert.equal(ok({ do: 'business.list' }).data.businesses.length, 2);
  ok({ do: 'business.set_notes', business: 'northwind', text: 'Line one' });
  assert.equal(ok({ do: 'business.set_notes', business: 'northwind', text: 'Line two', append: true }).data.notes, 'Line one\nLine two');
  assert.equal(ok({ do: 'business.update', business: 'bolt', goal: 5000, new_name: 'Bolt Coffee Co' }).data.monthly_goal, 5000);
  const t = ok({ do: 'tasks.add', title: 'Send proposal', area: 'northwind' });
  assert.equal(t.data.area, 'Northwind Studio');
  assert.equal(ok({ do: 'tasks.list', area: 'Northwind' }).data.count, 1);
  bad({ do: 'tasks.add', title: 'x', area: 'Nonexistent Ltd' }, 'not_found');
  bad({ do: 'business.income', business: 'zzz', amount: 5 }, 'not_found');
  ok({ do: 'business.delete', business: 'northwind' });
  assert.equal(state.txns.length, 0);
  assert.equal(state.tasks.find((x) => x.title === 'Send proposal').area, 'personal');
});

/* ---------- notes ---------- */
test('notes: add, list, get, append, update, pin, delete', () => {
  ok({ do: 'notes.add', title: 'Gift ideas', body: 'Mum: pottery class' });
  assert.equal(ok({ do: 'notes.add', body: 'Quick thought\nsecond line' }).data.title, 'Quick thought');
  bad({ do: 'notes.add' }, 'missing_param');
  assert.equal(ok({ do: 'notes.append', match: 'gift', text: 'Sam: headphones' }).data.body, 'Mum: pottery class\nSam: headphones');
  assert.equal(ok({ do: 'notes.get', match: 'gift' }).data.body.split('\n').length, 2);
  assert.equal(ok({ do: 'notes.pin', match: 'quick' }).data.pinned, true);
  assert.equal(ok({ do: 'notes.list' }).data.notes[0].title, 'Quick thought', 'pinned first');
  assert.equal(ok({ do: 'notes.list', q: 'headphones' }).data.notes.length, 1);
  assert.equal(ok({ do: 'notes.update', match: 'quick', title: 'Idea', body: 'New body', pinned: false }).data.body, 'New body');
  ok({ do: 'notes.delete', match: 'idea' });
  assert.equal(state.notes.length, 1);
});

/* ---------- clip stats ---------- */
test('clips: summary and top clips come from the last refresh', () => {
  localStorage.removeItem('lifeos:clips');
  bad({ do: 'clips.summary' }, 'not_ready');
  const at = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const m = (views, likes) => ({ views, likes, comments: 2, shares: 1, saves: 0, reach: 0, watch: 0, avgWatch: 0, completion: null, follows: 0 });
  localStorage.setItem('lifeos:clips', JSON.stringify({
    at: Date.now(),
    accounts: [{ id: 'a1', platform: 'tiktok', username: 'clipsdaily', name: '', verified: false, status: 'connected', photo: '' }, { id: 'a2', platform: 'youtube', username: 'shortsvault', name: '', verified: false, status: 'disconnected', photo: '' }],
    posts: [
      { id: 'p1', account: 'a1', platform: 'tiktok', at: at(1), url: 'https://tiktok.com/x', text: 'Big one', viaApi: true, m: m(5000, 400) },
      { id: 'p2', account: 'a1', platform: 'tiktok', at: at(2), url: '', text: 'Small one', viaApi: true, m: m(800, 30) },
      { id: 'p3', account: 'a2', platform: 'youtube', at: at(20), url: '', text: 'Older short', viaApi: true, m: m(9000, 500) },
    ],
    pipeline: { scheduled: 4, processing: 0, processed: 12, draft: 1 },
    health: [{ account: 'a1', checked: 12, ok: 4, failed: 8, lastOkAt: at(6), lastFailAt: at(1), reason: 'Its sign-in has expired or was withdrawn, so nothing can be posted or read', reconnect: true, failing: true }],
    skipped: [],
  }));
  const s = ok({ do: 'clips.summary' }).data;
  assert.equal(s.totals.views, 5800);
  assert.equal(s.totals.clips, 2);
  assert.equal(s.period_days, 7);
  assert.equal(s.channels[0].channel, 'clipsdaily');
  assert.equal(s.channels[0].best_clip_views, 5000);
  assert.deepEqual(s.needs_attention.disconnected, ['shortsvault']);
  assert.deepEqual(s.needs_attention.not_working.map((c) => [c.channel, c.needs_reconnecting, c.posts_failed]), [['clipsdaily', true, 8], ['shortsvault', true, null]]);
  assert.equal(s.channels[0].status, 'posts failing');
  assert.equal(s.posting_queue.recent_failures, 8);
  assert.equal(s.posting_queue.scheduled, 4);
  assert.equal(ok({ do: 'clips.summary', days: 0 }).data.totals.views, 14800);
  assert.equal(ok({ do: 'clips.summary', days: 28, platform: 'YouTube' }).data.totals.views, 9000);
  assert.equal(ok('clips.stats 28').data.period_days, 28);
  const t = ok({ do: 'clips.top', days: 0, limit: 2 }).data.clips;
  assert.deepEqual(t.map((c) => c.views), [9000, 5000]);
  assert.equal(t[1].channel, 'clipsdaily');
  assert.equal(ok({ do: 'clips.top' }).data.clips.length, 2);
  assert.equal(ok({ do: 'go', page: 'clips' }).data.hash, '#/clips');
  localStorage.removeItem('lifeos:clips');
});

/* ---------- overview + settings ---------- */
test('status, search, export, go, settings', () => {
  const s = ok({ do: 'status' }).data;
  assert.equal(s.date, today);
  assert.ok(Array.isArray(s.tasks.due_today));
  assert.equal(s.nutrition.goals.calories, 2400);
  assert.equal(s.habits.length, 1);
  assert.equal(s.finances.net_worth, 13000);
  assert.equal(ok('today').command, 'status');
  const f = ok({ do: 'search', q: 'gift' }).data;
  assert.equal(f.notes.length, 1);
  assert.ok(Array.isArray(ok({ do: 'export' }).data.tasks));
  assert.equal(ok({ do: 'go', page: 'businesses' }).data.hash, '#/business');
  assert.equal(ok({ do: 'settings.set', name: 'Alex', theme: 'dark', currency: 'eur' }).data.currency, 'EUR');
  assert.equal(ok({ do: 'settings.get' }).data.name, 'Alex');
  bad({ do: 'settings.set', currency: 'nope' }, 'invalid_params');
  bad({ do: 'settings.set' }, 'missing_param');
  ok({ do: 'settings.set', currency: 'USD' });
});

/* ---------- engine ---------- */
test('engine: written forms (shorthand, JSON text, name styles, aliases)', () => {
  assert.equal(ok('tasks.add title="Buy milk" due=tomorrow priority=low').data.title, 'Buy milk');
  assert.equal(ok('tasks.add Pick up dry cleaning').data.title, 'Pick up dry cleaning');
  assert.equal(ok('tasks complete buy milk').command, 'tasks.complete');
  assert.equal(ok('{"do":"tasks.add","title":"From JSON"}').data.title, 'From JSON');
  assert.equal(ok({ command: 'task.add', params: { title: 'Singular name' } }).command, 'tasks.add');
  assert.equal(ok({ do: 'tasks_add', title: 'Underscore name' }).command, 'tasks.add');
  assert.equal(ok({ do: 'tasks.done', match: 'singular' }).command, 'tasks.complete');
  assert.equal(ok("notes.add title='Quoted \\'title\\'' body=\"line\"").data.title, "Quoted 'title'");
  assert.equal(ok('weight.log 178.4').data.entry.weight, 178.4);
  bad('tasks.frobnicate x=1', 'unknown_command');
  bad('', 'unknown_command');
  bad('{"do": "tasks.add", ', 'invalid_json');
  bad({ do: 'tasks.add', title: 'x', colour: 'red' }, 'invalid_params');
  bad({ do: 'tasks.add' }, 'missing_param');
  bad({ do: 'tasks.add', title: 'x', priority: 'extreme' }, 'invalid_params');
  bad({ do: 'tasks.add', title: 'x', due: 'whenever-ish' }, 'invalid_params');
  bad({ do: 'tasks.add', title: 'x', prio: 'low', priority: 'high' }, 'invalid_params');
  assert.ok(bad({ do: 'task.ad' }, 'unknown_command').error.message.includes('Did you mean'));
});
test('engine: a list of commands is all-or-nothing', () => {
  const before = JSON.stringify(state);
  const r = run([{ do: 'tasks.add', title: 'Batch one' }, { do: 'weight.log', value: 170 }, { do: 'tasks.complete', match: 'does not exist anywhere' }]);
  assert.equal(r.ok, false);
  assert.equal(r.failed_at, 2);
  assert.equal(r.results.length, 3);
  assert.equal(r.results[0].rolled_back, true);
  assert.equal(JSON.stringify(state), before, 'state restored exactly');
  const good = ok([{ do: 'tasks.add', title: 'Batch A' }, { do: 'tasks.add', title: 'Batch B' }]);
  assert.equal(good.results.length, 2);
  bad([{ do: 'tasks.add', title: 'x' }, { do: 'undo' }], 'invalid_params');
});
test('engine: undo steps back through changes, and reads are not undoable', () => {
  const n = state.tasks.length;
  ok({ do: 'tasks.add', title: 'Undo me 1' });
  ok({ do: 'tasks.add', title: 'Undo me 2' });
  assert.equal(ok({ do: 'status' }).undoable, undefined);
  assert.ok(ok('undo').message.includes('Undo me 2'));
  assert.equal(state.tasks.length, n + 1);
  ok('undo');
  assert.equal(state.tasks.length, n);
  reset();
  bad('undo', 'nothing_to_undo');
});
test('engine: help and the activity log', () => {
  const h = ok('help').data;
  assert.equal(h.groups.reduce((a, g) => a + g.commands.length, 0), COMMANDS.size);
  const one = ok('help tasks.add').data;
  assert.equal(one.command, 'tasks.add');
  assert.ok(one.parameters.find((p) => p.name === 'title').required);
  assert.equal(ok({ do: 'help', command: 'Tasks' }).data.group, 'Tasks');
  const a = ok({ do: 'activity', limit: 5 }).data.activity;
  assert.equal(a.length, 5);
  assert.ok(activity().length <= 150);
});
test('engine: link commands need the switch, the key, and are safe to retry', () => {
  reset();
  assert.equal(runLink('do=tasks.add&title=Nope').result.error.code, 'links_off');
  const key = setAccess({ links: true }).key;
  assert.equal(key.length, 15);
  assert.equal(access().links, true);
  assert.equal(runLink('do=tasks.add&title=Nope').result.error.code, 'wrong_key');
  assert.equal(runLink('key=wrong&do=tasks.add&title=Nope').result.error.code, 'wrong_key');
  assert.equal(state.tasks.length, 0, 'nothing ran without the key');
  const r = runLink(`key=${key}&do=tasks.add&title=Call+the+bank&due=tomorrow&priority=high&then=tasks&rid=abc1`);
  assert.equal(r.result.ok, true);
  assert.equal(r.then, 'tasks');
  assert.equal(state.tasks[0].title, 'Call the bank');
  assert.equal(state.tasks[0].prio, 3);
  const again = runLink(`key=${key}&do=tasks.add&title=Call+the+bank&rid=abc1`);
  assert.equal(again.result.duplicate, true);
  assert.equal(state.tasks.length, 1, 'a repeated rid does nothing');
  const batch = runLink(`key=${key}&cmd=${encodeURIComponent(JSON.stringify([{ do: 'food.log', name: 'Eggs', calories: 210 }, { do: 'weight.log', value: 177 }]))}`);
  assert.equal(batch.result.ok, true);
  assert.equal(state.foods.length + state.weights.length, 2);
  assert.equal(runLink(`key=${key}&do=food.log&name=Caf%C3%A9%20latte&kcal=150`).result.data.entry.name, 'Café latte');
  setAccess({ links: false });
  assert.equal(runLink(`key=${key}&do=status`).result.error.code, 'links_off');
});
test('engine: every command ran at least once, and the guide documents them all', () => {
  for (const c of ['help', 'undo', 'activity', 'export', 'go', 'search', 'status']) used.add(c);
  const missed = [...COMMANDS.keys()].filter((c) => !used.has(c));
  assert.deepEqual(missed, [], 'commands with no test');
  const g = guide({ base: 'https://example.test/app/', key: 'k123' });
  for (const name of COMMANDS.keys()) assert.ok(g.includes(`\`${name}\``), `guide is missing ${name}`);
  assert.ok(g.includes('https://example.test/app/#/agent?key=k123&do=tasks.add'));
  for (const grp of spec().groups) for (const c of grp.commands) {
    assert.ok(c.summary.length > 10, `${c.command} needs a summary`);
    for (const p of c.parameters) assert.ok(p.description, `${c.command}.${p.name} needs a description`);
    if (c.example) {
      reset();
      // Examples in the guide must at least pass validation (they may fail later with not_found on an empty app).
      const r = run(c.example);
      assert.ok(r.ok || ['not_found'].includes(r.error.code), `example for ${c.command} is invalid: ${r.error?.message}`);
    }
  }
});

flush();
console.log(`${passed} passed, ${failures.length} failed, ${COMMANDS.size} commands`);
if (failures.length) { console.log('\n' + failures.map((f) => `FAIL ${f}`).join('\n\n')); process.exit(1); }
