// Library views used inside the editor panels: "My library" (Media tool) and "My b-roll" (B-roll tool).
import { h, fmtDur, fmtBytes } from '../util.js';
import { icon } from './icons.js';
import { Library } from '../library.js';

const FILTERS = [['all', 'All'], ['video', 'Video'], ['image', 'Photos'], ['audio', 'Audio'], ['bro', 'B-roll']];

/** mode 'all' shows everything with filters; mode 'bro' shows only items tagged b-roll and adds new files as b-roll. */
export function libraryView(app, state, mode = 'all') {
  const wrap = h('div'); const grid = h('div.grid.g3'); const note = h('div.hint');
  const filter = (state['libf_' + mode] ||= 'all');
  const accept = mode === 'bro' ? 'video/*,image/*' : 'video/*,image/*,audio/*';
  const pick = h('input', { type: 'file', accept, multiple: true, hidden: true, on: { change: async (e) => { const fs = [...e.target.files]; e.target.value = ''; await addFiles(fs); } } });
  const addFiles = async (fs) => {
    if (!fs.length) return; let n = 0;
    app.toast(`Saving ${fs.length} file${fs.length > 1 ? 's' : ''} to your library…`, '', 1800);
    await Library.add(app, fs, { bro: mode === 'bro', onEach: (r, err, f) => { if (r) n++; else app.toast(err?.message || `Could not read ${f?.name}`, 'err', 4000); } });
    if (n) app.toast(`${n} saved to your library`, 'ok'); app.refreshPanel();
  };
  const drop = h('button.drop', { type: 'button', on: { click: () => pick.click() } }, h('div.up', icon('upload', 24)), h('b', mode === 'bro' ? 'Add your own b-roll' : 'Add to your library'), h('span', mode === 'bro' ? 'Clips and photos you shoot or own. They stay on this device, in your account.' : 'Saved to your account, ready in every project.'));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); }); drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
  wrap.append(pick, drop);
  if (mode === 'all') wrap.append(h('div.chips', ...FILTERS.map(([id, n]) => h('button.chip' + (filter === id ? '.on' : ''), { type: 'button', on: { click: () => { state['libf_' + mode] = id; app.refreshPanel(); } } }, n))));
  wrap.append(grid, note);

  Library.list().then((all) => {
    const items = all.filter((a) => (mode === 'bro' ? a.bro : filter === 'all' ? true : filter === 'bro' ? a.bro : a.kind === filter));
    const bytes = all.reduce((s, a) => s + (a.size || 0), 0);
    if (!items.length) { grid.replaceWith(h('div.empty.tiny', mode === 'bro' ? 'Your b-roll appears here. Tag any library clip as b-roll with the tag button.' : 'Nothing here yet.')); return; }
    note.textContent = `${all.length} item${all.length === 1 ? '' : 's'} · ${fmtBytes(bytes)} on this device. Included in your account backup.`;
    for (const a of items) {
      const im = h('div.im.sq');
      if (a.kind === 'audio') { im.style.background = 'linear-gradient(135deg,#12403a,#0d2a2a)'; im.append(h('div', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#7cf5c8' } }, icon('audio', 26))); }
      else if (a.thumb) im.style.backgroundImage = `url(${a.thumb})`;
      const mini = (title, ic, fn, pos, on) => h('span.libbtn' + (on ? '.on' : ''), { role: 'button', tabindex: 0, title, style: pos, on: { click: (e) => { e.stopPropagation(); fn(); }, keydown: (e) => { if (e.key === 'Enter') { e.stopPropagation(); fn(); } } } }, icon(ic, 13));
      const card = h('button.card', { type: 'button', title: 'Add to timeline', on: { click: async () => {
        try { if (a.kind === 'audio') { const m = await Library.toProject(app, a); app.store.addAudio(m, {}); app.toast('Added', 'ok'); } else { await Library.use(app, a, { broll: mode === 'bro' || a.bro }); app.toast('Added to the end of your timeline', 'ok'); } if (app.isMobile) app.closeSheets(); } catch (e) { console.error(e); app.toast('Could not add that file', 'err'); }
      } } }, im, h('span.tag', a.kind === 'image' ? 'PHOTO' : fmtDur(a.duration || 0)), h('span.add', icon('plus', 15)), h('div.lb', a.name));
      if (a.kind !== 'audio') card.append(mini(a.bro ? 'Remove b-roll tag' : 'Tag as b-roll', 'broll', async () => { await Library.update(a.id, { bro: !a.bro }); app.refreshPanel(); }, { right: '6px', top: '6px' }, a.bro));
      card.append(mini('Delete from library', 'trash', async () => { await Library.remove(a.id); app.toast('Removed from your library'); app.refreshPanel(); }, { left: '6px', top: '6px' }));
      grid.append(card);
    }
  });
  return wrap;
}
