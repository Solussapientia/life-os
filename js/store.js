// State, persistence and the selectors every view shares.
// Everything lives in localStorage on this device; nothing is sent anywhere.
import { toast } from './ui.js';

const KEY = 'lifeos:v1';

// Pounds where they are the norm, kilograms everywhere else.
const defaultUnit = () => (/-(US|LR|MM)\b/i.test(navigator.language || '') ? 'lb' : 'kg');

const fresh = () => ({
  v: 1,
  onboarded: false,
  profile: { name: '' },
  settings: { theme: 'system', collapsed: false, currency: 'USD', calGoal: 2200, protein: 150, carbs: 230, fat: 70, weightUnit: defaultUnit(), weightGoal: 0, budget: 0 },
  tasks: [],      // { id, title, due, area, prio, notes, done, doneAt, createdAt }
  foods: [],      // { id, date, meal, name, kcal, p, c, f }
  weights: [],    // { id, date, kg }  one entry per day; kept in kg, shown in the chosen unit
  habits: [],     // { id, name, color, createdAt }
  habitLog: {},   // { 'YYYY-MM-DD': { habitId: true } }
  businesses: [], // { id, name, color, goal, notes }
  txns: [],       // { id, biz, type: 'in' | 'out', amount, label, date }
  notes: [],      // { id, title, body, pinned, updatedAt }
  money: [],      // personal finances: { id, type: 'in' | 'out', amount, cat, label, date }
  accounts: [],   // { id, name, kind: 'asset' | 'debt', balance }
});

function normalise(raw) {
  const f = fresh();
  const s = { ...f, ...raw };
  s.profile = { ...f.profile, ...raw.profile };
  s.settings = { ...f.settings, ...raw.settings };
  for (const k of ['tasks', 'foods', 'weights', 'habits', 'businesses', 'txns', 'notes', 'money', 'accounts']) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.habitLog || typeof s.habitLog !== 'object') s.habitLog = {};
  delete s.water; delete s.settings.water; // water tracking was removed
  return s;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalise(JSON.parse(raw));
  } catch {}
  return fresh();
}

export const state = load();

// Only write when something changed here, so an idle tab never overwrites
// newer data saved by another tab (for example one an AI agent is driving).
let saveTimer, dirty = false;
export function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
}
const save = () => { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 180); };

const subs = new Set();
export const on = (fn) => subs.add(fn);

// Told about every change to the data before it is drawn: fn('local') when this tab
// changed it, fn('adopted') when it was replaced by another tab or by sync.
const commitHooks = new Set();
export const onCommit = (fn) => commitHooks.add(fn);
const committed = (kind) => { for (const fn of commitHooks) { try { fn(kind); } catch (e) { console.error(e); } } };
export const freshState = () => fresh();
let emitTimer;
export function emit() { clearTimeout(emitTimer); subs.forEach((fn) => fn()); }

/** Change state. `delay` holds the re-render back so an in-place animation can finish first. */
export function update(fn, delay = 0) {
  fn(state);
  committed('local');
  save();
  clearTimeout(emitTimer);
  if (delay) emitTimer = setTimeout(emit, delay);
  else emit();
}

function adopt(next) {
  const s = next ? normalise(next) : fresh();
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, s);
}

export function replaceState(next) {
  adopt(next);
  committed('local');
  dirty = true;
  flush();
  emit();
}

/** Take data that arrived from sync. It is saved and drawn, but not treated as a new local edit. */
export function applySynced(next) {
  adopt(next);
  committed('adopted');
  dirty = true;
  flush();
  emit();
}

// Another tab saved: take its data and redraw, so every open tab shows the same thing.
if (typeof addEventListener === 'function') {
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    try { adopt(e.newValue ? JSON.parse(e.newValue) : null); } catch { return; }
    committed('adopted');
    dirty = false;
    clearTimeout(saveTimer);
    emit();
  });
}

