// Your own templates. Saving a project keeps its structure (timing, text, effects, transitions, music from the built-in
// library, canvas size and beat markers) and turns each photo or video clip into an empty slot you fill next time.
import { uid, deep } from './util.js';
import { idbPut, idbDel, idbAll, idbGet } from './media.js';
import { currentUid } from './session.js';
import { videoClip, end } from './model.js';

const mine = (t) => (t.uid || null) === (currentUid() || null);
export const UserTemplates = {
  async list() { return (await idbAll('usertpl')).filter(mine).sort((a, b) => b.created - a.created); },
  async get(id) { const t = await idbGet('usertpl', id); return t && mine(t) ? t : null; },
  async remove(id) { const t = await UserTemplates.get(id); if (t) await idbDel('usertpl', id); },
  async rename(id, name) { const t = await UserTemplates.get(id); if (t) await idbPut('usertpl', { ...t, name }); },

  /** Snapshot the open project as a template. */
  async saveFrom(app, { name, note = '' }) {
    const p = app.store.project;
    const snap = deep({ canvas: p.canvas, tracks: p.tracks, media: p.media, beats: p.beats, bpm: p.bpm, marks: p.marks });
    const slots = [];
    for (const tr of snap.tracks) {
      for (const c of tr.clips) {
        if (!c.mediaId) continue;
        const m = snap.media[c.mediaId];
        if (m?.builtin) continue; // built-in music and sound effects travel with the template
        if (c.kind === 'audio') { c.drop = true; continue; } // your own audio files are not stored in a template
        if (c.kind === 'video' || c.kind === 'image') { c.slot = slots.length + 1; slots.push({ clip: c.id, label: `Clip ${slots.length + 1}`, kind: c.kind, dur: +c.dur.toFixed(2), start: +c.start.toFixed(2) }); c.mediaId = null; }
      }
      tr.clips = tr.clips.filter((c) => !c.drop);
    }
    snap.media = Object.fromEntries(Object.entries(snap.media).filter(([, m]) => m.builtin));
    const rec = { id: uid('utpl'), uid: currentUid() || null, name: name.trim().slice(0, 60) || p.name, note: note.slice(0, 120), created: Date.now(), ratio: p.canvas.ratio, duration: +Math.max(0, ...snap.tracks.flatMap((t) => t.clips.map(end))).toFixed(1), slots, snap };
    await idbPut('usertpl', rec); return rec;
  },

  /** Build a new project from a template. `files` fill the slots in order; empty slots get a placeholder scene. */
  async build(app, tpl, files = []) {
    await app.createProject(tpl.ratio, tpl.name);
    const imported = [];
    for (let i = 0; i < tpl.slots.length; i++) { const f = files[i]; if (!f) { imported.push(null); continue; } try { imported.push(await app.lib.importFile(f)); } catch (e) { console.warn(e); imported.push(null); } }
    const snap = deep(tpl.snap);
    for (const m of Object.values(snap.media)) if (m.builtin) await app.bank.ensureBuiltin(m.id).catch(() => {});
    app.store.commit((p) => {
      p.canvas = snap.canvas; p.tracks = snap.tracks; p.media = { ...p.media, ...snap.media };
      if (snap.beats) p.beats = snap.beats; if (snap.bpm) p.bpm = snap.bpm; if (snap.marks) p.marks = snap.marks;
      for (const tr of p.tracks) for (let k = 0; k < tr.clips.length; k++) {
        const old = tr.clips[k]; if (!old.slot) continue;
        const m = imported[old.slot - 1];
        if (m) {
          const nc = videoClip(m, old.start); Object.assign(nc, deep(old), { kind: m.kind === 'image' ? 'image' : 'video', mediaId: m.id, name: m.name, in: 0 });
          if (m.kind === 'video') nc.dur = Math.min(old.dur, Math.max(0.3, (m.duration || old.dur) / (old.speed || 1)));
          delete nc.slot; p.media[m.id] = m; tr.clips[k] = nc;
        } else {
          Object.assign(old, { kind: 'gen', gen: 'skylinemist', name: 'Placeholder scene', mediaId: null }); delete old.slot;
        }
      }
    });
    app.timeline.fit(); app.engine.seek(0);
    return { filled: imported.filter(Boolean).length, total: tpl.slots.length };
  },
};
