// Beat sync: tempo and beat detection, project beat markers, and the edit actions built on them
// (cut to the beat, snap scenes to the beat, transitions and effects on the beat).
import { deep } from './util.js';
import { end, splitClip, fxClip, projectDuration } from './model.js';
import { MUSIC } from './synth.js';

/* ------------------------------------------------------------------------------------------ detection */
/** Finds tempo and beat times (in seconds of the source) from a decoded AudioBuffer. Runs on the first 6 minutes. */
export function detectBeats(buf) {
  const sr = buf.sampleRate, n = Math.min(buf.length, Math.floor(sr * 360));
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const hop = Math.max(1, Math.round(sr * 0.01)); const frames = Math.floor(n / hop);
  if (frames < 300) return null;
  // energy of a rough low-mid band (one-pole low-pass) and of the full signal; drums show up in both
  const lo = new Float32Array(frames), full = new Float32Array(frames); let y = 0; const a = 0.08;
  for (let f = 0; f < frames; f++) {
    let e1 = 0, e2 = 0; const s0 = f * hop;
    for (let i = 0; i < hop; i++) { const x = (L[s0 + i] + R[s0 + i]) * 0.5; y += a * (x - y); e1 += y * y; e2 += x * x; }
    lo[f] = Math.log1p(1000 * Math.sqrt(e1 / hop)); full[f] = Math.log1p(1000 * Math.sqrt(e2 / hop));
  }
  const on = new Float32Array(frames);
  for (let f = 1; f < frames; f++) on[f] = Math.max(0, lo[f] - lo[f - 1]) * 1.2 + Math.max(0, full[f] - full[f - 1]);
  // remove the local mean so steady loud passages do not count as onsets
  const sm = new Float32Array(frames); const W = 40;
  for (let f = 0; f < frames; f++) { let s = 0, c = 0; for (let k = Math.max(0, f - W); k < Math.min(frames, f + W); k++) { s += on[k]; c++; } sm[f] = Math.max(0, on[f] - s / c); }
  // tempo by autocorrelation, 70 to 175 BPM (lags are in 10 ms frames)
  let bestL = 0, bestS = -1; const scores = [];
  for (let lag = 34; lag <= 86; lag++) {
    let s = 0; for (let f = lag; f < frames; f++) s += sm[f] * sm[f - lag];
    for (const m of [2, 3]) { const l2 = lag * m; if (l2 < frames) { let s2 = 0; for (let f = l2; f < frames; f += 1) s2 += sm[f] * sm[f - l2]; s += s2 * 0.45 / m; } }
    const bpm = 6000 / lag; const prior = Math.exp(-Math.pow(Math.log2(bpm / 118), 2) / 0.6); // people mostly cut to 90 to 150
    scores.push([lag, s * (0.55 + prior)]);
  }
  for (const [lag, s] of scores) if (s > bestS) { bestS = s; bestL = lag; }
  if (!bestL) return null;
  // refine to a fractional lag by parabolic interpolation, then find the best phase
  const at = (l) => (scores.find((x) => x[0] === l) || [0, 0])[1];
  const p0 = at(bestL - 1), p1 = at(bestL), p2 = at(bestL + 1); const den = p0 - 2 * p1 + p2;
  const lagF = bestL + (den ? Math.max(-0.5, Math.min(0.5, 0.5 * (p0 - p2) / den)) : 0);
  let bestO = 0, bo = -1;
  for (let o = 0; o < lagF; o += 0.5) { let s = 0; for (let t = o; t < frames - 1; t += lagF) s += sm[Math.round(t)] + 0.5 * (sm[Math.round(t) + 1] || 0); if (s > bo) { bo = s; bestO = o; } }
  const beats = []; let drift = 0;
  for (let k = 0; ; k++) {
    let t = bestO + k * lagF + drift; if (t >= frames - 1) break;
    // snap to the strongest onset within 15% of a beat, and let the grid follow slow tempo drift
    let bt = Math.round(t), bv = -1; const r = Math.max(1, Math.round(lagF * 0.15));
    for (let j = -r; j <= r; j++) { const i = Math.round(t) + j; if (i > 0 && i < frames && sm[i] > bv) { bv = sm[i]; bt = i; } }
    if (bv > 0) { drift += (bt - t) * 0.2; t = bt; }
    beats.push(+(t * hop / sr).toFixed(3));
  }
  const bpm = 6000 / lagF;
  return { bpm: Math.round(bpm * 10) / 10, beats };
}

