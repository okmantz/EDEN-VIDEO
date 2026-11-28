// Project folders. A folder is a name, a colour and an optional parent; a project points at its folder with `folder`.
// Folders belong to the signed-in account and travel in its backup.
import { uid } from './util.js';
import { Storage, idbGet, idbPut } from './media.js';
import { currentUid } from './session.js';

export const FOLDER_COLORS = ['#7cf5c8', '#5fd0ff', '#9d8cff', '#ff8a3d', '#ff5d8f', '#ffd24a', '#34d399', '#cbd5e1'];
const key = () => 'folders:' + (currentUid() || 'local');
const load = async () => (await Storage.getMeta(key())) || [];
const save = (items) => Storage.setMeta(key(), items);

export const Folders = {
  list: load,
  async create(name, parent = null, color = null) {
    const items = await load(); const f = { id: uid('fld'), name: name.trim().slice(0, 40) || 'New folder', parent, color: color || FOLDER_COLORS[items.length % FOLDER_COLORS.length], created: Date.now() };
    items.push(f); await save(items); return f;
  },
  async update(id, patch) { const items = await load(); const f = items.find((x) => x.id === id); if (f) Object.assign(f, patch); await save(items); },
  /** Delete a folder. Its projects and sub-folders move up one level, so nothing is lost. */
  async remove(id) {
    const items = await load(); const f = items.find((x) => x.id === id); if (!f) return;
    for (const x of items) if (x.parent === id) x.parent = f.parent || null;
    await save(items.filter((x) => x.id !== id));
    for (const p of await Storage.listProjects()) if (p.folder === id) await Folders.move(p.id, f.parent || null);
  },
  async move(pid, folderId) { const r = await idbGet('projects', pid); if (r) await idbPut('projects', { ...r, folder: folderId || null }); },
  /** Is `id` inside `ancestor` (or the same)? Used to stop a folder being moved into itself. */
  inside(items, id, ancestor) { for (let cur = id, n = 0; cur && n < 50; n++) { if (cur === ancestor) return true; cur = items.find((x) => x.id === cur)?.parent; } return false; },
  path(items, id) { const out = []; for (let cur = id, n = 0; cur && n < 50; n++) { const f = items.find((x) => x.id === cur); if (!f) break; out.unshift(f); cur = f.parent; } return out; },
  async merge(incoming = []) { const items = await load(); let n = 0; for (const f of incoming) if (!items.some((x) => x.id === f.id)) { items.push(f); n++; } if (n) await save(items); return n; },
};
