// Tests for sync: merging, encryption, and whole devices talking through a stand-in server.
// node tools/test-sync.mjs
import './agent-env.mjs';
import assert from 'node:assert/strict';

const { freshState } = await import('../js/store.js');
const { flatten, merge, toDoc, emptyDoc, emptyStamps, stamp, rebuild } = await import('../js/sync/merge.js');
const { newCode, cleanCode, validCode, formatCode, deriveKeys, seal, open } = await import('../js/sync/crypto.js');
const { Replica, syncRound, SyncError } = await import('../js/sync/replica.js');

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; }
  catch (e) { failures.push(`${name}\n    ${String(e.stack || e.message).split('\n').slice(0, 7).join('\n    ')}`); }
}

/* ---------- a stand-in for the server, with the same rules ---------- */
class Server {
  constructor() { this.docs = new Map(); this.beforePut = null; }
  net(id) {
    return {
      get: async (have) => {
        const d = this.docs.get(id);
        if (!d) return { status: 404 };
        if (d.version === have) return { status: 204, version: d.version };
        return { status: 200, version: d.version, body: d.body };
      },
      put: async (base, body) => {
        if (this.beforePut) { const f = this.beforePut; this.beforePut = null; await f(); }
        const d = this.docs.get(id);
        if (!d) { if (base !== 0) return { status: 404 }; this.docs.set(id, { version: 1, body }); return { status: 200, version: 1 }; }
        if (d.version !== base) return { status: 412, version: d.version };
        d.version++; d.body = body;
        return { status: 200, version: d.version };
      },
    };
  }
}

const clock = { t: 1_800_000_000_000 };
let idSeq = 0;
const nid = () => `${(clock.t + idSeq++).toString(36)}x`;

class Device {
  constructor(server, keys) {
    this.state = freshState();
    this.stamps = emptyStamps();
    this.cfg = { version: 0, dirty: false };
    this.keys = keys;
    this.net = server.net(keys.id);
    this.replica = new Replica({
      getState: () => this.state,
      adopt: (next) => { this.state = JSON.parse(JSON.stringify(next)); },
      fresh: freshState,
      loadStamps: () => JSON.parse(JSON.stringify(this.stamps)),
      saveStamps: (s) => { this.stamps = JSON.parse(JSON.stringify(s)); },
      setDirty: (d) => { this.cfg.dirty = d; },
      now: () => clock.t,
    });
    this.dev = { replica: this.replica, version: () => this.cfg.version, setVersion: (v) => { this.cfg.version = v; }, isDirty: () => this.cfg.dirty, setDirty: (d) => { this.cfg.dirty = d; } };
  }
  edit(fn) { clock.t += 1000; fn(this.state); this.replica.commit('local'); }
  sync(opts) { return syncRound(this.dev, this.net, this.keys.key, opts); }
  start() { this.replica.begin(2); this.cfg.dirty = true; return this.sync(); }
  joinReplace() { this.state = freshState(); this.replica.begin(1); this.stamps = emptyStamps(); this.replica.prev = flatten(this.state); return this.sync({ mustExist: true }); }
  joinMerge() { this.replica.begin(1); this.cfg.dirty = true; return this.sync({ mustExist: true }); }
  view() { return Object.fromEntries([...flatten(this.state)].sort()); }
}
const task = (title, extra = {}) => ({ id: nid(), title, due: '', area: 'personal', prio: 0, notes: '', done: false, doneAt: null, createdAt: clock.t, ...extra });
const same = (a, b, msg) => assert.deepEqual(a.view(), b.view(), msg);
async function settle(...devices) { for (let i = 0; i < 3; i++) for (const d of devices) await d.sync(); }

const keys = await deriveKeys(newCode());

