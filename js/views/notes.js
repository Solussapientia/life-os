// Notes: a list on the left, the note you picked on the right. On a phone the list opens the editor directly.
import { state, update, uid, dateKey, fmtDay, removeWithUndo } from '../store.js';
import { esc, icon, openSheet, invalid, empty } from '../ui.js';

function noteSheet(n) {
  const isNew = !n;
  const v = n || { title: '', body: '', pinned: false };
  openSheet({
    title: isNew ? 'New note' : 'Edit note',
    submit: 'Save',
    danger: isNew ? null : 'Delete',
    body: `
      <label class="field"><span>Title</span><input name="title" value="${esc(v.title)}" placeholder="Untitled" enterkeyhint="next" ${isNew ? 'data-autofocus' : ''}></label>
      <label class="field"><span>Note</span><textarea name="body" rows="10" placeholder="Write anything…">${esc(v.body)}</textarea></label>
      <label class="switch"><input type="checkbox" name="pinned" ${v.pinned ? 'checked' : ''}><i></i><span>Keep at the top</span></label>`,
    onSubmit(d, form) {
      const title = d.title.trim(), body = d.body.trim();
      if (!title && !body) return invalid(form, 'title');
      const fields = { title: title || body.split('\n')[0].slice(0, 60), body, pinned: !!d.pinned, updatedAt: Date.now() };
      const id = n?.id || uid();
      update((s) => {
        if (isNew) s.notes.push({ id, ...fields });
        else Object.assign(n, fields);
      });
      open = id;
    },
    onDanger: () => removeWithUndo('notes', n, 'Note deleted'),
  });
}

let q = '';      // search text
let open = null; // id of the note being read
const phone = matchMedia('(max-width: 900px)');
const words = (n) => (n.body.trim() ? n.body.trim().split(/\s+/).length : 0);
const when = (n) => fmtDay(dateKey(new Date(n.updatedAt)));

export default {
  title: () => 'Notes',
  render() {
    const every = [...state.notes].sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
    const add = `<button class="btn primary" data-action="note-new">${icon('plus')}<span>New note</span></button>`;
    if (!every.length) return `<section class="panel">${empty('note', 'No notes yet', 'A place for ideas, plans and things to remember.', add)}</section>`;

    const needle = q.trim().toLowerCase();
    const found = needle ? every.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(needle)) : every;
    const cur = found.find((n) => n.id === open) || found[0] || null;

    return `
      <div class="head">
        <form class="add box" data-form="note-search" role="search">
          ${icon('search')}<input name="q" value="${esc(q)}" placeholder="Search ${every.length} note${every.length === 1 ? '' : 's'}, then press Enter" aria-label="Search notes" enterkeyhint="search" autocomplete="off">
          ${needle ? `<button class="btn ghost sm" type="button" data-action="note-search-clear">Clear</button>` : '<kbd>↵</kbd>'}
        </form>
        ${add}
      </div>
      <div class="cols left stretch">
        <section class="panel note-list">
          ${needle ? `<div class="sub">${found.length} of ${every.length} match</div>` : ''}
          ${found.map((n) => `<button class="r ${cur && n.id === cur.id ? 'on' : ''}" data-key="note-${n.id}" data-flip data-action="note-open" data-id="${n.id}">
            <b>${n.pinned ? icon('pin') : ''}<span>${esc(n.title)}</span></b>
            <small>${esc(when(n))} · ${esc(n.body.replace(/\s+/g, ' ').slice(0, 90)) || 'Empty'}</small>
          </button>`).join('') || `<p class="none">Nothing matches “${esc(q.trim())}”.</p>`}
        </section>
        <section class="panel reader" data-key="reader">
          ${cur ? `<header class="ph"><h3>${esc(when(cur))} · ${words(cur)} word${words(cur) === 1 ? '' : 's'}</h3><span class="sp"></span>
              <button class="btn sm" data-action="note-pin" data-id="${cur.id}">${icon('pin')}<span>${cur.pinned ? 'Unpin' : 'Pin'}</span></button>
              <button class="btn sm" data-action="note-edit" data-id="${cur.id}">Edit</button></header>
            <div class="pb"><h2>${esc(cur.title)}</h2><div class="body">${esc(cur.body) || '<span class="faint">This note is empty.</span>'}</div></div>`
            : `<p class="none">Pick a note on the left.</p>`}
        </section>
      </div>`;
  },
  actions: {
    'note-new': () => noteSheet(null),
    'note-search-clear'() { q = ''; update(() => {}); },
    'note-edit'(el) { const n = state.notes.find((x) => x.id === el.dataset.id); if (n) noteSheet(n); },
    'note-open'(el) {
      const n = state.notes.find((x) => x.id === el.dataset.id);
      if (!n) return;
      if (phone.matches) return noteSheet(n);
      open = n.id;
      update(() => {});
    },
    'note-pin'(el) { const n = state.notes.find((x) => x.id === el.dataset.id); if (n) update(() => { n.pinned = !n.pinned; }); },
  },
  forms: {
    'note-search'(form, d) { q = d.q || ''; update(() => {}); },
  },
};
