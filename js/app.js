// Life OS shell: sidebar, routing, rendering loop, theme, install plumbing.
import { state, update, on, emit, flush, dateKey, dueTasks } from './store.js';
import { esc, icon, $, patch, setHTML, haptic, openSheet, toast, chooseSheet, GOOGLE_G } from './ui.js';
import { takeReply, finishSignIn, onAccount, googleReady, account } from './account.js';
import dashboard from './views/dashboard.js';
import tasks from './views/tasks.js';
import nutrition from './views/nutrition.js';
import habits from './views/habits.js';
import business from './views/business.js';
import notes from './views/notes.js';
import finances from './views/finances.js';
import settings from './views/settings.js';
import weight from './views/weight.js';
import agent, { noteReply, BASE } from './views/agent.js';
import clips from './views/clips.js';
import { onClips } from './clips.js';
import { run, runLink, install, onResult } from './agent/engine.js';
import { initSync, onSync, syncInfo } from './sync/sync.js';
import { initRemote, onRemote } from './agent/remote.js';
import { initPalette, openPalette } from './palette.js';

const routes = { '': dashboard, tasks, nutrition, habits, finances, business, clips, notes, agent, settings };
const views = [...Object.values(routes), weight];
const actions = Object.assign({}, ...views.map((v) => v.actions));
const forms = Object.assign({}, ...views.map((v) => v.forms));
const changes = Object.assign({}, ...views.map((v) => v.changes));

const NAV = [
  ['Overview', [['', 'Dashboard', 'grid']]],
  ['Life', [['tasks', 'Tasks', 'tasks'], ['nutrition', 'Nutrition', 'food'], ['habits', 'Habits', 'habits'], ['finances', 'Finances', 'wallet'], ['notes', 'Notes', 'note']]],
  ['Work', [['business', 'Businesses', 'briefcase'], ['clips', 'Clip stats', 'play']]],
  ['Assistant', [['agent', 'Agent', 'terminal']]],
];

const mobile = matchMedia('(max-width: 900px)');
const fmtTopDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/* ---------- shell ---------- */
setHTML($('#app'), `
  <div class="app ${state.settings.collapsed ? 'collapsed' : ''}" id="shell">
    <aside class="sidebar" id="sidebar" aria-label="Main menu">
      <a class="brand" href="#/"><svg class="logo" aria-hidden="true"><use href="#logo"/></svg><span class="brand-name">Life OS</span></a>
      <nav class="nav" id="nav"></nav>
      <div class="side-foot" id="side-foot"></div>
    </aside>
    <div class="scrim" id="scrim" data-action="drawer-close"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" data-action="menu" aria-label="Menu" aria-controls="sidebar">${icon('menu')}</button>
        <h1 id="title">Dashboard</h1>
        <button class="search-btn" data-action="palette" aria-label="Search and commands">${icon('search')}<span>Search or run a command</span><kbd id="pal-key"></kbd></button>
        <span class="top-date" id="top-date"></span>
        <a class="icon-btn sync-ind" id="sync-ind" href="#/settings" hidden>${icon('cloud')}<i></i></a>
        <button class="icon-btn" data-action="theme-toggle" aria-label="Switch light or dark" id="theme-btn"></button>
      </header>
      <main class="scroll" id="scroll"><div class="view" id="view"></div></main>
    </div>
  </div>`);

const shell = $('#shell'), sidebar = $('#sidebar'), scrim = $('#scrim'), navEl = $('#nav'), viewEl = $('#view'), scrollEl = $('#scroll');

/* ---------- theme ---------- */
const prefersLight = matchMedia('(prefers-color-scheme: light)');
const resolveTheme = () => (state.settings.theme === 'system' ? (prefersLight.matches ? 'light' : 'dark') : state.settings.theme);
function applyTheme() {
  const t = resolveTheme();
  if (document.documentElement.dataset.theme !== t) document.documentElement.dataset.theme = t;
  $('#theme-btn').innerHTML = icon(t === 'dark' ? 'sun' : 'moon');
}
function setTheme(theme) {
  const go = () => update((s) => { s.settings.theme = theme; });
  // Cross-fade the whole page where the browser supports it.
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const t = document.startViewTransition(() => { go(); applyTheme(); });
    for (const k of ['ready', 'finished']) t[k]?.catch(() => {}); // rejected when the page is in the background
  }
  else go();
}
prefersLight.addEventListener('change', applyTheme);
document.addEventListener('lifeos:theme', (e) => setTheme(e.detail));

