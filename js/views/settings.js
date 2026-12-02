import { state, update, emit, replaceState, flush, dateKey, unit, fromKg, toKg } from '../store.js';
import { esc, icon, toast, confirmSheet, seg, openSheet, closeSheet, invalid, copyText, GOOGLE_G, $ } from '../ui.js';
import { account, googleReady, signIn, signOut, forgetAccount } from '../account.js';
import { syncInfo, startSync, joinSync, stopSync, syncNow, hasData } from '../sync/sync.js';

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'CHF', 'MXN', 'BRL', 'AED', 'SGD'];

let showCode = false;
const fmtSynced = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const PILL = { ok: ['ok', 'Synced'], syncing: ['busy', 'Syncing…'], offline: ['warn', 'Offline, will retry'], error: ['bad', 'Problem'], off: ['off', 'Off'] };

let codeOptions = false; // show the sync-code route to someone who is not signed in

/** The top card: the Google account when sign-in is available, otherwise sync by code. */
function accountCard() {
  const me = account();
  const i = syncInfo();
  if (!me) {
    if (!googleReady()) return syncCard();
    return `<section class="card c-12 sync-card" data-key="account">
      <header class="card-head"><h3>Your account</h3><span class="pill off">Signed out</span></header>
      <p class="muted">Sign in to keep everything in your own account. Your tasks, logs and settings then appear on every device you sign in on, and what your AI agent does reaches all of them.${i.on ? ' This device is syncing with a code; signing in moves that data into your account.' : ''}</p>
      <div class="btn-row wrap">
        <button class="btn google" data-action="account-signin">${GOOGLE_G}<span>Sign in with Google</span></button>
        ${i.on ? '' : `<button class="btn ghost" data-action="sync-options">${codeOptions ? 'Hide sync code options' : 'Use a sync code instead'}</button>`}
      </div>
    </section>${i.on || codeOptions ? syncCard() : ''}`;
  }
  const [cls, label] = PILL[i.state] || PILL.off;
  return `<section class="card c-12 sync-card" data-key="account">
    <header class="card-head"><h3>Your account</h3><span class="pill ${cls}">${i.on ? label : 'Not syncing'}</span></header>
    <div class="who">${me.picture ? `<img class="avatar" src="${esc(me.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc((me.name || me.email || '?')[0].toUpperCase())}</span>`}
      <div><b>${esc(me.name || me.email)}</b><span class="muted">${esc(me.email)}</span></div></div>
    ${i.on
      ? `<p class="muted">${i.last ? `Last saved to your account at ${esc(fmtSynced.format(i.last))}` : 'Not saved yet'}${i.pending ? ' · changes waiting to send' : ''}${i.state === 'error' && i.error ? ` · ${esc(i.error)}` : ''}. Sign in with the same Google account on another device to see the same data there.</p>`
      : `<p class="callout warn">${icon('cloud')}<span>${esc(i.error || 'This device is not saving to your account.')} Sign in again to reconnect.</span></p>`}
    <div class="btn-row wrap">
      ${i.on ? `<button class="btn soft" data-action="sync-now">${icon('habits')}<span>Sync now</span></button>` : `<button class="btn google" data-action="account-signin">${GOOGLE_G}<span>Sign in again</span></button>`}
      <button class="btn ghost" data-action="account-signout">Sign out</button>
      ${i.on ? `<button class="btn ghost" data-action="account-delete">Delete my cloud data</button>` : ''}
    </div>
  </section>`;
}

function syncCard() {
  const i = syncInfo();
  const [cls, label] = PILL[i.state] || PILL.off;
  if (!i.on) {
    return `<section class="card c-12 sync-card" data-key="sync">
      <header class="card-head"><h3>Sync across devices</h3><span class="pill off">Off</span></header>
      <p class="muted">Keep your computer, your phone and your AI agent on the same data. Everything is encrypted on this device before it is sent, with a sync code only you have.</p>
      ${i.error ? `<p class="callout warn">${icon('cloud')}<span>${esc(i.error)}</span></p>` : ''}
      <div class="btn-row wrap">
        <button class="btn primary" data-action="sync-start">${icon('cloud')}<span>Turn on sync</span></button>
        <button class="btn soft" data-action="sync-join">I have a code</button>
      </div>
    </section>`;
  }
  return `<section class="card c-12 sync-card" data-key="sync">
    <header class="card-head"><h3>Sync across devices</h3><span class="pill ${cls}">${label}</span></header>
    <p class="muted">${i.last ? `Last synced at ${esc(fmtSynced.format(i.last))}` : 'Not synced yet'}${i.pending ? ' · changes waiting to send' : ''}${i.state === 'error' && i.error ? ` · ${esc(i.error)}` : ''}</p>
    <div class="keybox"><span class="muted">Sync code</span><code id="sync-code">${showCode ? esc(i.code) : '•••••-•••••-•••••-•••••'}</code>
      <button class="btn soft sm" data-action="sync-show">${showCode ? 'Hide' : 'Show'}</button>
      <button class="btn soft sm" data-action="sync-copy" aria-label="Copy sync code">${icon('copy')}<span>Copy</span></button></div>
    <p class="muted">To add a device, open Life OS there, go to Settings, choose "I have a code" and enter this code. Anyone with the code can read your data, so keep it private.</p>
    <div class="btn-row wrap">
      <button class="btn soft" data-action="sync-now">${icon('habits')}<span>Sync now</span></button>
      <button class="btn ghost" data-action="sync-stop">Turn off on this device</button>
      <button class="btn ghost" data-action="sync-delete">Delete the cloud copy</button>
    </div>
  </section>`;
}

function joinSheet() {
  const mine = hasData();
  let busy = false;
  openSheet({
    title: 'Join sync',
    submit: 'Connect',
    body: `
      <p class="sheet-text">Enter the sync code shown in Settings on a device that already has sync turned on.</p>
      <label class="field"><span>Sync code</span>
        <input name="code" class="mono" placeholder="xxxxx-xxxxx-xxxxx-xxxxx" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" data-autofocus></label>
      ${mine ? `<div class="field"><span>This device already has data</span>${seg('mode', [['merge', 'Combine both'], ['replace', 'Replace this device']], 'merge')}</div>
        <p class="muted">"Combine both" keeps what is here and adds it to the synced data. "Replace this device" discards what is here and uses the synced data only.</p>` : ''}`,
    onSubmit(d, form) {
      if (busy) return false;
      busy = true;
      const button = $('button[type="submit"]', form);
      button.textContent = 'Connecting…';
      joinSync(d.code, d.mode === 'replace' ? 'replace' : 'merge')
        .then(() => { closeSheet(); toast('Sync is on for this device'); emit(); })
        .catch((e) => { busy = false; button.textContent = 'Connect'; toast(e.message || 'Could not connect.'); invalid(form, 'code'); });
      return false; // stay open until the server answers
    },
  });
}

const numField = (label, name, unit) => `<label class="field"><span>${label}</span>
  <input name="${name}" value="${esc(state.settings[name])}" inputmode="numeric" pattern="[0-9]*" data-change="setting-num"><em>${unit}</em></label>`;

export default {
  title: () => 'Settings',
  render() {
    const s = state.settings;
    const installed = standalone();
    return `
      <div class="grid settings">
        <section class="card c-6">
          <header class="card-head"><h3>Profile</h3></header>
          <label class="field"><span>Your name</span>
            <input name="name" value="${esc(state.profile.name)}" placeholder="Used for your greeting" autocomplete="given-name" data-change="profile-name"></label>
          <div class="field"><span>Appearance</span><div data-change="theme">${seg('theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme)}</div></div>
          <label class="field"><span>Currency</span><select name="currency" data-change="currency">
            ${CURRENCIES.map((c) => `<option ${c === s.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        </section>

        <section class="card c-6">
          <header class="card-head"><h3>Goals</h3></header>
          ${numField('Calories', 'calGoal', 'kcal')}
          <div class="field-row three">${numField('Protein', 'protein', 'g')}${numField('Carbs', 'carbs', 'g')}${numField('Fat', 'fat', 'g')}</div>
          <div class="field-row">
            <div class="field"><span>Weight unit</span><div data-change="weight-unit">${seg('weightUnit', [['lb', 'lb'], ['kg', 'kg']], unit())}</div></div>
            <label class="field"><span>Goal weight</span>
              <input name="weightGoal" value="${s.weightGoal ? fromKg(s.weightGoal).toFixed(1) : ''}" inputmode="decimal" placeholder="Optional" data-change="weight-goal"><em>${unit()}</em></label>
          </div>
        </section>

        ${accountCard()}

        <section class="card c-6">
          <header class="card-head"><h3>${installed ? 'Installed' : 'Add to Home Screen'}</h3></header>
          ${installed
            ? `<p class="muted">Life OS is running as an app on this device and works offline.</p>`
            : isIOS()
              ? `<ol class="steps"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button ${icon('share')}.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>
                 <p class="muted">It then opens full screen like a native app, with its own icon and launch screen.</p>`
              : `<p class="muted">On iPhone: open in Safari, tap Share, then <b>Add to Home Screen</b>. On desktop Chrome or Edge, use the install icon in the address bar.</p>`}
        </section>

        <section class="card c-6">
          <header class="card-head"><h3>Your data</h3></header>
          <p class="muted">Everything is stored on this device${account() ? ' and saved to your account' : syncInfo().on ? ', with an encrypted copy kept in sync' : ''}. Export a backup to keep a copy of your own.</p>
          <div class="btn-row wrap">
            <button class="btn soft" data-action="data-export">${icon('download')}<span>Export backup</span></button>
            <label class="btn soft">${icon('upload')}<span>Import backup</span><input type="file" accept="application/json,.json" hidden data-change="data-import"></label>
            <button class="btn danger" data-action="data-reset">${icon('trash')}<span>Erase everything</span></button>
          </div>
        </section>
      </div>
      <p class="foot-note">Life OS · ${account() ? 'your data is saved to your account' : syncInfo().on ? 'your data is encrypted before it leaves this device' : 'your data never leaves this device'}</p>`;
  },

  actions: {
    'account-signin': () => signIn(),
    'sync-options'() { codeOptions = !codeOptions; emit(); },
    async 'account-signout'() {
      if (!(await confirmSheet({ title: 'Sign out?', message: 'Your data stays safe in your account. The copy on this device is removed, and comes back when you sign in again.', confirm: 'Sign out' }))) return;
      try { await signOut(); }
      catch (e) {
        if (e.code !== 'unsaved') { toast(e.message); return; }
        if (!(await confirmSheet({ title: 'Some changes are not saved', message: 'This device could not reach your account, so its latest changes exist only here. Signing out now loses them.', confirm: 'Sign out anyway' }))) return;
        await signOut({ force: true });
      }
      toast('Signed out');
      emit();
    },
    async 'account-delete'() {
      if (!(await confirmSheet({ title: 'Delete your cloud data?', message: 'This deletes the copy stored in your account and signs you out. What is on this device stays here, on this device only. Other devices keep what they have but stop syncing.', confirm: 'Delete' }))) return;
      try { await stopSync({ cloud: true }); forgetAccount(); toast('Cloud data deleted'); } catch (e) { toast(e.message); }
      emit();
    },
    async 'sync-start'(el) {
      el.disabled = true;
      await startSync();
      showCode = true;
      toast(syncInfo().state === 'ok' ? 'Sync is on' : 'Sync is on. It will connect when you are online.');
      emit();
    },
    'sync-join': joinSheet,
    'sync-show'() { showCode = !showCode; emit(); },
    'sync-copy': () => copyText(syncInfo().code, 'Sync code copied'),
    'sync-now'() { syncNow().then(() => toast('Everything is up to date')).catch((e) => toast(e.message && !/fetch/i.test(e.message) ? e.message : 'Could not reach the sync server. It will retry.')); },
    async 'sync-stop'() {
      if (!(await confirmSheet({ title: 'Turn off sync here?', message: 'This device keeps its data but stops sending and receiving changes. Your other devices carry on syncing.', confirm: 'Turn off' }))) return;
      await stopSync();
      showCode = false;
      toast('Sync is off on this device');
      emit();
    },
    async 'sync-delete'() {
      if (!(await confirmSheet({ title: 'Delete the cloud copy?', message: 'This removes the encrypted copy from the sync server and turns sync off here. Every device keeps the data it already has, but they stop syncing.', confirm: 'Delete' }))) return;
      try { await stopSync({ cloud: true }); showCode = false; toast('Cloud copy deleted'); } catch (e) { toast(e.message); }
      emit();
    },
    'data-export'() {
      flush();
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `life-os-backup-${dateKey()}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('Backup exported');
    },
    async 'data-reset'() {
      const synced = syncInfo().on;
      if (await confirmSheet({ title: 'Erase everything?', message: `This permanently deletes all tasks, food logs, weigh-ins, habits, finances, businesses and notes on this device. It cannot be undone.${synced ? ' Sync is turned off here first, so your other devices keep their data.' : ''}`, confirm: 'Erase' })) {
        if (synced) await stopSync();
        replaceState(null);
        toast('All data erased');
      }
    },
  },

  changes: {
    'profile-name'(el) { update((s) => { s.profile.name = el.value.trim().slice(0, 40); }); },
    'setting-num'(el) {
      const v = Math.max(1, Math.min(99999, Math.round(parseFloat(el.value) || 0)));
      update((s) => { s.settings[el.name] = v; });
    },
    'weight-unit'(el, e) { if (e.target.name === 'weightUnit') update((s) => { s.settings.weightUnit = e.target.value === 'kg' ? 'kg' : 'lb'; }); },
    'weight-goal'(el) {
      const v = parseFloat(String(el.value).replace(',', '.'));
      update((s) => { s.settings.weightGoal = v > 0 && v < 1500 ? toKg(v) : 0; });
    },
    currency(el) { update((s) => { s.settings.currency = el.value; }); },
    theme(el, e) { if (e.target.name === 'theme') document.dispatchEvent(new CustomEvent('lifeos:theme', { detail: e.target.value })); },
    async 'data-import'(el) {
      const file = el.files?.[0];
      el.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || typeof data !== 'object' || !Array.isArray(data.tasks)) throw new Error('Not a Life OS backup');
        if (!(await confirmSheet({ title: 'Replace current data?', message: `Importing this backup replaces everything currently stored on this device${syncInfo().on ? ', and on every device you sync with' : ''}.`, confirm: 'Import' }))) return;
        replaceState(data);
        toast('Backup imported');
      } catch {
        toast('That file is not a Life OS backup');
      }
    },
  },
};
