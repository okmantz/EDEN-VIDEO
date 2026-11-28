// Projects tab: folders (nestable), search, sort, drag a project onto a folder, and "Move to folder" for touch screens.
import { h, fmtDur, fmtBytes } from '../util.js';
import { icon } from './icons.js';
import { Storage } from '../media.js';
import { Folders, FOLDER_COLORS } from '../folders.js';

export const ago = (t) => {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago';
  const d = Math.round(s / 86400); return d < 8 ? d + ' d ago' : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export function projCard(app, p, { draggable = false } = {}) {
  const open = () => app.openProject(p.id);
  const c = h('div.pcard', { tabindex: 0, role: 'button', 'aria-label': 'Open ' + p.name, draggable, on: { click: open, keydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } } },
    h('div.th', { style: p.thumb ? `--img:url("${p.thumb}")` : '' }, p.thumb ? h('div.pic') : icon('film', 28, 'ph-ic'), h('span.badge', p.duration ? fmtDur(p.duration) : 'Empty'), p.ratio ? h('span.badge.r', p.ratio) : null),
    h('button.more', { 'aria-label': 'Project options', on: { click: (e) => { e.stopPropagation(); app.projectMenu(p, e); } } }, icon('dots', 16)),
    h('div.meta', h('b', p.name), h('span', ago(p.updated))));
  if (draggable) { c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/eden-project', p.id); e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); }); c.addEventListener('dragend', () => c.classList.remove('dragging')); }
  return c;
}

/** Pick a destination. Calls back with a folder id, or null for "no folder". */
export async function moveToFolderDialog(app, p, done) {
  const items = await Folders.list(); const rows = [];
  const walk = (parent, depth) => { for (const f of items.filter((x) => (x.parent || null) === parent).sort((a, b) => a.name.localeCompare(b.name))) { rows.push([f, depth]); walk(f.id, depth + 1); } };
  walk(null, 0);
  const m = app.modal({ title: 'Move to folder', lead: `“${p.name}”`, dismiss: true, body: h('div.mvlist',
    h('button.mv' + (!p.folder ? '.on' : ''), { type: 'button', on: { click: async () => { await Folders.move(p.id, null); m.close(); done?.(); } } }, icon('home', 16), h('span', 'No folder')),
    ...rows.map(([f, d]) => h('button.mv' + (p.folder === f.id ? '.on' : ''), { type: 'button', style: { paddingLeft: 14 + d * 18 + 'px' }, on: { click: async () => { await Folders.move(p.id, f.id); m.close(); done?.(); } } }, h('i.fdot', { style: { background: f.color } }), h('span', f.name))),
    h('button.mv.new', { type: 'button', on: { click: () => { m.close(); folderDialog(app, { onSave: async (name, color) => { const f = await Folders.create(name, null, color); await Folders.move(p.id, f.id); done?.(); } }); } } }, icon('plus', 16), h('span', 'New folder…'))),
    actions: [{ label: 'Cancel', ghost: true }] });
}

export function folderDialog(app, { folder = null, parent = null, onSave }) {
  const name = h('input.field', { value: folder?.name || '', placeholder: 'Folder name', maxLength: 40, 'aria-label': 'Folder name' });
  let color = folder?.color || FOLDER_COLORS[0];
  const sw = h('div.swatches', ...FOLDER_COLORS.map((c) => h('button.sw' + (c === color ? '.on' : ''), { type: 'button', 'aria-label': c, style: { background: c }, on: { click: (e) => { color = c; sw.querySelectorAll('.sw').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on'); } } })));
  const m = app.modal({ title: folder ? 'Edit folder' : 'New folder', body: h('div', name, h('div', { style: { height: '12px' } }), sw), dismiss: true,
    actions: [{ label: 'Cancel', ghost: true }, { label: folder ? 'Save' : 'Create folder', primary: true, onClick: async () => { if (!name.value.trim()) return false; await onSave(name.value, color, parent); } }] });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') m.box.querySelector('.btn.primary')?.click(); });
  setTimeout(() => name.focus(), 60);
}

export async function viewProjects(app, createSheet) {
  const st = (app.projState ||= { folder: null, q: '', sort: 'recent' });
  const [all, folders, est] = await Promise.all([Storage.listProjects().catch(() => []), Folders.list(), Storage.estimate()]);
  // a folder that no longer exists sends you back to the top
  if (st.folder && !folders.some((f) => f.id === st.folder)) st.folder = null;
  const redraw = () => app.showHome('projects');
  app.statusRow = h('div.status-row');
  const install = h('div.install-card', h('div.ci', icon('phone', 22)), h('div', h('b', 'Install EDEN Studio'), h('span', 'Add it to your home screen for a full-screen app that works offline.')), h('button.btn.sm.primary', { on: { click: () => app.install() } }, 'Install'));
  app.installCard = install;

  const q = st.q.trim().toLowerCase();
  const sorter = { recent: (a, b) => b.updated - a.updated, oldest: (a, b) => a.updated - b.updated, name: (a, b) => a.name.localeCompare(b.name) }[st.sort];
  const here = (x) => (x.folder || null) === (st.folder || null);
  const projects = (q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all.filter(here)).sort(sorter);
  const subfolders = q ? [] : folders.filter((f) => (f.parent || null) === (st.folder || null)).sort((a, b) => a.name.localeCompare(b.name));
  const countIn = (id) => { const kids = folders.filter((f) => f.parent === id).map((f) => f.id); return all.filter((p) => p.folder === id).length + kids.reduce((n, k) => n + countIn(k), 0); };

  const crumbs = Folders.path(folders, st.folder);
  const bc = h('nav.crumbs', { 'aria-label': 'Folder path' }, h('button' + (!st.folder ? '.on' : ''), { type: 'button', on: { click: () => { st.folder = null; redraw(); } } }, icon('home', 14), 'All projects'),
    ...crumbs.flatMap((f, i) => [h('span.sep', icon('chevron', 12)), h('button' + (i === crumbs.length - 1 ? '.on' : ''), { type: 'button', on: { click: () => { st.folder = f.id; redraw(); } } }, f.name)]));

  const newFolder = () => folderDialog(app, { parent: st.folder, onSave: async (n, c, parent) => { await Folders.create(n, parent, c); redraw(); } });
  const folderCard = (f) => {
    const n = countIn(f.id);
    const card = h('div.fcard2', { tabindex: 0, role: 'button', 'aria-label': `Open folder ${f.name}`, style: `--fc:${f.color}`, on: { click: () => { st.folder = f.id; redraw(); }, keydown: (e) => { if (e.key === 'Enter') { st.folder = f.id; redraw(); } } } },
      h('div.fi', icon('folder', 22)), h('div.fm', h('b', f.name), h('span', `${n} project${n === 1 ? '' : 's'}`)),
      h('button.more', { 'aria-label': 'Folder options', on: { click: (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); app.menu(r.right - 190, r.bottom + 6, [
        { label: 'Rename or recolor', icon: 'pen', fn: () => folderDialog(app, { folder: f, onSave: async (nm, c) => { await Folders.update(f.id, { name: nm.trim(), color: c }); redraw(); } }) },
        { label: 'New folder inside', icon: 'plus', fn: () => folderDialog(app, { parent: f.id, onSave: async (nm, c, parent) => { await Folders.create(nm, parent, c); st.folder = f.id; redraw(); } }) }, '-',
        { label: 'Delete folder', icon: 'trash', danger: true, fn: () => app.modal({ title: 'Delete folder?', lead: `“${f.name}” will be removed. The ${n} project${n === 1 ? '' : 's'} inside move up one level. Nothing is deleted.`, actions: [{ label: 'Cancel', ghost: true }, { label: 'Delete folder', primary: true, danger: true, onClick: async () => { await Folders.remove(f.id); redraw(); } }] }) }]); } } }, icon('dots', 16)));
    card.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/eden-project')) { e.preventDefault(); card.classList.add('over'); } });
    card.addEventListener('dragleave', () => card.classList.remove('over'));
    card.addEventListener('drop', async (e) => { e.preventDefault(); card.classList.remove('over'); const pid = e.dataTransfer.getData('text/eden-project'); if (pid) { await Folders.move(pid, f.id); app.toast(`Moved to ${f.name}`, 'ok'); redraw(); } });
    return card;
  };

  const search = h('div.search.pj', icon('search', 16), h('input', { type: 'search', placeholder: 'Search projects', value: st.q, 'aria-label': 'Search projects', autocomplete: 'off', on: { input: (e) => { st.q = e.target.value; clearTimeout(st._t); st._t = setTimeout(() => { redraw().then?.(() => document.querySelector('.search.pj input')?.focus()); }, 220); } } }));
  const sort = h('select.field.sortsel', { 'aria-label': 'Sort projects', on: { change: (e) => { st.sort = e.target.value; redraw(); } } }, ...[['recent', 'Recent'], ['oldest', 'Oldest'], ['name', 'Name A–Z']].map(([v, n]) => h('option', { value: v, selected: st.sort === v }, n)));

  const inFolder = st.folder ? folders.find((f) => f.id === st.folder) : null;
  const empty = !projects.length && !subfolders.length;
  const body = empty
    ? h('div.empty.big', icon(q ? 'search' : 'film', 26), h('b', q ? 'No projects match' : inFolder ? 'This folder is empty' : 'No projects yet'),
      h('small', q ? 'Try a different name.' : inFolder ? 'Move projects here from their ⋯ menu, or drag them onto the folder.' : 'Try Edit for me or pick a template to get going.'),
      !q ? h('button.btn.primary', { on: { click: () => createSheet(app) } }, 'Create something') : null)
    : h('div', subfolders.length ? h('div.fgrid', subfolders.map(folderCard)) : null, projects.length ? h('div.pgrid', projects.map((p) => projCard(app, p, { draggable: true }))) : null);

  const v = h('div.view.v-proj',
    h('header.vh', h('div', h('h1', 'Projects'), h('p', all.length ? `${all.length} saved on this device · ${folders.length} folder${folders.length === 1 ? '' : 's'}` : 'Everything you make is saved here, automatically.')),
      h('div.vh-actions', h('button.btn.ghost', { on: { click: newFolder } }, icon('folder', 16), 'New folder'), h('button.btn.primary', { on: { click: () => createSheet(app) } }, icon('plus', 17), 'New'))),
    install,
    all.length || folders.length ? h('div.pj-bar', search, sort) : null,
    !q && (st.folder || folders.length) ? bc : null,
    body,
    est?.quota ? h('div.storage', h('div', `Local storage: ${fmtBytes(est.usage || 0)} used of ${fmtBytes(est.quota)}`), h('div.meter', h('i', { style: { width: Math.max(1, Math.min(100, ((est.usage || 0) / est.quota) * 100)) + '%' } })),
      h('small', 'Projects and media live in this browser. Clearing site data deletes them, so export videos you want to keep.')) : null,
    app.statusRow);
  app.refreshStatus(); app.updateInstallUI();
  return v;
}