/* ---------- routing + rendering ---------- */
let route = { view: dashboard, name: '', params: [] };

function parseRoute() {
  const [name = '', ...params] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  return routes[name] ? { view: routes[name], name, params } : { view: dashboard, name: '', params: [] };
}

function renderNav() {
  const badge = dueTasks().length;
  const activeBiz = route.name === 'business' ? route.params[0] : null;
  const link = (key, href, inner, on) => `<a class="nav-item ${on ? 'on' : ''}" href="${href}" data-key="${key}" ${on ? 'aria-current="page"' : ''}>${inner}</a>`;
  patch(navEl, `<i class="nav-glider" id="glider" data-key="glider"></i>` + NAV.map(([group, items]) => `
    <p class="nav-group" data-key="grp-${group}">${group}</p>
    ${items.map(([id, label, ic]) => link('nav-' + id, '#/' + id,
      `${icon(ic)}<span class="nav-label">${label}</span>${id === 'tasks' && badge ? `<span class="nav-badge">${badge}</span>` : ''}`,
      route.name === id && !(id === 'business' && activeBiz && state.businesses.some((b) => b.id === activeBiz)))).join('')}
    ${group === 'Work' ? state.businesses.map((b) => link('nav-biz-' + b.id, '#/business/' + b.id,
      `<span class="nav-dot"><i style="background:${esc(b.color)}"></i></span><span class="nav-label">${esc(b.name)}</span>`, activeBiz === b.id)).join('') : ''}
  `).join(''));
  patch($('#side-foot'), `<a class="nav-item ${route.name === 'settings' ? 'on' : ''}" href="#/settings" data-key="nav-settings">${icon('settings')}<span class="nav-label">Settings</span></a>`);
  moveGlider();
}

/** Slide the highlight behind the active menu item. */
function moveGlider() {
  const g = $('#glider');
  const active = $('.nav-item.on', navEl);
  if (!g) return;
  if (!active) { g.style.opacity = 0; return; }
  g.style.opacity = 1;
  g.style.height = active.offsetHeight + 'px';
  g.style.transform = `translate3d(0,${active.offsetTop}px,0)`;
}

function renderView(enter) {
  const html = route.view.render(route.params);
  if (enter) {
    setHTML(viewEl, html);
    scrollEl.scrollTop = 0;
    viewEl.classList.remove('view-enter');
    viewEl.offsetHeight;
    viewEl.classList.add('view-enter');
    clearTimeout(renderView.t);
    renderView.t = setTimeout(() => viewEl.classList.remove('view-enter'), 1100);
  } else patch(viewEl, html);
  const title = route.view.title(route.params);
  $('#title').textContent = title;
  document.title = linkTitle || (route.name ? `${title} · Life OS` : 'Life OS');
}

const PAGES = { clips: '#/clips', dashboard: '#/', tasks: '#/tasks', nutrition: '#/nutrition', habits: '#/habits', finances: '#/finances', notes: '#/notes', businesses: '#/business', business: '#/business', settings: '#/settings' };

let linkTitle = '';   // after a link command, the tab title carries the reply so an agent can read it

function navigate() {
  route = parseRoute();
  linkTitle = '';
  // A link such as #/agent?key=…&do=tasks.add&title=… carries a command for the agent API.
  const query = location.hash.split('?')[1];
  let linked = null;
  if (route.name === 'agent' && query) {
    const { result, then } = runLink(query);
    linked = result;
    // Drop the command from the address so a reload or the Back button cannot repeat it.
    history.replaceState(null, '', location.pathname + location.search + '#/agent');
    if (result.ok && then && PAGES[then]) {
      toast(`Agent: ${result.message}`, { action: 'Undo', onAction: () => run('undo', { source: 'console' }) });
      location.hash = PAGES[then];
      return;
    }
  }
  route.view.enter?.(route.params); // lets a page start loading its data
  if (linked) linkTitle = `${linked.ok ? 'OK' : 'ERROR'}: ${linked.ok ? linked.message : linked.error.message} · Life OS`;
  renderView(true);
  renderNav();
  closeDrawer();
}

// Coalesce state changes into one render per frame.
let queued = false;
on(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    applyTheme();
    renderView(false);
    renderNav();
  });
});

addEventListener('hashchange', navigate);