export const gridBeats = (bpm, first, upTo) => { const out = []; const p = 60 / bpm; for (let t = first; t <= upTo + 1e-6; t += p) if (t >= 0) out.push(+t.toFixed(3)); return out; };

/* ------------------------------------------------------------------------------------------ markers */
/** All beat and marker times on the timeline, sorted and de-duplicated. */
export function allBeats(p) {
  const s = [...(p.beats || []), ...(p.marks || [])].sort((a, b) => a - b); const out = [];
  for (const t of s) if (!out.length || t - out[out.length - 1] > 0.04) out.push(t);
  return out;
}
const nearest = (arr, t) => { let b = null, bd = Infinity; for (const x of arr) { const d = Math.abs(x - t); if (d < bd) { bd = d; b = x; } } return b; };

/** The audio clip that carries the music: the selected one, else the longest on an audio track. */
export function musicClip(app) {
  const sel = app.store.selected?.clip; if (sel?.kind === 'audio') return sel;
  const all = app.store.project.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips);
  return all.sort((a, b) => b.dur - a.dur)[0] || null;
}

/** Detect beats in a music clip and store them as project beat markers (timeline time). Returns {bpm, count} or null. */
export async function findBeats(app, clip = musicClip(app)) {
  if (!clip) return { error: 'Add music to the timeline first.' };
  if (clip.mediaId && !app.bank.has(clip.mediaId)) { const m = app.store.project.media[clip.mediaId]; if (m?.builtin) await app.bank.ensureBuiltin(m.id).catch(() => {}); }
  const med = app.store.project.media[clip.mediaId]; const sp = clip.speed || 1; const t0 = clip.start;
  let bpm, srcBeats;
  const built = med?.builtin && MUSIC.find((x) => 'music:' + x.id === med.id);
  if (built) { // the built-in tracks are generated on a fixed grid, so their tempo is known exactly
    bpm = built.bpm; const per = 60 / bpm; srcBeats = []; const len = Math.max(med.duration || 0, clip.dur * sp + (clip.in || 0));
    for (let t = 0; t <= len + 1e-6; t += per) srcBeats.push(t);
  } else {
    const buf = app.bank.buffer(clip.mediaId); if (!buf) return { error: 'That audio is not ready yet. Try again in a moment.' };
    await new Promise((r) => setTimeout(r, 30));
    const res = detectBeats(buf); if (!res || res.beats.length < 4) return { error: 'No clear beat found in that audio. Set the tempo by hand instead.' };
    bpm = res.bpm; srcBeats = res.beats;
  }
  // look at the whole project length: a looped or short track keeps its grid going so every scene has beats to land on
  const period = 60 / bpm / sp; const horizon = Math.max(projectDuration(app.store.project), end(clip));
  const first = srcBeats.find((b) => b >= (clip.in || 0) - 0.02) ?? srcBeats[0];
  const start = t0 + (first - (clip.in || 0)) / sp;
  const beats = []; for (let t = start; t <= horizon + period; t += period) beats.push(+t.toFixed(3));
  const filled = beats.filter((t) => t >= 0);
  if (filled.length < 2) return { error: 'No clear beat found in that audio. Set the tempo by hand instead.' };
  app.store.commit((p) => { p.beats = filled; p.bpm = +(bpm * sp).toFixed(1); }, { audio: false });
  return { bpm: +(bpm * sp).toFixed(1), count: filled.length };
}

export function setManualGrid(app, bpm, firstBeat) {
  const dur = Math.max(projectDuration(app.store.project), 10);
  app.store.commit((p) => { p.beats = gridBeats(bpm, firstBeat, dur + 2); p.bpm = bpm; }, { audio: false });
}
export function addMark(app, t) { app.store.commit((p) => { p.marks = [...(p.marks || []), +t.toFixed(3)]; }, { audio: false }); }
export function clearBeats(app, what = 'all') { app.store.commit((p) => { if (what !== 'marks') { delete p.beats; delete p.bpm; } if (what !== 'beats') delete p.marks; }, { audio: false }); }

/* ------------------------------------------------------------------------------------------ edits */
const mainVideo = (p) => p.tracks.find((t) => t.kind === 'video');

