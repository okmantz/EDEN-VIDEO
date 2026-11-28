// Screens for saving, listing and using your own templates.
import { h, fmtDur } from '../util.js';
import { icon } from './icons.js';
import { UserTemplates } from '../usertpl.js';

export function saveTemplateDialog(app) {
  const p = app.store.project;
  if (!p.tracks.some((t) => t.clips.length)) { app.toast('Add something to the timeline first', 'err'); return; }
  const name = h('input.field', { value: p.name, maxlength: 60, 'aria-label': 'Template name' });
  const note = h('input.field', { placeholder: 'Optional note, e.g. "Use for Friday recaps"', maxlength: 120, 'aria-label': 'Note' });
  const slots = p.tracks.flatMap((t) => t.clips).filter((c) => (c.kind === 'video' || c.kind === 'image') && c.mediaId && !p.media[c.mediaId]?.builtin).length;
  app.modal({ title: 'Save as template', lead: `Keeps the timing, text, effects, transitions, built-in music and beat markers. Your ${slots} photo/video clip${slots === 1 ? '' : 's'} become empty slots you fill next time. Your own audio files are not stored in templates.`,
    body: h('div', name, h('div', { style: { height: '8px' } }), note), dismiss: true,
    actions: [{ label: 'Cancel', ghost: true }, { label: 'Save template', primary: true, onClick: async () => {
      try { const r = await UserTemplates.saveFrom(app, { name: name.value, note: note.value }); app.toast(`Saved “${r.name}” to My templates`, 'ok'); } catch (e) { console.error(e); app.toast('Could not save the template', 'err'); } } }] });
}

export function useTemplateDialog(app, tpl) {
  const files = new Array(tpl.slots.length).fill(null);
  const list = h('div.slots');
  const accept = 'video/*,image/*,.mp4,.mov,.m4v,.webm,.jpg,.jpeg,.png,.webp,.heic';
  const draw = () => list.replaceChildren(...tpl.slots.map((s, i) => h('div.slot' + (files[i] ? '.has' : ''), { tabindex: 0, role: 'button', on: { click: () => one(i) } },
    h('div.sth', icon(files[i] ? 'check' : 'image', 18)), h('div.st', h('b', `${i + 1}. ${s.label}`), h('small', files[i] ? files[i].name : `${s.kind === 'image' ? 'Photo' : 'Clip'} · ${fmtDur(s.dur)}`)), h('span.add', icon('plus', 16)))));
  const pick = (multiple, cb) => { const inp = h('input', { type: 'file', accept, multiple, hidden: true, on: { change: (e) => { const fs = [...e.target.files]; inp.remove(); if (fs.length) cb(fs); } } }); document.body.append(inp); inp.click(); };
  const one = (i) => pick(false, (fs) => { files[i] = fs[0]; draw(); });
  const many = () => pick(true, (fs) => { const empty = files.map((f, i) => (f ? -1 : i)).filter((i) => i >= 0); fs.slice(0, empty.length).forEach((f, k) => { files[empty[k]] = f; }); draw(); });
  draw();
  const m = app.modal({ title: tpl.name, lead: tpl.slots.length ? 'Add your clips in order. Anything you leave empty gets a placeholder scene you can swap later.' : 'This template has no clip slots. It will open with your text, timing and effects ready.', wide: true, dismiss: true,
    body: h('div', tpl.slots.length ? h('button.btn.sm', { type: 'button', on: { click: many } }, icon('upload', 15), h('span', ' Choose several clips at once')) : null, list),
    actions: [{ label: 'Cancel', ghost: true }, { label: 'Create video', primary: true, onClick: async () => {
      m.close?.();
      try { app.toast('Building your video…', '', 2500); const r = await UserTemplates.build(app, tpl, files); app.toast(`${r.filled} of ${r.total} slots filled`, 'ok'); } catch (e) { console.error(e); app.toast('Could not build from that template', 'err'); }
      return false; } }] });
}

/** A section for the Templates tab. Resolves to null when you have none yet. */
export async function myTemplatesSection(app, go) {
  const list = await UserTemplates.list();
  const wrap = h('section.mytpl', h('div.sub', `My templates · ${list.length}`));
  if (!list.length) { wrap.append(h('div.empty.tiny', 'Open any project, tap Studio, then “Save as template”. It shows up here.')); return wrap; }
  const grid = h('div.tgrid');
  for (const t of list) {
    grid.append(h('div.tpl.mine', { tabindex: 0 },
      h('div.tpl-thumb', { style: { aspectRatio: String((t.snap.canvas.w || 9) / (t.snap.canvas.h || 16)), maxHeight: '220px', background: 'linear-gradient(135deg,#17202b,#0b0f15)', display: 'grid', placeItems: 'center', color: '#9fb2c6' } }, icon('templates', 26)),
      h('div.tpl-body', h('b', t.name), h('small', `${t.ratio} · ${fmtDur(t.duration)} · ${t.slots.length} slot${t.slots.length === 1 ? '' : 's'}${t.note ? ' · ' + t.note : ''}`),
        h('div.row', h('button.btn.sm.primary', { type: 'button', on: { click: () => useTemplateDialog(app, t) } }, 'Use'),
          h('button.btn.ghost.sm', { type: 'button', on: { click: () => { const n = h('input.field', { value: t.name }); app.modal({ title: 'Rename template', body: n, dismiss: true, actions: [{ label: 'Cancel', ghost: true }, { label: 'Save', primary: true, onClick: async () => { await UserTemplates.rename(t.id, n.value.trim() || t.name); go?.('templates'); } }] }); } } }, 'Rename'),
          h('button.btn.ghost.sm', { type: 'button', on: { click: () => app.modal({ title: 'Delete template?', lead: `“${t.name}” will be removed from your account.`, actions: [{ label: 'Cancel', ghost: true }, { label: 'Delete', primary: true, danger: true, onClick: async () => { await UserTemplates.remove(t.id); go?.('templates'); } }] }) } }, 'Delete')))));
  }
  wrap.append(grid); return wrap;
}