/* ---------- sync ---------- */
const SYNC_LABEL = { ok: 'Synced', syncing: 'Syncing', offline: 'Sync is offline and will retry', error: 'Sync has a problem', off: 'Sync is off' };
function showSync() {
  const i = syncInfo();
  const el = $('#sync-ind');
  el.hidden = !i.on;
  el.dataset.state = i.state;
  el.setAttribute('aria-label', SYNC_LABEL[i.state] || 'Sync');
  el.title = SYNC_LABEL[i.state] || 'Sync';
}
onSync(() => { showSync(); if (route.name === 'settings' || route.name === 'agent') emit(); });
initSync();
showSync();
initRemote();
onClips(() => { if (route.name === 'clips' || route.name === 'business') emit(); });
onRemote(() => { if (route.name === 'agent') emit(); });

/* ---------- agent API ---------- */
install(BASE);
onResult((result, { source }) => {
  noteReply(result, source);
  // Commands that arrive from outside the page get a visible confirmation, with a way back.
  if (source !== 'console' && !(source === 'link' && route.name === 'agent')) {
    const changed = result.undoable || result.results?.some((r) => r.undoable);
    if (!result.ok) toast(`Agent: ${result.error?.message || result.message}`);
    else if (changed) toast(`Agent: ${result.message}`, { action: 'Undo', onAction: () => run('undo', { source: 'console' }) });
  }
  emit();
});

/* ---------- drawer / sidebar ---------- */
function openDrawer() { shell.classList.add('drawer-open'); haptic(6); }
function closeDrawer() { shell.classList.remove('drawer-open'); }

Object.assign(actions, {
  menu() {
    if (mobile.matches) shell.classList.contains('drawer-open') ? closeDrawer() : openDrawer();
    else {
      const collapsed = shell.classList.toggle('collapsed');
      update((s) => { s.settings.collapsed = collapsed; });
    }
  },
  'drawer-close': closeDrawer,
  palette() { closeDrawer(); openPalette(); },
  'theme-toggle'() { haptic(6); setTheme(resolveTheme() === 'dark' ? 'light' : 'dark'); },
});

// Drag the drawer closed with a finger.
{
  let x0 = null, y0 = 0, dx = 0, drag = false, decided = false, w = 0, t0 = 0;
  const start = (e) => {
    if (!mobile.matches || !shell.classList.contains('drawer-open')) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; drag = decided = false; w = sidebar.offsetWidth; t0 = e.timeStamp;
  };
  const move = (e) => {
    if (x0 == null) return;
    const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
    if (!decided) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      decided = true;
      drag = Math.abs(mx) > Math.abs(my) && mx < 0;
      if (drag) shell.classList.add('dragging');
    }
    if (!drag) return;
    dx = Math.min(0, mx);
    sidebar.style.transform = `translate3d(${dx}px,0,0)`;
    scrim.style.opacity = String(1 + dx / w);
  };
  const end = (e) => {
    if (x0 == null) return;
    x0 = null;
    if (!drag) return;
    shell.classList.remove('dragging');
    sidebar.style.transform = '';
    scrim.style.opacity = '';
    if (dx < -w * 0.3 || -dx / Math.max(1, e.timeStamp - t0) > 0.5) closeDrawer();
  };
  for (const el of [sidebar, scrim]) {
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: true });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }
}
sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) closeDrawer(); });
mobile.addEventListener('change', () => { closeDrawer(); moveGlider(); });
addEventListener('resize', moveGlider);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

/* ---------- event delegation ---------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  actions[el.dataset.action]?.(el, e);
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  forms[form.dataset.form]?.(form, Object.fromEntries(new FormData(form)));
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el) changes[el.dataset.change]?.(el, e);
});
// iOS only applies :active styles when a touch listener exists.
document.addEventListener('touchstart', () => {}, { passive: true });

/* ---------- clock ---------- */
let lastDay = dateKey(), tickTimer;
function tick() {
  clearTimeout(tickTimer);
  if (document.hidden) return;
  const today = dateKey();
  if (today !== lastDay) { lastDay = today; update(() => {}); } // midnight rollover
  route.view.tick?.();
  $('#top-date').textContent = fmtTopDate.format(new Date());
  tickTimer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush();
  else { update(() => {}); tick(); }
});
addEventListener('pagehide', flush);