/* ---------- merge ---------- */
await test('merge: the newer side wins each cell, and ties are settled the same way on both sides', () => {
  const a = { v: 1, cells: { x: [5, '"a"'], y: [9, '"a"'], z: [3, '"m"'] }, dead: {} };
  const b = { v: 1, cells: { x: [7, '"b"'], y: [2, '"b"'], z: [3, '"n"'] }, dead: {} };
  const ab = merge(a, b), ba = merge(b, a);
  assert.deepEqual(ab.doc, ba.doc);
  assert.deepEqual(ab.doc.cells, { x: [7, '"b"'], y: [9, '"a"'], z: [3, '"n"'] });
  assert.equal(ab.aBehind, true);
  assert.equal(ab.bBehind, true);
  const again = merge(ab.doc, ab.doc);
  assert.equal(again.aBehind || again.bBehind, false, 'merging a result with itself changes nothing');
});
await test('merge: deletes travel, win ties, and lose to a later edit', () => {
  const live = { v: 1, cells: { x: [5, '1'] }, dead: {} };
  assert.deepEqual(merge(live, { v: 1, cells: {}, dead: { x: 8 } }).doc, { v: 1, cells: {}, dead: { x: 8 } });
  assert.deepEqual(merge(live, { v: 1, cells: {}, dead: { x: 5 } }).doc.dead, { x: 5 });
  assert.deepEqual(merge(live, { v: 1, cells: {}, dead: { x: 4 } }).doc.cells, { x: [5, '1'] });
  const m = merge(live, emptyDoc());
  assert.equal(m.aBehind, false);
  assert.equal(m.bBehind, true);
});
await test('merge: stamping records adds, edits and removals', () => {
  const s = emptyStamps();
  const before = new Map([['a', '1'], ['b', '2']]);
  const after = new Map([['a', '1'], ['b', '3'], ['c', '4']]);
  assert.equal(stamp(s, before, after, 100), true);
  assert.deepEqual(s, { t: { b: 100, c: 100 }, dead: {} });
  assert.equal(stamp(s, after, new Map([['a', '1']]), 200), true);
  assert.deepEqual(s, { t: {}, dead: { b: 200, c: 200 } });
  assert.equal(stamp(s, before, before, 300), false);
});
await test('merge: state survives a round trip, and device-only preferences stay put', () => {
  const s = freshState();
  s.tasks.push(task('One'), task('Two'));
  s.habitLog['2026-12-01'] = { h1: true };
  s.settings.theme = 'light'; s.settings.calGoal = 2400; s.profile.name = 'Alex'; s.onboarded = true;
  const doc = toDoc(flatten(s), emptyStamps());
  assert.ok(!('settings/theme' in doc.cells) && !('settings/collapsed' in doc.cells));
  const local = freshState(); local.settings.theme = 'dark';
  const back = rebuild(doc, local, freshState());
  assert.equal(back.settings.theme, 'dark', 'keeps this device\'s theme');
  assert.equal(back.settings.calGoal, 2400);
  assert.equal(back.profile.name, 'Alex');
  assert.equal(back.onboarded, true);
  assert.deepEqual(back.tasks, s.tasks);
  assert.deepEqual(back.habitLog, s.habitLog);
});

/* ---------- codes + encryption ---------- */
await test('codes: random, well formed, forgiving to type', () => {
  const a = newCode(), b = newCode();
  assert.notEqual(a, b);
  assert.equal(a.length, 20);
  assert.ok(validCode(a) && validCode(formatCode(a)) && validCode(formatCode(a).toUpperCase() + ' '));
  assert.equal(cleanCode(formatCode(a)), a);
  assert.match(formatCode(a), /^[a-z2-9]{5}(-[a-z2-9]{5}){3}$/);
  assert.equal(validCode('abc'), false);
  assert.equal(validCode('0'.repeat(20)), false);
});
await test('encryption: round trip, different every time, and useless without the code', async () => {
  const code = newCode();
  const k1 = await deriveKeys(code), k1b = await deriveKeys(formatCode(code).toUpperCase()), k2 = await deriveKeys(newCode());
  assert.equal(k1.id, k1b.id);
  assert.equal(k1.token, k1b.token);
  assert.notEqual(k1.id, k2.id);
  assert.notEqual(k1.id, k1.token.slice(0, 32));
  assert.equal(k1.id.length, 32);
  assert.equal(k1.token.length, 64);
  const doc = { cells: { 'notes/1': [5, JSON.stringify({ title: 'Secret plan', body: 'ü 日本語 '.repeat(200) })] }, dead: {} };
  const s1 = await seal(k1.key, doc), s2 = await seal(k1.key, doc);
  assert.notEqual(s1, s2, 'a fresh nonce each time');
  assert.ok(!s1.includes('Secret') && !atob(s1).includes('Secret'));
  assert.deepEqual(await open(k1b.key, s1), doc);
  await assert.rejects(open(k2.key, s1), /could not be unlocked/);
  assert.ok(s1.length < JSON.stringify(doc).length, 'compressed');
});

