// One device's side of sync, written against small adapters (`io` for storage, `net` for the
// server) so the same code runs in the app and in the Node tests.
import { flatten, stamp, toDoc, merge, rebuild, stampsOf, emptyStamps } from './merge.js';
import { seal, open } from './crypto.js';

export class SyncError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** Largest upload accepted. The server stores one text value of at most 2 MB. */
export const MAX_BODY = 1_800_000;

export class Replica {
  /**
   * io: { getState(), adopt(nextState), fresh(), loadStamps(), saveStamps(stamps), setDirty(bool), now() }
   */
  constructor(io) {
    this.io = io;
    this.prev = flatten(io.getState());
    this.changes = 0;
    this.last = 0;
  }

  /** A timestamp that never goes backwards on this device, even if the clock does. */
  tick() { this.last = Math.max(this.io.now(), this.last + 1); return this.last; }

  /** Call after every change to the state: 'local' for an edit made here, 'adopted' for data that arrived. */
  commit(kind) {
    const flat = flatten(this.io.getState());
    let changed = false;
    if (kind === 'local') {
      const stamps = this.io.loadStamps();
      changed = stamp(stamps, this.prev, flat, this.tick());
      if (changed) { this.io.saveStamps(stamps); this.changes++; this.io.setDirty(true); }
    }
    this.prev = flat;
    return changed;
  }

  localDoc() { return toDoc(flatten(this.io.getState()), this.io.loadStamps()); }

  /** Take a merged document as this device's data. */
  apply(doc) {
    const stamps = stampsOf(doc);
    this.io.adopt(rebuild(doc, this.io.getState(), this.io.fresh()));
    const flat = flatten(this.io.getState());
    this.prev = flat;
    // If the app could not hold exactly what the document says (two weigh-ins on one day, a
    // preference only this version knows), record the difference as a fresh local change.
    let fixed = false;
    for (const path of Object.keys(stamps.t)) if (!flat.has(path)) { delete stamps.t[path]; stamps.dead[path] = this.tick(); fixed = true; }
    for (const [path, value] of flat) {
      if (path in stamps.t && doc.cells[path]?.[1] === value) continue;
      stamps.t[path] = this.tick();
      delete stamps.dead[path];
      fixed = true;
    }
    this.io.saveStamps(stamps);
    if (fixed) { this.changes++; this.io.setDirty(true); }
  }

  /** Begin tracking. `t` is the age given to everything already here (higher wins when two devices first meet). */
  begin(t = 1) {
    const stamps = emptyStamps();
    this.prev = flatten(this.io.getState());
    for (const path of this.prev.keys()) stamps.t[path] = t;
    this.io.saveStamps(stamps);
  }
}

const failure = (status) => {
  if (status === 403) return new SyncError('denied', 'The sync server refused this code.');
  if (status === 413) return new SyncError('too_big', 'There is too much data to sync in one piece.');
  if (status === 507) return new SyncError('full', 'The sync server is full.');
  return new SyncError('server', `The sync server answered with an error (${status}). It will retry.`);
};

/**
 * One round of sync: fetch what changed, merge, send back if this device has something newer.
 * dev: { replica, version(), setVersion(n), isDirty(), setDirty(bool) }
 * net: { get(haveVersion) -> { status, version, body }, put(baseVersion, body) -> { status, version } }
 * Returns { pulled, pushed }.
 */
export async function syncRound(dev, net, key, { mustExist = false } = {}) {
  const result = { pulled: false, pushed: false };
  const { replica } = dev;
  for (let attempt = 0; attempt < 5; attempt++) {
    const have = dev.version();
    const got = await net.get(have);
    let version = have;
    let push = false;
    if (got.status === 200) {
      const remote = await open(key, got.body);
      const m = merge(replica.localDoc(), remote); // merged against the state as it is right now
      if (m.aBehind) { replica.apply(m.doc); result.pulled = true; }
      push = m.bBehind;
      version = got.version;
      dev.setVersion(version);
    } else if (got.status === 404) {
      if (mustExist) throw new SyncError('no_such_code', 'No synced data was found for that code. Check it and try again.');
      if (have > 0) throw new SyncError('gone', 'The synced copy was deleted from another device.');
      version = 0;
      push = true;
    } else if (got.status !== 204) throw failure(got.status);

    if (!push && !dev.isDirty()) return result;
    const changesAtBuild = replica.changes;
    const body = await seal(key, replica.localDoc());
    if (body.length > MAX_BODY) throw failure(413);
    const put = await net.put(version, body);
    if (put.status === 200) {
      dev.setVersion(put.version);
      if (replica.changes === changesAtBuild) dev.setDirty(false); // nothing new arrived while sending
      result.pushed = true;
      return result;
    }
    if (put.status !== 412) throw failure(put.status);
    // Another device saved first. Go round again: fetch its copy, merge, and send the result.
  }
  throw new SyncError('busy', 'Another device kept saving at the same moment. It will retry.');
}