/* ---------- first run ---------- */
function welcome() {
  openSheet({
    title: 'Welcome to Life OS',
    submit: 'Get started',
    cancel: null,
    body: `
      <div class="welcome"><svg class="logo" aria-hidden="true"><use href="#logo"/></svg>
        <p>One calm place for your day: tasks, nutrition, habits, finances, notes and your businesses.${googleReady() ? '' : ' Everything stays on this device.'}</p></div>
      ${googleReady() ? `<button type="button" class="btn google wide" data-action="account-signin">${GOOGLE_G}<span>Sign in with Google</span></button>
        <p class="or"><span>or set up this device without an account</span></p>` : ''}
      <label class="field"><span>What should we call you?</span><input name="name" placeholder="First name" autocomplete="given-name" enterkeyhint="done"></label>
      <label class="field"><span>Daily calorie goal</span><input name="cal" value="${state.settings.calGoal}" inputmode="numeric" pattern="[0-9]*"><em>kcal</em></label>`,
    onSubmit(d) {
      update((s) => {
        s.profile.name = d.name.trim().slice(0, 40);
        const cal = Math.round(parseFloat(d.cal));
        if (cal > 0) s.settings.calGoal = cal;
      });
    },
    onClose: () => update((s) => { s.onboarded = true; }),
  });
}

/* ---------- boot ---------- */
const authReply = takeReply(); // Google sends the person back here with its answer in the address
onAccount(emit);
applyTheme();
navigate();
tick();
let booted = false;
function reveal() {
  if (booted) return;
  booted = true;
  $('#boot')?.classList.add('out');
  setTimeout(() => $('#boot')?.remove(), 700);
  setTimeout(() => { if (!state.onboarded && !authReply && !account()) welcome(); }, 350);
  // Back from Google: finish signing in.
  if (authReply) {
    finishSignIn(authReply, () => chooseSheet({
      title: 'This device already has data',
      message: 'Your account has data too. What should happen to what is on this device?',
      options: [['merge', 'Combine both', 'Keep what is here and add it to your account.'], ['replace', 'Use my account only', 'Remove what is on this device and load your account.']],
    })).then((me) => toast(`Signed in as ${me.email}`)).catch((e) => toast(e.message)).finally(emit);
  }
}
// Lift the launch screen once the first frame is painted (with a timer fallback).
requestAnimationFrame(() => requestAnimationFrame(reveal));
setTimeout(reveal, 400);

navigator.storage?.persist?.().catch(() => {});

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if ('serviceWorker' in navigator && (!local || location.search.includes('sw'))) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* ---------- command palette ---------- */
{
  const fake = (data = {}) => ({ dataset: data });
  const mod = initPalette({
    pages: [...NAV.flatMap(([, items]) => items), ['settings', 'Settings', 'settings']],
    go: (hash) => { location.hash = hash; },
    editTask: (id) => actions['task-edit']?.(fake({ id })),
    editNote: (id) => actions['note-edit']?.(fake({ id })),
    addTask: (title) => Promise.resolve(run({ do: 'tasks.add', title })).then((r) => toast(r.ok ? 'Task added for today' : r.error?.message || 'Could not add that')),
    actions: [
      { label: 'New task', icon: 'plus', hint: 'Tasks', keys: 'add todo', run: () => actions['task-new'](fake({ due: dateKey() })) },
      { label: 'Log food', icon: 'food', hint: 'Nutrition', keys: 'add meal calories eat', run: () => actions['food-new'](fake()) },
      { label: 'Log weight', icon: 'trend', hint: 'Weight', keys: 'weigh in scale', run: () => actions['weight-new'](fake()) },
      { label: 'New note', icon: 'note', hint: 'Notes', keys: 'add write', run: () => actions['note-new'](fake()) },
      { label: 'Add expense', icon: 'down', hint: 'Finances', keys: 'money spend spent transaction', run: () => actions['money-new'](fake({ type: 'out' })) },
      { label: 'Add income', icon: 'up', hint: 'Finances', keys: 'money earned paid transaction', run: () => actions['money-new'](fake({ type: 'in' })) },
      { label: 'New habit', icon: 'habits', hint: 'Habits', keys: 'add', run: () => actions['habit-new'](fake()) },
      { label: 'Refresh clip stats', icon: 'play', hint: 'Clip stats', keys: 'update reload channels', run: () => { location.hash = '#/clips'; actions['clips-refresh']?.(fake()); } },
      { label: 'Switch light or dark', icon: 'sun', hint: 'Appearance', keys: 'theme mode', run: () => actions['theme-toggle']() },
    ],
  });
  $('#pal-key').textContent = `${mod}K`;
}
