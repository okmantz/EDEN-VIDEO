// Per-account media library. Files are stored in this browser's IndexedDB under the signed-in account,
// so they are there in every project and are included in the account backup.
import { uid } from './util.js';
import { idbPut, idbDel, idbAll, idbGet, Storage } from './media.js';
import { currentUid } from './session.js';

const mine = (a) => (a.uid || null) === (currentUid() || null);
export const Library = {
  async list() { return (await idbAll('assets')).filter(mine).sort((a, b) => b.added - a.added); },
  async get(id) { const a = await idbGet('assets', id); return a && mine(a) ? a : null; },
  async remove(id) { const a = await Library.get(id); if (a) await idbDel('assets', id); },
  async update(id, patch) { const a = await Library.get(id); if (a) await idbPut('assets', { ...a, ...patch }); },

  /** Add files. `bro` tags them as personal b-roll. Reads metadata and makes a small thumbnail. */
  async add(app, files, { bro = false, onEach = () => {} } = {}) {
    const out = []; const keep = app.lib.pid;
    app.lib.pid = null; // import without attaching the file to the open project
    try {
      for (const f of files) {
        try {
          const m = await app.lib.importFile(f);
          let thumb = '';
          if (m.kind !== 'audio') { try { const t = await app.lib.thumbs(m, 1, 120); if (t[0]) thumb = t[0].canvas.toDataURL('image/jpeg', 0.7); } catch { /* thumbnail is optional */ } }
          const rec = { id: uid('ast'), uid: currentUid() || null, name: m.name, fileName: f.name, mime: f.type || '', kind: m.kind, bro: bro && m.kind !== 'audio', added: Date.now(), size: f.size, duration: m.duration, w: m.w, h: m.h, hasAudio: !!m.hasAudio, thumb, blob: f };
          await idbPut('assets', rec); out.push(rec); onEach(rec);
        } catch (e) { console.warn('library add failed', e); onEach(null, e, f); }
      }
    } finally { app.lib.pid = keep; }
    return out;
  },

  /** Save media that is already in the open project. */
  async addFromProject(app, m, { bro = false } = {}) {
    const blob = app.lib.blobs.get(m.id) || await Storage.getBlob(m.id); if (!blob) throw new Error('That file is no longer on this device.');
    let thumb = ''; if (m.kind !== 'audio') { try { const t = await app.lib.thumbs(m, 1, 120); if (t[0]) thumb = t[0].canvas.toDataURL('image/jpeg', 0.7); } catch { /* optional */ } }
    const rec = { id: uid('ast'), uid: currentUid() || null, name: m.name, fileName: m.name, mime: blob.type || '', kind: m.kind, bro: bro && m.kind !== 'audio', added: Date.now(), size: blob.size, duration: m.duration, w: m.w, h: m.h, hasAudio: !!m.hasAudio, thumb, blob };
    await idbPut('assets', rec); return rec;
  },

  /** Bring a library item into the open project and return its media record. */
  async toProject(app, a) {
    const file = new File([a.blob], a.fileName || a.name, { type: a.mime || a.blob.type });
    return app.lib.importFile(file);
  },

  async use(app, a, { broll = false } = {}) {
    const m = await Library.toProject(app, a); const c = app.store.appendMedia(m);
    if (broll) app.store.commit(() => { if (m.kind === 'video') c.dur = Math.min(c.dur, 8); else if (m.kind === 'image') { c.dur = 5; c.kf = { s: [{ t: 0, v: 1, e: 'inout' }, { t: 5, v: 1.1, e: 'inout' }] }; } });
    app.timeline.fit(); app.engine.seek(0); return m;
  },
};