/** Split clips at every Nth beat. Works on the selected clip(s), or the whole main track when nothing is selected. */
export function cutToBeat(app, every = 1) {
  const bt = allBeats(app.store.project); if (bt.length < 2) return 0;
  let cuts = 0;
  app.store.commit((p) => {
    const sel = [...app.store.sel].map((id) => { for (const tr of p.tracks) { const c = tr.clips.find((x) => x.id === id); if (c) return { c, tr }; } return null; }).filter((x) => x && x.c.kind !== 'audio');
    const targets = sel.length ? sel : (mainVideo(p)?.clips || []).map((c) => ({ c, tr: mainVideo(p) }));
    for (const { c, tr } of targets) {
      if (c.kind === 'audio') continue;
      const inside = bt.filter((t) => t > c.start + 0.2 && t < end(c) - 0.2).filter((_, i) => i % every === 0);
      let cur = c;
      for (const t of inside) { const b = splitClip(cur, t); if (!b) continue; tr.clips.push(b); cur = b; cuts++; }
    }
  });
  return cuts;
}

/** Retime the main track so every scene starts and ends on a beat. Scenes keep their order and their transitions. */
export function snapScenesToBeat(app, minBeats = 1) {
  const p0 = app.store.project; const bt = allBeats(p0); if (bt.length < 2) return 0;
  const per = (bt[bt.length - 1] - bt[0]) / (bt.length - 1);
  let moved = 0;
  app.store.commit((p) => {
    const tr = mainVideo(p); const clips = [...tr.clips].sort((a, b) => a.start - b.start);
    let cursor = nearest(bt, clips[0]?.start ?? 0) ?? 0; if (clips[0] && clips[0].start < 0.05) cursor = 0;
    for (const c of clips) {
      const m = c.mediaId ? p.media[c.mediaId] : null; const limited = m && m.kind === 'video';
      const maxEnd = limited ? cursor + Math.max(0.1, (m.duration - (c.in || 0)) / (c.speed || 1)) : Infinity;
      let want = cursor + Math.max(c.dur, per * minBeats * 0.9);
      let tgt = nearest(bt.filter((t) => t >= cursor + per * minBeats * 0.9 && t <= maxEnd + 1e-6), want);
      if (tgt == null) tgt = Math.min(want, maxEnd);
      if (Math.abs(c.start - cursor) > 0.01 || Math.abs(c.dur - (tgt - cursor)) > 0.01) moved++;
      c.start = +cursor.toFixed(3); c.dur = +Math.max(0.1, tgt - cursor).toFixed(3);
      if (c.transIn) c.transIn.dur = Math.min(c.transIn.dur, +(c.dur * 0.5).toFixed(2));
      cursor = c.start + c.dur;
    }
  });
  return moved;
}

/** Put a transition on every cut in the main track. Cuts that already carry one are replaced. */
export function transitionsOnCuts(app, type, dur = 0.3) {
  let n = 0;
  app.store.commit((p) => {
    const clips = [...mainVideo(p).clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < clips.length; i++) {
      const c = clips[i]; if (Math.abs(end(clips[i - 1]) - c.start) > 0.06) continue;
      c.transIn = type ? { type, dur: Math.min(dur, c.dur * 0.5, clips[i - 1].dur * 0.5) } : null; n++;
    }
  });
  return n;
}

/** Add a short effect on every Nth beat, on its own effects track. */
export function effectOnBeats(app, fxId, every = 1, len = 0.14, amt = 0.8) {
  const bt = allBeats(app.store.project).filter((_, i) => i % every === 0); const total = projectDuration(app.store.project);
  const list = bt.filter((t) => t < total - 0.05); if (!list.length) return 0;
  app.store.commit((p) => {
    const tr = app.store.addTrack('fx'); tr.name = 'Beat FX';
    for (const t of list) { const c = fxClip(fxId, t, len); c.fx.amt = amt; tr.clips.push(c); }
  });
  return list.length;
}
export function removeBeatFx(app) {
  app.store.commit((p) => { p.tracks = p.tracks.filter((t) => !(t.kind === 'fx' && t.name === 'Beat FX')); });
}
export const _deep = deep;

export function nudgeBeats(app, dt) { app.store.commit((p) => { if (p.beats) p.beats = p.beats.map((t) => +Math.max(0, t + dt).toFixed(3)); }, { audio: false }); }
export function rescaleBeats(app, mode) {
  app.store.commit((p) => {
    const b = p.beats || []; if (b.length < 2) return;
    if (mode === 'half') { p.beats = b.filter((_, i) => i % 2 === 0); p.bpm = +(p.bpm / 2).toFixed(1); }
    else { const o = []; for (let i = 0; i < b.length; i++) { o.push(b[i]); if (i < b.length - 1) o.push(+((b[i] + b[i + 1]) / 2).toFixed(3)); } p.beats = o; p.bpm = +(p.bpm * 2).toFixed(1); }
  }, { audio: false });
}
