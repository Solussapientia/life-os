import { state, update, emit, replaceState, flush, dateKey, unit, fromKg, toKg } from '../store.js';
import { esc, icon, toast, confirmSheet, seg, openSheet, closeSheet, invalid, copyText, panel, GOOGLE_G, $ } from '../ui.js';
import { account, googleReady, signIn, signOut, forgetAccount } from '../account.js';
import { syncInfo, startSync, joinSync, stopSync, syncNow, hasData } from '../sync/sync.js';

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'CHF', 'MXN', 'BRL', 'AED', 'SGD'];

let showCode = false;
const fmtSynced = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const STATE = { ok: ['ok', 'Synced'], syncing: ['busy', 'Syncing…'], offline: ['warn', 'Offline, will retry'], error: ['bad', 'Problem'], off: ['', 'Off'] };

let codeOptions = false; // show the sync-code route to someone who is not signed in

/** A settings line: what it is on the left, the control on the right. */
const row = (label, hint, control, keep = false) => `<div class="set"><div class="set-l"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div><div class="set-c ${keep ? 'keep' : ''}">${control}</div></div>`;

/** Account: the Google account when sign-in is available, otherwise sync by code. */
function accountPanel() {
  const me = account();
  const i = syncInfo();
  const [cls, label] = STATE[i.state] || STATE.off;
  if (!me) {
    if (!googleReady()) return syncPanel();
    return panel('Account', `<span class="state">Signed out</span>`, `
      ${row('Sign in', `Keeps everything in your own account, so it appears on every device you sign in on.${i.on ? ' This device syncs with a code now; signing in moves that data into your account.' : ''}`,
        `<button class="btn google" data-action="account-signin">${GOOGLE_G}<span>Sign in with Google</span></button>`)}
      ${i.on ? '' : row('No account?', 'Sync devices with a private code instead.', `<button class="btn" data-action="sync-options">${codeOptions ? 'Hide code options' : 'Use a sync code'}</button>`)}`, '', 'data-key="account"')
      + (i.on || codeOptions ? syncPanel() : '');
  }
  return panel('Account', `<span class="state ${i.on ? cls : 'warn'}">${i.on ? label : 'Not syncing'}</span>`, `
    <div class="set"><div class="set-l"><div class="who">${me.picture ? `<span class="avatar lg"><img src="${esc(me.picture)}" alt="" referrerpolicy="no-referrer"></span>` : `<span class="avatar lg">${esc((me.name || me.email || '?')[0].toUpperCase())}</span>`}
      <div><b>${esc(me.name || me.email)}</b><small>${esc(me.email)}</small></div></div></div>
      <div class="set-c keep"><button class="btn" data-action="account-signout">Sign out</button></div></div>
    ${i.on ? row('Saved to your account', `${i.last ? `Last saved at ${esc(fmtSynced.format(i.last))}` : 'Not saved yet'}${i.pending ? ' · changes waiting to send' : ''}${i.state === 'error' && i.error ? ` · ${esc(i.error)}` : ''}`,
        `<button class="btn" data-action="sync-now">${icon('habits')}<span>Sync now</span></button>`)
      : row('<span class="bad">This device is not saving to your account</span>', esc(i.error || 'Sign in again to reconnect.'), `<button class="btn google" data-action="account-signin">${GOOGLE_G}<span>Sign in again</span></button>`)}
    ${i.on ? row('Delete my cloud data', 'Removes the copy in your account and signs you out. This device keeps its data.', `<button class="btn danger" data-action="account-delete">Delete</button>`) : ''}`, '', 'data-key="account"');
}

