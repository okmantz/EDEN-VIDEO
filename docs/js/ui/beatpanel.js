// The "Beats" tool: find the beat in your music, drop markers, then cut, retime and add effects on the beat.
import { h } from '../util.js';
import { icon } from './icons.js';
import { allBeats, findBeats, setManualGrid, addMark, clearBeats, cutToBeat, snapScenesToBeat, transitionsOnCuts, effectOnBeats, removeBeatFx, nudgeBeats, rescaleBeats, musicClip } from '../beats.js';

const TRANS = [['', 'None'], ['fade', 'Crossfade'], ['fadewhite', 'Dip white'], ['flash', 'Flash'], ['whip', 'Whip pan'], ['zoomin', 'Zoom in'], ['crosszoom', 'Cross zoom'], ['glitch', 'Glitch'], ['slideleft', 'Slide']];
const FX = [['flash', 'Flash'], ['strobe', 'Strobe'], ['shake', 'Shake'], ['rgbsplit', 'RGB split'], ['glitch', 'Glitch'], ['zoomblur', 'Zoom blur'], ['pulse', 'Beat zoom']];
const EVERY = [[1, 'Every beat'], [2, 'Every 2'], [4, 'Every 4'], [8, 'Every 8']];

export function beatsPanel(app, state) {
  const p = app.store.project; const bt = allBeats(p);
  const S = (state.beat ||= { cut: 1, trans: 'fade', tdur: 0.25, fx: 'flash', fxEvery: 1, minBeats: 1 });
  const redraw = () => app.refreshPanel();
  const seg = (opts, cur, set) => h('div.seg.sm', ...opts.map(([v, n]) => h('button' + (cur === v ? '.on' : ''), { type: 'button', on: { click: () => { set(v); redraw(); } } }, n)));
  const act = (label, sub, fn, cls = '') => h('button.btn.beat-act' + cls, { type: 'button', on: { click: async () => { try { await fn(); } catch (e) { console.error(e); app.toast('That did not work. Try again.', 'err'); } } } }, h('b', label), sub ? h('small', sub) : null);
  const wrap = h('div.beatpanel');

  // status
  const music = musicClip(app);
  wrap.append(h('div.beat-status', h('div.big', bt.length ? `${p.bpm ? Math.round(p.bpm) + ' BPM' : 'Markers'}` : 'No beat yet'), h('small', bt.length ? `${bt.length} beat markers on the timeline. Clips snap to them as you drag.` : 'Find the beat in your music, or set the tempo by hand.')));

  wrap.append(h('div.sub', '1 · Find the beat'));
  wrap.append(act(music ? 'Find beats in my music' : 'Add music first', music ? 'Detects the tempo and marks every beat' : 'Pick a song in the Audio tab', async () => {
    if (!music) { app.openTool('audio'); return; }
    app.toast('Listening…', '', 1500); const r = await findBeats(app);
    if (r.error) app.toast(r.error, 'err', 4000); else { app.toast(`${Math.round(r.bpm)} BPM · ${r.count} beats marked`, 'ok'); redraw(); }
  }, '.primary'));
  const bpmIn = h('input.field', { type: 'number', min: 40, max: 220, step: 0.5, placeholder: 'BPM', value: p.bpm ? Math.round(p.bpm) : '', style: { width: '90px' } });
  wrap.append(h('div.row', bpmIn, h('button.btn.sm', { type: 'button', title: 'Use the playhead as the first beat', on: { click: () => { const b = parseFloat(bpmIn.value); if (!(b >= 40 && b <= 220)) { app.toast('Enter a tempo between 40 and 220', 'err'); return; } setManualGrid(app, b, app.engine.t); redraw(); } } }, 'Set tempo from playhead')));
  if (bt.length) wrap.append(h('div.row.wrapr',
    h('button.btn.ghost.sm', { type: 'button', on: { click: () => { rescaleBeats(app, 'half'); redraw(); } } }, 'Half-time'), h('button.btn.ghost.sm', { type: 'button', on: { click: () => { rescaleBeats(app, 'double'); redraw(); } } }, 'Double-time'),
    h('button.btn.ghost.sm', { type: 'button', on: { click: () => { nudgeBeats(app, -0.02); } } }, '−20 ms'), h('button.btn.ghost.sm', { type: 'button', on: { click: () => { nudgeBeats(app, 0.02); } } }, '+20 ms')));
  wrap.append(h('div.row.wrapr', h('button.btn.ghost.sm', { type: 'button', on: { click: () => { addMark(app, app.engine.t); app.toast('Marker added', 'ok'); redraw(); } } }, icon('plus', 14), h('span', ' Marker at playhead')),
    bt.length ? h('button.btn.ghost.sm', { type: 'button', on: { click: () => { clearBeats(app); redraw(); } } }, 'Clear all') : null));

  if (bt.length < 2) { wrap.append(h('div.hint', 'Once beats are marked you can cut, retime and add effects on them.')); return wrap; }

  wrap.append(h('div.sub', '2 · Cut to the beat'));
  wrap.append(seg(EVERY, S.cut, (v) => { S.cut = v; }));
  wrap.append(act('Cut at the beats', 'Splits the selected clip, or the whole main track', () => { const n = cutToBeat(app, S.cut); app.toast(n ? `${n} cut${n > 1 ? 's' : ''} made` : 'No beats fall inside that clip', n ? 'ok' : ''); }));
  wrap.append(h('div.sub', 'Or fit scenes to the beat'));
  wrap.append(seg([[1, '1+ beat'], [2, '2+ beats'], [4, '4+ beats']], S.minBeats, (v) => { S.minBeats = v; }));
  wrap.append(act('Snap scenes to the beat', 'Every scene starts and ends on a beat, in the same order', () => { const n = snapScenesToBeat(app, S.minBeats); app.timeline.fit(); app.engine.seek(0); app.toast(n ? `${n} scene${n > 1 ? 's' : ''} retimed` : 'Scenes were already on the beat', 'ok'); }));

  wrap.append(h('div.sub', '3 · Transitions on the cuts'));
  wrap.append(h('div.chips', ...TRANS.map(([id, n]) => h('button.chip' + (S.trans === id ? '.on' : ''), { type: 'button', on: { click: () => { S.trans = id; redraw(); } } }, n))));
  wrap.append(h('label.sl', h('span', `Length ${S.tdur.toFixed(2)}s`), h('input', { type: 'range', min: 0.1, max: 0.8, step: 0.05, value: S.tdur, on: { input: (e) => { S.tdur = +e.target.value; e.target.previousSibling.textContent = `Length ${S.tdur.toFixed(2)}s`; } } })));
  wrap.append(act(S.trans ? 'Apply to every cut' : 'Remove transitions from every cut', 'Short ones feel tighter on fast music', () => { const n = transitionsOnCuts(app, S.trans || null, S.tdur); app.toast(n ? `Updated ${n} cut${n > 1 ? 's' : ''}` : 'No cuts to update', n ? 'ok' : ''); }));

  wrap.append(h('div.sub', '4 · Effects on the beat'));
  wrap.append(h('div.chips', ...FX.map(([id, n]) => h('button.chip' + (S.fx === id ? '.on' : ''), { type: 'button', on: { click: () => { S.fx = id; redraw(); } } }, n))));
  wrap.append(seg(EVERY, S.fxEvery, (v) => { S.fxEvery = v; }));
  wrap.append(act('Add effect on the beat', 'Short hits on their own track, easy to delete', () => { const n = effectOnBeats(app, S.fx, S.fxEvery); app.toast(n ? `${n} hits added` : 'Nothing to add', n ? 'ok' : ''); }));
  wrap.append(h('button.btn.ghost.sm', { type: 'button', on: { click: () => { removeBeatFx(app); app.toast('Beat effects removed'); } } }, 'Remove beat effects'));
  return wrap;
}