/* ---------- devices ---------- */
await test('devices: start on one, join on another, then changes flow both ways', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  A.edit((s) => { s.tasks.push(task('From A')); s.settings.calGoal = 2500; s.profile.name = 'Alex'; });
  assert.deepEqual(await A.start(), { pulled: false, pushed: true });
  assert.deepEqual(await B.joinReplace(), { pulled: true, pushed: false });
  same(A, B);
  assert.equal(B.state.profile.name, 'Alex');
  A.edit((s) => s.foods.push({ id: nid(), date: '2026-12-01', meal: 'lunch', name: 'Bowl', kcal: 700, p: 40, c: 80, f: 20 }));
  B.edit((s) => s.tasks.push(task('From B')));
  await settle(A, B);
  same(A, B);
  assert.equal(A.state.tasks.length, 2);
  assert.equal(B.state.foods.length, 1);
  assert.deepEqual(await A.sync(), { pulled: false, pushed: false }, 'a quiet round sends nothing');
  assert.equal(A.cfg.dirty, false);
});
await test('devices: the same item edited on both sides keeps the later edit, everywhere', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  A.edit((s) => s.tasks.push(task('Shared')));
  await A.start(); await B.joinReplace();
  A.edit((s) => { s.tasks[0].title = 'Edited on A'; });
  B.edit((s) => { s.tasks[0].done = true; s.tasks[0].doneAt = clock.t; });
  await settle(A, B);
  same(A, B);
  assert.equal(A.state.tasks[0].done, true, 'B edited last');
  assert.equal(A.state.tasks[0].title, 'Shared');
});
await test('devices: deleting, and editing after a delete', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  A.edit((s) => s.tasks.push(task('Keep'), task('Remove'), task('Comes back')));
  await A.start(); await B.joinReplace();
  A.edit((s) => { s.tasks = s.tasks.filter((t) => t.title !== 'Remove'); });
  B.edit((s) => { s.tasks.find((t) => t.title === 'Remove').notes = 'edited before the delete arrived'; });
  A.edit((s) => { s.tasks = s.tasks.filter((t) => t.title !== 'Comes back'); });
  B.edit((s) => { s.tasks.find((t) => t.title === 'Comes back').prio = 3; });
  await settle(A, B);
  same(A, B);
  assert.deepEqual(A.state.tasks.map((t) => t.title).sort(), ['Comes back', 'Keep', 'Remove'], 'edits made after a delete win');
  A.edit((s) => { s.tasks = s.tasks.filter((t) => t.title === 'Keep'); });
  await settle(A, B);
  assert.deepEqual(B.state.tasks.map((t) => t.title), ['Keep']);
  same(A, B);
});
await test('devices: habit check marks and separate settings merge independently', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  A.edit((s) => { s.habits.push({ id: 'h1', name: 'Read', color: '#fff', createdAt: 1 }, { id: 'h2', name: 'Train', color: '#fff', createdAt: 2 }); });
  await A.start(); await B.joinReplace();
  A.edit((s) => { (s.habitLog['2026-12-01'] ||= {}).h1 = true; s.settings.calGoal = 2000; s.settings.theme = 'light'; });
  B.edit((s) => { (s.habitLog['2026-12-01'] ||= {}).h2 = true; s.settings.budget = 3000; s.settings.theme = 'dark'; });
  await settle(A, B);
  same(A, B);
  assert.deepEqual(A.state.habitLog['2026-12-01'], { h1: true, h2: true });
  assert.equal(B.state.settings.calGoal, 2000);
  assert.equal(A.state.settings.budget, 3000);
  assert.equal(A.state.settings.theme, 'light', 'theme is per device');
  assert.equal(B.state.settings.theme, 'dark');
  B.edit((s) => { delete s.habitLog['2026-12-01'].h1; });
  await settle(A, B);
  assert.deepEqual(A.state.habitLog['2026-12-01'], { h2: true });
});
await test('devices: joining with data of its own combines both, and the synced settings win', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  A.edit((s) => { s.tasks.push(task('A task')); s.settings.calGoal = 2600; s.profile.name = 'Alex'; });
  await A.start();
  B.edit((s) => { s.tasks.push(task('B task')); s.notes.push({ id: nid(), title: 'B note', body: '', pinned: false, updatedAt: 1 }); s.settings.calGoal = 1800; });
  const r = await B.joinMerge();
  assert.equal(r.pulled && r.pushed, true);
  await settle(A, B);
  same(A, B);
  assert.deepEqual(A.state.tasks.map((t) => t.title).sort(), ['A task', 'B task']);
  assert.equal(A.state.notes.length, 1);
  assert.equal(B.state.settings.calGoal, 2600);
  assert.equal(B.state.profile.name, 'Alex');
});
await test('devices: two weigh-ins on one day settle to one, the later', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  await A.start(); await B.joinReplace();
  A.edit((s) => s.weights.push({ id: nid(), date: '2026-12-01', kg: 81 }));
  B.edit((s) => s.weights.push({ id: nid(), date: '2026-12-01', kg: 80.5 }));
  await settle(A, B);
  same(A, B);
  assert.equal(A.state.weights.length, 1);
  assert.equal(A.state.weights[0].kg, 80.5);
});
await test('devices: saving at the same moment is retried, not lost', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  await A.start(); await B.joinReplace();
  A.edit((s) => s.tasks.push(task('A racing')));
  B.edit((s) => s.tasks.push(task('B racing')));
  server.beforePut = () => B.sync(); // B slips its save in just before A's lands
  const r = await A.sync();
  assert.equal(r.pushed, true);
  assert.equal(r.pulled, true);
  await settle(A, B);
  same(A, B);
  assert.equal(A.state.tasks.length, 2);
});
await test('devices: replacing everything at once (undo, import) spreads too', async () => {
  const server = new Server();
  const A = new Device(server, keys), B = new Device(server, keys);
  A.edit((s) => s.tasks.push(task('Old one'), task('Old two')));
  await A.start(); await B.joinReplace();
  const snapshot = JSON.parse(JSON.stringify(A.state));
  A.edit((s) => { s.tasks.push(task('Mistake')); s.tasks[0].title = 'Changed by mistake'; });
  await settle(A, B);
  assert.equal(B.state.tasks.length, 3);
  A.edit(() => { A.state = snapshot; }); // what "undo" does: put a whole earlier copy back
  await settle(A, B);
  same(A, B);
  assert.deepEqual(B.state.tasks.map((t) => t.title), ['Old one', 'Old two']);
});
await test('devices: a wrong code finds nothing, and a deleted cloud copy is noticed', async () => {
  const server = new Server();
  const A = new Device(server, keys);
  await assert.rejects(A.joinMerge(), (e) => e instanceof SyncError && e.code === 'no_such_code');
  await A.start();
  server.docs.clear();
  A.edit((s) => s.tasks.push(task('After delete')));
  await assert.rejects(A.sync(), (e) => e.code === 'gone');
  const other = new Device(server, await deriveKeys(newCode()));
  await assert.rejects(other.joinReplace(), (e) => e.code === 'no_such_code');
});
await test('devices: three devices doing random things in random order always end up identical', async () => {
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let run = 0; run < 12; run++) {
    const server = new Server();
    const devs = [new Device(server, keys), new Device(server, keys), new Device(server, keys)];
    devs[0].edit((s) => { s.habits.push({ id: 'h1', name: 'Read', color: '#fff', createdAt: 1 }); s.tasks.push(task('Seed')); });
    await devs[0].start(); await devs[1].joinReplace(); await devs[2].joinReplace();
    for (let step = 0; step < 60; step++) {
      const d = devs[rnd(3)];
      const op = rnd(9);
      if (op === 0) d.edit((s) => s.tasks.push(task(`T${run}-${step}`)));
      else if (op === 1 && d.state.tasks.length) d.edit((s) => { const t = s.tasks[rnd(s.tasks.length)]; t.done = !t.done; });
      else if (op === 2 && d.state.tasks.length) d.edit((s) => { s.tasks.splice(rnd(s.tasks.length), 1); });
      else if (op === 3) d.edit((s) => { const day = `2026-12-0${1 + rnd(5)}`; const log = (s.habitLog[day] ||= {}); if (log.h1) delete log.h1; else log.h1 = true; });
      else if (op === 4) d.edit((s) => { s.settings.calGoal = 1800 + rnd(10) * 100; });
      else if (op === 5) d.edit((s) => s.weights.push({ id: nid(), date: `2026-12-0${1 + rnd(3)}`, kg: 70 + rnd(20) }));
      else if (op === 6 && d.state.tasks.length) d.edit((s) => { s.tasks[rnd(s.tasks.length)].title += '!'; });
      else await d.sync();
    }
    await settle(...devs);
    same(devs[0], devs[1], `run ${run}: devices 0 and 1 differ`);
    same(devs[1], devs[2], `run ${run}: devices 1 and 2 differ`);
    for (const d of devs) assert.equal(d.cfg.dirty, false, `run ${run}: nothing left to send`);
    const days = devs[0].state.weights.map((w) => w.date);
    assert.equal(new Set(days).size, days.length, `run ${run}: one weigh-in per day`);
  }
});

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log('\n' + failures.map((f) => `FAIL ${f}`).join('\n\n')); process.exit(1); }