function syncPanel() {
  const i = syncInfo();
  const [cls, label] = STATE[i.state] || STATE.off;
  if (!i.on) {
    return panel('Sync with a code', `<span class="state">Off</span>`, `
      ${i.error ? `<div class="pb"><p class="note warn">${icon('cloud')}<span>${esc(i.error)}</span></p></div>` : ''}
      ${row('Start syncing', 'Keeps your devices on the same data. It is encrypted here first, with a code only you have.', `<button class="btn primary" data-action="sync-start">${icon('cloud')}<span>Turn on sync</span></button>`)}
      ${row('Already syncing on another device?', 'Enter the code shown in its Settings.', `<button class="btn" data-action="sync-join">I have a code</button>`)}`, '', 'data-key="sync"');
  }
  return panel('Sync with a code', `<span class="state ${cls}">${label}</span>`, `
    ${row('Sync code', 'To add a device, open Life OS there, choose “I have a code” and enter this. Anyone with it can read your data.',
      `<div class="keyline"><code id="sync-code">${showCode ? esc(i.code) : '•••••-•••••-•••••-•••••'}</code><button class="btn sm" data-action="sync-show">${showCode ? 'Hide' : 'Show'}</button><button class="btn sm" data-action="sync-copy">${icon('copy')}<span>Copy</span></button></div>`)}
    ${row('Status', `${i.last ? `Last synced at ${esc(fmtSynced.format(i.last))}` : 'Not synced yet'}${i.pending ? ' · changes waiting to send' : ''}${i.state === 'error' && i.error ? ` · ${esc(i.error)}` : ''}`, `<button class="btn" data-action="sync-now">${icon('habits')}<span>Sync now</span></button>`)}
    ${row('Stop syncing here', 'This device keeps its data; your other devices carry on.', `<button class="btn" data-action="sync-stop">Turn off</button>`)}
    ${row('Delete the cloud copy', 'Removes the encrypted copy from the server. Every device keeps what it has.', `<button class="btn danger" data-action="sync-delete">Delete</button>`)}`, '', 'data-key="sync"');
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

const numInput = (name, unitText) => `<label class="inp n"><input name="${name}" value="${esc(state.settings[name])}" inputmode="numeric" pattern="[0-9]*" data-change="setting-num" aria-label="${name}"><em>${unitText}</em></label>`;

export default {
  title: () => 'Settings',
  render() {
    const s = state.settings;
    const installed = standalone();
    return `<div class="stack narrow">
      ${accountPanel()}
      ${panel('You', '', `
        ${row('Name', 'Used in your greeting.', `<label class="inp w"><input name="name" value="${esc(state.profile.name)}" placeholder="First name" autocomplete="given-name" data-change="profile-name" aria-label="Your name"></label>`)}
        ${row('Appearance', '', `<div data-change="theme">${seg('theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme)}</div>`)}
        ${row('Currency', '', `<label class="inp n"><select name="currency" data-change="currency" aria-label="Currency">${CURRENCIES.map((c) => `<option ${c === s.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>`)}`)}
      ${panel('Daily goals', '', `
        ${row('Calories', 'What you aim to eat each day.', numInput('calGoal', 'kcal'))}
        ${row('Protein', '', numInput('protein', 'g'))}
        ${row('Carbs', '', numInput('carbs', 'g'))}
        ${row('Fat', '', numInput('fat', 'g'))}`)}
      ${panel('Weight', '', `
        ${row('Unit', '', `<div data-change="weight-unit">${seg('weightUnit', [['lb', 'lb'], ['kg', 'kg']], unit())}</div>`)}
        ${row('Goal weight', 'Shown as a line on your weight graph. Leave empty for none.', `<label class="inp n"><input name="weightGoal" value="${s.weightGoal ? fromKg(s.weightGoal).toFixed(1) : ''}" inputmode="decimal" placeholder="None" data-change="weight-goal" aria-label="Goal weight"><em>${unit()}</em></label>`)}`)}
      ${panel(installed ? 'Installed as an app' : 'Use it as an app', '', installed
        ? `<p class="none">Life OS is running as an app on this device and works offline.</p>`
        : isIOS() ? `<div class="pb"><ol class="steps"><li><span>Open this page in <b>Safari</b>.</span></li><li><span>Tap the <b>Share</b> button.</span></li><li><span>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</span></li></ol></div>`
          : `<p class="none">On iPhone: open in Safari, tap Share, then Add to Home Screen. On a computer with Chrome or Edge, use the install icon in the address bar.</p>`)}
      ${panel('Your data', '', `
        ${row('Export a backup', 'Saves everything to a file you keep.', `<button class="btn" data-action="data-export">${icon('download')}<span>Export</span></button>`)}
        ${row('Import a backup', 'Replaces what is on this device with a backup file.', `<label class="btn">${icon('upload')}<span>Import</span><input type="file" accept="application/json,.json" hidden data-change="data-import"></label>`)}
        ${row('Erase everything', 'Deletes all your data on this device. This cannot be undone.', `<button class="btn danger" data-action="data-reset">${icon('trash')}<span>Erase</span></button>`)}`)}
      <p class="foot">Life OS · ${account() ? 'your data is saved to your account' : syncInfo().on ? 'your data is encrypted before it leaves this device' : 'your data never leaves this device'}</p>
    </div>`;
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
