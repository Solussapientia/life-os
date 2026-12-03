// The command palette: press Cmd/Ctrl+K (or the search button) to jump to any page, find a task
// or note, or add something without leaving the keyboard.
import { state, dueTasks } from './store.js';
import { esc, icon, haptic } from './ui.js';

let root = null, input = null, listEl = null, items = [], active = 0, cfg = null;

const norm = (s) => String(s || '').toLowerCase();
/** Every word typed must appear somewhere in the label or its keywords. */
const matches = (q, text) => q.split(/\s+/).every((w) => norm(text).includes(w));

function build(query) {
  const q = norm(query).trim();
  const out = [];
  const add = (group, label, ic, run, hint = '', keys = '') => { if (!q || matches(q, `${label} ${keys} ${group}`)) out.push({ group, label, ic, run, hint }); };

  for (const a of cfg.actions) add('Do', a.label, a.icon, a.run, a.hint || '', a.keys || '');
  for (const [id, label, ic] of cfg.pages) add('Go to', label, ic, () => cfg.go('#/' + id), '', 'page open');
  for (const b of state.businesses) add('Go to', b.name, 'briefcase', () => cfg.go('#/business/' + b.id), 'Business', 'business');

  if (q) {
    const tasks = state.tasks.filter((t) => !t.done && matches(q, t.title)).slice(0, 5);
    for (const t of tasks) out.push({ group: 'Tasks', label: t.title, ic: 'tasks', run: () => cfg.editTask(t.id), hint: t.due || 'No date' });
    const notes = state.notes.filter((n) => matches(q, `${n.title} ${n.body}`)).slice(0, 5);
    for (const n of notes) out.push({ group: 'Notes', label: n.title, ic: 'note', run: () => cfg.editNote(n.id), hint: 'Note' });
    // Whatever was typed can always become a task.
    out.push({ group: 'Create', label: `Add task “${query.trim()}”`, ic: 'plus', run: () => cfg.addTask(query.trim()), hint: 'Due today' });
  } else {
    const due = dueTasks().slice(0, 4);
    for (const t of due) out.push({ group: 'Due today', label: t.title, ic: 'tasks', run: () => cfg.editTask(t.id), hint: 'Open' });
  }
  return out;
}

function paint() {
  let last = '';
  listEl.innerHTML = items.map((it, i) => {
    const head = it.group !== last ? `<p class="pal-group">${esc(it.group)}</p>` : '';
    last = it.group;
    return `${head}<button class="pal-item ${i === active ? 'on' : ''}" data-i="${i}" role="option" aria-selected="${i === active}">${icon(it.ic)}<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`;
  }).join('') || '<p class="pal-empty">Nothing matches.</p>';
  listEl.querySelector('.pal-item.on')?.scrollIntoView({ block: 'nearest' });
}

function refresh() { items = build(input.value); active = 0; paint(); }

export function closePalette() {
  if (!root) return;
  root.classList.remove('open');
  const el = root; root = null;
  setTimeout(() => el.remove(), 180);
}

function choose(i) {
  const it = items[i];
  if (!it) return;
  closePalette();
  haptic(6);
  // Let the palette leave before a sheet opens over it.
  setTimeout(it.run, 60);
}

export function openPalette() {
  if (root) return;
  root = document.createElement('div');
  root.className = 'pal-root';
  root.innerHTML = `<div class="pal-scrim"></div>
    <div class="pal" role="dialog" aria-label="Search and commands">
      <label class="pal-input">${icon('search')}<input type="text" placeholder="Search, jump to a page, or type a new task…" aria-label="Search and commands" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"><kbd>esc</kbd></label>
      <div class="pal-list" role="listbox"></div>
      <p class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> choose</span><span><kbd>${cfg.mod}</kbd><kbd>K</kbd> open anywhere</span></p>
    </div>`;
  document.body.append(root);
  input = root.querySelector('input'); listEl = root.querySelector('.pal-list');
  root.querySelector('.pal-scrim').addEventListener('click', closePalette);
  listEl.addEventListener('click', (e) => { const b = e.target.closest('.pal-item'); if (b) choose(+b.dataset.i); });
  listEl.addEventListener('mousemove', (e) => { const b = e.target.closest('.pal-item'); if (b && +b.dataset.i !== active) { active = +b.dataset.i; paint(); } });
  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; paint(); } }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  });
  refresh();
  requestAnimationFrame(() => { root?.classList.add('open'); input.focus(); });
}

/** Wire the palette up. `config` supplies the pages, actions and how to navigate. */
export function initPalette(config) {
  cfg = { mod: /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl', ...config };
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); root ? closePalette() : openPalette(); return; }
    // "/" opens it too, unless something is being typed.
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && !document.querySelector('.sheet-root')) { e.preventDefault(); openPalette(); }
  });
  return cfg.mod;
}
