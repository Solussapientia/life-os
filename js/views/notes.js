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
      <label class="field"><span>Note</span><textarea name="body" rows="9" placeholder="Write anything…">${esc(v.body)}</textarea></label>
      <label class="switch"><input type="checkbox" name="pinned" ${v.pinned ? 'checked' : ''}><i></i><span>Pin to top</span></label>`,
    onSubmit(d, form) {
      const title = d.title.trim(), body = d.body.trim();
      if (!title && !body) return invalid(form, 'title');
      const fields = { title: title || body.split('\n')[0].slice(0, 60), body, pinned: !!d.pinned, updatedAt: Date.now() };
      update((s) => {
        if (isNew) s.notes.push({ id: uid(), ...fields });
        else Object.assign(n, fields);
      });
    },
    onDanger: () => removeWithUndo('notes', n, 'Note deleted'),
  });
}

let q = ''; // search text

export default {
  title: () => 'Notes',
  render() {
    const every = [...state.notes].sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
    const needle = q.trim().toLowerCase();
    const notes = needle ? every.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(needle)) : every;
    const card = (n) => `<button class="card note" data-key="note-${n.id}" data-flip data-action="note-edit" data-id="${n.id}">
        <span class="note-top"><h3>${esc(n.title)}</h3>${n.pinned ? icon('pin', 'pinned') : ''}</span>
        <span class="note-body">${esc(n.body.slice(0, 280))}</span>
        <span class="muted">${esc(fmtDay(dateKey(new Date(n.updatedAt))))} · ${n.body.trim() ? n.body.trim().split(/\s+/).length : 0} words</span>
      </button>`;
    const pinned = notes.filter((n) => n.pinned), rest = notes.filter((n) => !n.pinned);
    const block = (label, list) => (list.length ? `${pinned.length && rest.length ? `<h3 class="group-title">${label}<span>${list.length}</span></h3>` : ''}<div class="notes">${list.map(card).join('')}</div>` : '');
    return `
      <div class="toolbar">
        <form class="quick" data-form="note-search" role="search">
          ${icon('search')}
          <input name="q" value="${esc(q)}" placeholder="Search ${every.length} note${every.length === 1 ? '' : 's'} and press Enter" aria-label="Search notes" enterkeyhint="search" autocomplete="off">
          ${needle ? `<button class="btn ghost sm" type="button" data-action="note-search-clear">Clear</button>` : ''}
        </form>
        <button class="btn primary" data-action="note-new" aria-label="New note">${icon('plus')}<span>New note</span></button>
      </div>
      ${needle ? `<p class="muted note-line pad">${notes.length} of ${every.length} match “${esc(q.trim())}”</p>` : ''}
      ${notes.length ? block('Pinned', pinned) + block('Everything else', rest)
        : every.length ? `<div class="card">${empty('search', 'No notes match', 'Try a different word, or clear the search.')}</div>`
        : `<div class="card">${empty('note', 'Capture your first note', 'A quiet place for ideas, meeting notes and plans.',
        `<button class="btn primary" data-action="note-new" aria-label="New note">${icon('plus')}<span>New note</span></button>`)}</div>`}`;
  },
  actions: {
    'note-new': () => noteSheet(null),
    'note-search-clear'() { q = ''; update(() => {}); },
    'note-edit'(el) { const n = state.notes.find((x) => x.id === el.dataset.id); if (n) noteSheet(n); },
  },
  forms: {
    'note-search'(form, d) { q = d.q || ''; update(() => {}); },
  },
};
