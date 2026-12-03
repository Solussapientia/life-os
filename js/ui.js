// Small UI kit: icons, DOM patching, sheets, toasts, haptics.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));
export const $ = (sel, root = document) => root.querySelector(sel);

/* ---------- icons (24px grid, stroked) ---------- */
const I = {
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  tasks: '<circle cx="12" cy="12" r="8.5"/><path d="m8.4 12.3 2.5 2.5 4.7-5.2"/>',
  food: '<path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18M20 14V3a4.5 4.5 0 0 0-4.5 4.5V12a2 2 0 0 0 2 2H20Zm0 0v7"/>',
  flame: '<path d="M12 3c.6 2.6 2.1 4.6 3.9 6.200C17.700 10.800 19 12.700 19 14.800A7 7 0 0 1 5 14.800c0-1.500.6-2.900 1.500-3.800.3 1.500 1.300 2.500 2.500 2.500C9 9.500 9.800 6 12 3Z"/>',
  habits: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.500A1.500 1.500 0 0 1 10.500 4h3A1.500 1.500 0 0 1 15 5.500V7M3 13h18"/>',
  note: '<path d="M6 3h8l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M8 13h8M8 17h5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  left: '<path d="m14.500 6-6 6 6 6"/>',
  right: '<path d="m9.500 6 6 6-6 6"/>',
  trash: '<path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.500 7l.8 11.200a2 2 0 0 0 2 1.800h5.400a2 2 0 0 0 2-1.800L17.500 7M10 11v5M14 11v5"/>',
  calendar: '<rect x="3.500" y="5" width="17" height="15.500" rx="2.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  flag: '<path d="M5 21V4h11l-1.800 4 1.800 4H5"/>',
  drop: '<path d="M12 3.500c3 3.600 6 6.600 6 10a6 6 0 0 1-12 0c0-3.400 3-6.400 6-10Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400"/>',
  moon: '<path d="M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500Z"/>',
  download: '<path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M5 20h14"/>',
  upload: '<path d="M12 15V4M7.500 8.500 12 4l4.500 4.500M5 20h14"/>',
  pin: '<path d="M12 16v5M8.500 3h7l-.8 6 3.300 3.500V15H6v-2.500L9.300 9l-.8-6Z"/>',
  up: '<path d="M7 17 17 7M8 7h9v9"/>',
  down: '<path d="M17 7 7 17M16 17H7V8"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  share: '<path d="M12 15V3M8 7l4-4 4 4M7 11H6a1.500 1.500 0 0 0-1.500 1.500v7A1.500 1.500 0 0 0 6 21h12a1.500 1.500 0 0 0 1.500-1.500v-7A1.500 1.500 0 0 0 18 11h-1"/>',
  play: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9.300 4.800 2.700-4.800 2.700Z"/>',
  cloud: '<path d="M7 18.500a4.500 4.500 0 0 1-.6-8.960 6 6 0 0 1 11.650 1.500A3.500 3.500 0 0 1 17.500 18.500H7Z"/>',
  terminal: '<rect x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="m7.500 9.500 3 2.500-3 2.500M13 14.500h3.500"/>',
  copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2"/><path d="M15.500 8.500v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  undo: '<path d="M8 6 4 10l4 4"/><path d="M4 10h10a5.500 5.500 0 0 1 0 11h-3"/>',
  wallet: '<path d="M4 7.500A2.500 2.500 0 0 1 6.500 5H17a1 1 0 0 1 1 1v2"/><path d="M4 7.500V17a2.500 2.500 0 0 0 2.500 2.500H19a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6.500A2.500 2.500 0 0 1 4 7.500Z"/><circle cx="16" cy="13.750" r="1" fill="currentColor" stroke="none"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4 4"/>',
  target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[name] || ''}</svg>`;

/** Progress ring. The stroke animates whenever `value` changes because the node is patched, not replaced. */
export function ring({ size = 56, stroke = 6, value = 0, color = 'var(--accent)', cls = '' }) {
  const r = (size - stroke) / 2;
  const c = +(2 * Math.PI * r).toFixed(2);
  const off = +(c * (1 - clamp(value))).toFixed(2);
  const m = size / 2;
  return `<svg class="ring ${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle class="ring-track" cx="${m}" cy="${m}" r="${r}" stroke-width="${stroke}"/>
    <circle class="ring-val" cx="${m}" cy="${m}" r="${r}" stroke-width="${stroke}" stroke="${color}" stroke-dasharray="${c}" style="--c:${c};stroke-dashoffset:${off}" transform="rotate(-90 ${m} ${m})"/>
  </svg>`;
}

/* ---------- DOM patching ----------
   Views return HTML strings. Instead of replacing the DOM (which would restart
   animations and drop focus), we morph the existing tree into the new one. */
const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') : null);

function syncNode(a, b) {
  if (a.nodeType !== 1) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  if (a.hasAttribute('data-live')) return; // owned by a pointer handler; leave it alone
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  const tag = a.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (a === document.activeElement) return;
    if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked');
    else if (tag === 'TEXTAREA') { if (a.value !== b.value) a.value = b.value; }
    else if (b.hasAttribute('value') && a.value !== b.getAttribute('value')) a.value = b.getAttribute('value');
    return;
  }
  morph(a, b);
  if (tag === 'SELECT' && a !== document.activeElement) {
    const sel = b.querySelector('option[selected]');
    if (sel) a.value = sel.value;
  }
}

export function morph(from, to) {
  const next = new Set();
  for (const n of to.childNodes) { const k = keyOf(n); if (k) next.add(k); }
  const old = new Map();
  for (const n of from.childNodes) { const k = keyOf(n); if (k) old.set(k, n); }

  let cur = from.firstChild;
  for (const t of [...to.childNodes]) {
    // Drop keyed nodes that no longer exist.
    while (cur) {
      const k = keyOf(cur);
      if (!k || next.has(k)) break;
      const dead = cur; cur = cur.nextSibling; dead.remove();
    }
    const key = keyOf(t);
    if (key) {
      const m = old.get(key);
      if (m && m.tagName === t.tagName) {
        if (m === cur) cur = cur.nextSibling; else from.insertBefore(m, cur);
        syncNode(m, t);
        continue;
      }
    } else if (cur && cur.nodeType === t.nodeType && !keyOf(cur) && (t.nodeType !== 1 || cur.tagName === t.tagName)) {
      const m = cur; cur = cur.nextSibling;
      syncNode(m, t);
      continue;
    }
    if (t.nodeType === 1) t.classList.add('is-new'); // newly inserted: plays the enter animation
    from.insertBefore(t, cur);
  }
  while (cur) { const dead = cur; cur = cur.nextSibling; dead.remove(); }
}

const parse = (html) => {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.replace(/>\s+</g, '><').trim();
  return tpl.content;
};
export const setHTML = (root, html) => root.replaceChildren(parse(html));

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Morph `root` to `html`, sliding any [data-flip] element that changed position. */
export function patch(root, html) {
  const before = new Map();
  if (!reduceMotion.matches) for (const el of root.querySelectorAll('[data-flip]')) before.set(el, el.getBoundingClientRect());
  morph(root, parse(html));
  for (const [el, a] of before) {
    if (!el.isConnected) continue;
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

/* ---------- haptics ----------
   Android: Vibration API. iOS has none, but toggling a native switch input
   produces the system tick on iOS 17.4+, so we click a hidden one. */
let hapticLabel;
export function haptic(ms = 8) {
  try {
    if (navigator.vibrate) { navigator.vibrate(ms); return; }
    if (!hapticLabel) {
      hapticLabel = document.createElement('label');
      hapticLabel.setAttribute('aria-hidden', 'true');
      hapticLabel.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none';
      hapticLabel.innerHTML = '<input type="checkbox" switch tabindex="-1">';
      document.body.appendChild(hapticLabel);
    }
    hapticLabel.click();
  } catch {}
}

/* ---------- toast ---------- */
let toastEl, toastTimer;
export function toast(msg, { action, onAction } = {}) {
  clearTimeout(toastTimer);
  toastEl?.remove();
  const el = (toastEl = document.createElement('div'));
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  const dismiss = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 320); };
  if (action) el.querySelector('button').onclick = () => { onAction?.(); haptic(); dismiss(); };
  document.body.appendChild(el);
  el.offsetHeight; // commit the start state so the transition runs
  el.classList.add('show');
  toastTimer = setTimeout(dismiss, action ? 5200 : 2600);
}

/* ---------- sheet (bottom sheet on phones, dialog on desktop) ---------- */
let sheet = null;

// Keep sheets above the on-screen keyboard.
const vv = window.visualViewport;
function syncKeyboard() {
  if (!vv) return;
  const kb = vv.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  document.documentElement.style.setProperty('--kb', (kb > 60 ? kb : 0) + 'px');
}
vv?.addEventListener('resize', syncKeyboard);
vv?.addEventListener('scroll', syncKeyboard);

export function closeSheet() {
  if (!sheet) return;
  const { root, prevFocus, opts } = sheet;
  sheet = null;
  root.classList.remove('open');
  root.classList.add('closing');
  document.activeElement?.blur?.();
  setTimeout(() => root.remove(), 360);
  opts.onClose?.();
  if (prevFocus?.isConnected && matchMedia('(hover: hover)').matches) prevFocus.focus({ preventScroll: true });
}

export function openSheet(opts) {
  if (sheet) { sheet.root.remove(); sheet = null; }
  const { title, body, submit = 'Save', cancel = 'Cancel', danger, onSubmit, onDanger } = opts;
  const root = document.createElement('div');
  root.className = 'sheet-root';
  root.innerHTML = `
    <div class="sheet-scrim" data-sheet-close></div>
    <form class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate autocomplete="off">
      <div class="sheet-grab" data-sheet-drag><i></i></div>
      <header class="sheet-head" data-sheet-drag>
        <h2>${esc(title)}</h2>
        <button type="button" class="icon-btn" data-sheet-close aria-label="Close">${icon('x')}</button>
      </header>
      <div class="sheet-body">${body}</div>
      <footer class="sheet-foot">
        ${danger ? `<button type="button" class="btn danger" data-sheet-danger>${icon('trash')}<span>${esc(danger)}</span></button>` : ''}
        <span class="grow"></span>
        ${cancel ? `<button type="button" class="btn ghost" data-sheet-close>${esc(cancel)}</button>` : ''}
        ${submit ? `<button type="submit" class="btn primary">${esc(submit)}</button>` : ''}
      </footer>
    </form>`;
  const form = $('form', root);
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-sheet-close]')) closeSheet();
    else if (e.target.closest('[data-sheet-danger]')) { closeSheet(); onDanger?.(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (onSubmit?.(Object.fromEntries(new FormData(form)), form) === false) return;
    haptic();
    closeSheet();
  });
  bindSheetDrag(root, $('.sheet', root));
  document.body.appendChild(root);
  sheet = { root, opts, prevFocus: document.activeElement };
  root.offsetHeight;
  root.classList.add('open');
  // Focus synchronously, inside the tap, so iOS raises the keyboard.
  const af = $('[data-autofocus]', root);
  if (af) af.focus({ preventScroll: true });
  syncKeyboard();
  return root;
}

function bindSheetDrag(root, panel) {
  let y0 = null, dy = 0, t0 = 0;
  root.addEventListener('touchstart', (e) => {
    if (!e.target.closest('[data-sheet-drag]') || e.target.closest('button')) return;
    y0 = e.touches[0].clientY; dy = 0; t0 = e.timeStamp;
    panel.style.transition = 'none';
  }, { passive: true });
  root.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    panel.style.transform = `translate3d(0,${dy}px,0)`;
  }, { passive: true });
  const end = (e) => {
    if (y0 == null) return;
    const fast = dy / Math.max(1, e.timeStamp - t0) > 0.55;
    y0 = null;
    panel.style.transition = '';
    panel.style.transform = '';
    if (dy > 110 || (fast && dy > 24)) closeSheet();
  };
  root.addEventListener('touchend', end);
  root.addEventListener('touchcancel', end);
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet) closeSheet(); });

/** Mark a field invalid (shake + focus) and keep the sheet open. */
export function invalid(form, name) {
  const el = form.elements[name];
  const field = el?.closest?.('.field') || el;
  if (field) {
    field.classList.remove('shake');
    field.offsetHeight;
    field.classList.add('shake');
  }
  el?.focus?.();
  return false;
}

export function confirmSheet({ title, message, confirm = 'Confirm' }) {
  return new Promise((resolve) => {
    let ok = false;
    openSheet({
      title, submit: confirm,
      body: `<p class="sheet-text">${esc(message)}</p>`,
      onSubmit: () => { ok = true; },
      onClose: () => setTimeout(() => resolve(ok)),
    });
    $('.sheet .btn.primary')?.classList.add('danger-solid');
  });
}

/** Copy text to the clipboard and say so. */
export async function copyText(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }
  haptic();
  toast(done);
}

/** Ask the person to choose one of a few options. Resolves to the chosen value, or null if they back out. */
export function chooseSheet({ title, message, options, submit = 'Continue' }) {
  return new Promise((resolve) => {
    let picked = null;
    openSheet({
      title, submit,
      body: `<p class="sheet-text">${esc(message)}</p><div class="choices">${options.map(([value, label, about], i) => `<label class="choice">
        <input type="radio" name="choice" value="${esc(value)}" ${i === 0 ? 'checked' : ''}><span><b>${esc(label)}</b><small>${esc(about)}</small></span></label>`).join('')}</div>`,
      onSubmit: (d) => { picked = d.choice || null; },
      onClose: () => setTimeout(() => resolve(picked)),
    });
  });
}

/** The Google "G", for the sign-in button. */
export const GOOGLE_G = '<svg class="g-mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z"/><path fill="#4285F4" d="M46.980 24.550c0-1.570-.150-3.090-.380-4.550H24v9.020h12.940c-.580 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z"/><path fill="#FBBC05" d="M10.530 28.590c-.480-1.450-.760-2.990-.760-4.590s.270-3.140.760-4.590l-7.980-6.190C.920 16.460 0 20.120 0 24c0 3.880.920 7.540 2.560 10.780l7.970-6.190z"/><path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z"/></svg>';

/* ---------- form bits ---------- */
export const seg = (name, options, value) => `<div class="seg" role="radiogroup">${options
  .map(([v, label]) => `<label><input type="radio" name="${name}" value="${esc(v)}" ${String(v) === String(value) ? 'checked' : ''}><span>${esc(label)}</span></label>`)
  .join('')}</div>`;

export const SWATCHES = ['#3DDBC8', '#6FA8FF', '#A891FF', '#FB7A8E', '#F4B352', '#4FD58A', '#F58A5B', '#E879C9'];
export const swatches = (name, value) => `<div class="swatches" role="radiogroup">${SWATCHES
  .map((c) => `<label><input type="radio" name="${name}" value="${c}" ${c === value ? 'checked' : ''}><span style="--sw:${c}"></span></label>`)
  .join('')}</div>`;

export const empty = (ic, title, text, action = '') => `<div class="empty"><div class="empty-ic">${icon(ic)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`;

/* ---------- page parts (see css/app.css: .panel, .strip, .meter, .pick) ---------- */
export const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 12.6 3.6 3.6 7.4-8.2"/></svg>';
export const meter = (value, over = false, cls = '') => `<div class="meter ${over ? 'over' : ''} ${cls}"><i style="transform:scaleX(${clamp(value || 0).toFixed(3)})"></i></div>`;
/** A titled box. `aside` sits at the right of the title bar. */
export const panel = (title, aside, body, cls = '', attrs = '') => `<section class="panel ${cls}" ${attrs}><header class="ph"><h3>${title}</h3><span class="sp"></span>${aside || ''}</header>${body}</section>`;
/** One headline figure inside a .strip. Give `href` or `action` to make it pressable. */
export function cell({ k, v, n = '', href, action, data = '', bar = null, over = false, ic = '', cls = '' }) {
  const tag = href ? 'a' : action ? 'button' : 'div';
  return `<${tag} class="cell ${cls}" ${href ? `href="${href}"` : ''} ${action ? `data-action="${action}" ${data}` : ''}>
    <span class="k"><span>${k}</span>${ic ? icon(ic) : ''}</span><span class="v">${v}</span>${n ? `<span class="n">${n}</span>` : ''}${bar == null ? '' : meter(bar, over)}</${tag}>`;
}
/** Pick one of a few: options are [value, label, count?]. */
export const pick = (action, name, options, value, label = '') => `<div class="pick" role="tablist" ${label ? `aria-label="${label}"` : ''}>${options
  .map(([v, text, n]) => `<button role="tab" aria-selected="${String(v) === String(value)}" class="${String(v) === String(value) ? 'on' : ''}" data-action="${action}" data-${name}="${esc(v)}">${esc(text)}${n == null ? '' : `<i>${n}</i>`}</button>`).join('')}</div>`;
