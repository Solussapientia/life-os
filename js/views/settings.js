import { state, update, replaceState, flush, dateKey, unit, fromKg, toKg } from '../store.js';
import { esc, icon, toast, confirmSheet, seg } from '../ui.js';

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'INR', 'CHF', 'MXN', 'BRL', 'AED', 'SGD'];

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
          <p class="muted">Everything is stored privately on this device. Export a backup to move it to another device or keep it safe.</p>
          <div class="btn-row wrap">
            <button class="btn soft" data-action="data-export">${icon('download')}<span>Export backup</span></button>
            <label class="btn soft">${icon('upload')}<span>Import backup</span><input type="file" accept="application/json,.json" hidden data-change="data-import"></label>
            <button class="btn danger" data-action="data-reset">${icon('trash')}<span>Erase everything</span></button>
          </div>
        </section>
      </div>
      <p class="foot-note">Life OS · your data never leaves this device</p>`;
  },

  actions: {
    'data-export'() {
      flush();
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `life-os-backup-${dateKey()}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('Backup exported');
    },
    async 'data-reset'() {
      if (await confirmSheet({ title: 'Erase everything?', message: 'This permanently deletes all tasks, food logs, weigh-ins, habits, finances, businesses and notes on this device. It cannot be undone.', confirm: 'Erase' })) {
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
        if (!(await confirmSheet({ title: 'Replace current data?', message: 'Importing this backup replaces everything currently stored on this device.', confirm: 'Import' }))) return;
        replaceState(data);
        toast('Backup imported');
      } catch {
        toast('That file is not a Life OS backup');
      }
    },
  },
};