export function removeWithUndo(listName, item, label) {
  const i = state[listName].indexOf(item);
  if (i < 0) return;
  update((s) => s[listName].splice(i, 1));
  toast(label, { action: 'Undo', onAction: () => update((s) => s[listName].splice(Math.min(i, s[listName].length), 0, item)) });
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- dates ---------- */
const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); };
export const lastDays = (n, end = dateKey()) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

const fmtShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export function fmtDay(k) {
  const today = dateKey();
  if (k === today) return 'Today';
  if (k === addDays(today, 1)) return 'Tomorrow';
  if (k === addDays(today, -1)) return 'Yesterday';
  return fmtShort.format(parseKey(k));
}
export const weekdayLetter = (k) => 'SMTWTFS'[parseKey(k).getDay()];
export const weekdayShort = (k) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][parseKey(k).getDay()];

/* ---------- formatting ---------- */
export const num = (n) => Math.round(n).toLocaleString();
let moneyFmt, moneyCur;
export function money(n) {
  const cur = state.settings.currency || 'USD';
  if (cur !== moneyCur) {
    moneyCur = cur;
    try { moneyFmt = new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: 0 }); }
    catch { moneyFmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }); }
  }
  return moneyFmt.format(Math.round(n));
}

/** Like money(), but keeps the cents when there are any. */
export function moneyExact(n) {
  if (Number.isInteger(n)) return money(n);
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: state.settings.currency || 'USD' }).format(n); }
  catch { return n.toFixed(2); }
}

/* ---------- weight ---------- */
const LB = 2.2046226218;
export const unit = () => (state.settings.weightUnit === 'kg' ? 'kg' : 'lb');
export const fromKg = (kg) => (unit() === 'kg' ? kg : kg * LB);
export const toKg = (v) => (unit() === 'kg' ? v : v / LB);
export const fmtWeight = (kg) => fromKg(kg).toFixed(1);
/** All weigh-ins, oldest first. */
export const weighIns = () => [...state.weights].sort((a, b) => a.date.localeCompare(b.date));

/* ---------- selectors ---------- */
export const PRIORITY = ['None', 'Low', 'Medium', 'High'];

export const doneOn = (t, day) => t.done && t.doneAt && dateKey(new Date(t.doneAt)) === day;
const urgency = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || b.prio - a.prio || a.createdAt - b.createdAt;
export const sortTasks = (list) => [...list].sort(urgency);
/** Open tasks due today or earlier. */
export const dueTasks = (day = dateKey()) => sortTasks(state.tasks.filter((t) => !t.done && t.due && t.due <= day));

export function nutrition(day = dateKey()) {
  const out = { kcal: 0, p: 0, c: 0, f: 0, items: [] };
  for (const x of state.foods) {
    if (x.date !== day) continue;
    out.kcal += x.kcal; out.p += x.p || 0; out.c += x.c || 0; out.f += x.f || 0;
    out.items.push(x);
  }
  return out;
}

export const habitDone = (id, day = dateKey()) => !!state.habitLog[day]?.[id];
export const habitsDoneCount = (day = dateKey()) => state.habits.filter((h) => habitDone(h.id, day)).length;
export function streak(id) {
  let day = dateKey();
  if (!habitDone(id, day)) day = addDays(day, -1); // today still counts as "in progress"
  let n = 0;
  while (habitDone(id, day)) { n++; day = addDays(day, -1); }
  return n;
}

export function areaInfo(id) {
  const b = state.businesses.find((x) => x.id === id);
  return b ? { label: b.name, color: b.color } : { label: 'Personal', color: 'var(--violet)' };
}

/** Income, spend and net for one business (or all when `biz` is null) in a month. */
export function totals(biz = null, month = monthKey()) {
  let inc = 0, out = 0;
  for (const t of state.txns) {
    if ((biz && t.biz !== biz) || !t.date.startsWith(month)) continue;
    if (t.type === 'in') inc += t.amount; else out += t.amount;
  }
  return { inc, out, net: inc - out };
}
