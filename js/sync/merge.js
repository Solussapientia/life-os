// How two copies of Life OS data become one. Pure functions, no browser APIs, so they are tested under Node.
//
// The data is treated as a flat set of "cells", one per thing that can change on its own:
//   tasks/<id>, foods/<id>, notes/<id> … one whole item each
//   settings/<key>, profile/<key>         one preference each
//   habitLog/<date>/<habitId>             one check mark each
// Every cell remembers when it last changed. A deleted cell leaves a tombstone with the time it was
// deleted. Merging keeps, for every cell, whichever side changed it most recently.

export const LISTS = ['tasks', 'foods', 'weights', 'habits', 'businesses', 'txns', 'notes', 'money', 'accounts'];
/** Preferences that belong to one device and are never synced. */
export const LOCAL_ONLY = new Set(['settings/theme', 'settings/collapsed']);

/** State -> Map of cell path -> JSON text of its value. */
export function flatten(state) {
  const out = new Map();
  for (const k of LISTS) for (const item of state[k] || []) if (item && item.id != null) out.set(`${k}/${item.id}`, JSON.stringify(item));
  for (const [k, v] of Object.entries(state.settings || {})) if (!LOCAL_ONLY.has(`settings/${k}`)) out.set(`settings/${k}`, JSON.stringify(v));
  for (const [k, v] of Object.entries(state.profile || {})) out.set(`profile/${k}`, JSON.stringify(v));
  for (const [date, log] of Object.entries(state.habitLog || {})) for (const [habit, on] of Object.entries(log || {})) if (on) out.set(`habitLog/${date}/${habit}`, 'true');
  if (state.onboarded) out.set('onboarded', 'true');
  return out;
}

export const emptyStamps = () => ({ t: {}, dead: {} });

/** Note what changed between two flattened states, at time `now`. Returns true if anything did. */
export function stamp(stamps, before, after, now) {
  let changed = false;
  for (const [path, value] of after) {
    if (before.get(path) === value) continue;
    stamps.t[path] = now;
    delete stamps.dead[path];
    changed = true;
  }
  for (const path of before.keys()) {
    if (after.has(path)) continue;
    delete stamps.t[path];
    stamps.dead[path] = now;
    changed = true;
  }
  return changed;
}

/** The document that is encrypted and uploaded: { cells: { path: [time, json] }, dead: { path: time } }. */
export function toDoc(flat, stamps) {
  const cells = {};
  for (const [path, value] of flat) cells[path] = [stamps.t[path] || 1, value];
  const dead = {};
  for (const [path, t] of Object.entries(stamps.dead)) if (!(path in cells)) dead[path] = t;
  return { v: 1, cells, dead };
}
export const emptyDoc = () => ({ v: 1, cells: {}, dead: {} });

const newer = (x, y) => (y[0] > x[0] || (y[0] === x[0] && y[1] > x[1]) ? y : x);
const holds = (doc, path, cell, dead) => {
  const mine = doc.cells[path];
  if (cell) return !!mine && mine[0] === cell[0] && mine[1] === cell[1];
  return !mine && (doc.dead[path] || 0) === dead;
};

/**
 * Merge two documents. Neither input is changed.
 * Returns { doc, aBehind, bBehind }: whether each side is missing something the merged result has.
 */
export function merge(a, b) {
  const doc = emptyDoc();
  let aBehind = false, bBehind = false;
  const paths = new Set([...Object.keys(a.cells), ...Object.keys(a.dead), ...Object.keys(b.cells), ...Object.keys(b.dead)]);
  for (const path of paths) {
    const ca = a.cells[path], cb = b.cells[path];
    const live = ca && cb ? newer(ca, cb) : ca || cb;
    const dead = Math.max(a.dead[path] || 0, b.dead[path] || 0);
    // A delete wins a tie, so a removed item never flickers back.
    const keep = live && live[0] > dead ? live : null;
    if (keep) doc.cells[path] = keep; else doc.dead[path] = dead;
    if (!holds(a, path, keep, dead)) aBehind = true;
    if (!holds(b, path, keep, dead)) bBehind = true;
  }
  return { doc, aBehind, bBehind };
}

const byId = (x, y) => (String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0);

/**
 * Turn a merged document back into app state.
 * `local` supplies the device-only preferences; `fresh` is an empty state with defaults.
 */
export function rebuild(doc, local, fresh) {
  const next = { ...fresh, v: local.v ?? fresh.v, onboarded: !!local.onboarded, settings: { ...fresh.settings, ...local.settings }, profile: { ...fresh.profile, ...local.profile }, habitLog: {} };
  for (const k of LISTS) next[k] = [];
  for (const [path, [, json]] of Object.entries(doc.cells)) {
    const [head, a, b] = path.split('/');
    let value;
    try { value = JSON.parse(json); } catch { continue; }
    if (LISTS.includes(head)) { if (value && typeof value === 'object') next[head].push(value); }
    else if (head === 'settings') { if (!LOCAL_ONLY.has(path)) next.settings[a] = value; }
    else if (head === 'profile') next.profile[a] = value;
    else if (head === 'habitLog') (next.habitLog[a] ||= {})[b] = true;
    else if (head === 'onboarded') next.onboarded = true;
  }
  // Ids start with their creation time, so sorting by id gives every device the same order.
  for (const k of LISTS) next[k].sort(byId);
  // One weigh-in per day: if two devices each logged one, keep the later.
  const perDay = new Map();
  for (const w of next.weights) {
    const other = perDay.get(w.date);
    const t = (x) => doc.cells[`weights/${x.id}`]?.[0] || 0;
    if (!other || t(w) > t(other) || (t(w) === t(other) && byId(w, other) > 0)) perDay.set(w.date, w);
  }
  next.weights = next.weights.filter((w) => perDay.get(w.date) === w);
  return next;
}

/** Stamps that match a merged document, for the device that just adopted it. */
export function stampsOf(doc) {
  const stamps = { t: {}, dead: { ...doc.dead } };
  for (const [path, [t]] of Object.entries(doc.cells)) stamps.t[path] = t;
  return stamps;
}
