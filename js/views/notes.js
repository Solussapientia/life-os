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

export default {
  title: () => 'Notes',
  render() {
    const notes = [...state.notes].sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
    return `
      <div class="page-head">
        <p>${notes.length ? `<b>${notes.length}</b> note${notes.length === 1 ? '' : 's'}` : 'Ideas, plans and things to remember'}</p>
        <button class="btn primary" data-action="note-new" aria-label="New note">${icon('plus')}<span>New note</span></button>
      </div>
      ${notes.length ? `<div class="notes">${notes.map((n) => `<button class="card note" data-key="note-${n.id}" data-flip data-action="note-edit" data-id="${n.id}">
        <span class="note-top"><h3>${esc(n.title)}</h3>${n.pinned ? icon('pin', 'pinned') : ''}</span>
        <span class="note-body">${esc(n.body.slice(0, 280))}</span>
        <span class="muted">${esc(fmtDay(dateKey(new Date(n.updatedAt))))}</span>
      </button>`).join('')}</div>` : `<div class="card">${empty('note', 'Capture your first note', 'A quiet place for ideas, meeting notes and plans.',
        `<button class="btn primary" data-action="note-new" aria-label="New note">${icon('plus')}<span>New note</span></button>`)}</div>`}`;
  },
  actions: {
    'note-new': () => noteSheet(null),
    'note-edit'(el) { const n = state.notes.find((x) => x.id === el.dataset.id); if (n) noteSheet(n); },
  },
};
