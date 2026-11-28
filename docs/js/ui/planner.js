// Publish planner: profiles, a post queue, reminders and one-tap sharing.
import { h } from '../util.js';
import { icon } from './icons.js';
import { Library } from '../library.js';
import { Social, PLATFORMS, platform, composeText, tightestLimit, publishNow, postsToIcs, askNotify } from '../social.js';
import { downloadBlob } from '../util.js';

const pad = (n) => String(n).padStart(2, '0');
const localInput = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtWhen = (t) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const tomorrow9 = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime(); };

export function openPlanner(app, { tab = 'queue', assetId = null, title = '' } = {}) {
  const st = { tab, draft: { assetId, title, caption: '', tags: '', profiles: [], when: tomorrow9() } };
  const body = h('div.planner'); let m;
  const render = async () => {
    const tabs = h('div.seg', ...[['queue', 'Queue'], ['new', 'New post'], ['profiles', 'Profiles']].map(([id, n]) => h('button' + (st.tab === id ? '.on' : ''), { type: 'button', on: { click: () => { st.tab = id; render(); } } }, n)));
    const view = st.tab === 'queue' ? queueView() : st.tab === 'new' ? await newView() : profilesView();
    body.replaceChildren(tabs, h('div', { style: { height: '12px' } }), view);
  };

  const profilesView = () => {
    const sel = h('select.field', ...PLATFORMS.map((p) => h('option', { value: p.id }, p.name))); const handle = h('input.field', { placeholder: 'Your handle, e.g. studio.north', maxlength: 40, 'aria-label': 'Handle' });
    const list = h('div.plist', ...Social.profiles().map((p) => h('div.prow', h('span.dot', { style: { background: platform(p.platform)?.color } }), h('b', platform(p.platform)?.name), h('span', '@' + p.handle),
      h('button.btn.ghost.sm', { type: 'button', on: { click: () => { Social.removeProfile(p.id); render(); } } }, 'Remove'))));
    return h('div', h('div.hint', 'EDEN has no server, so it cannot sign in to your accounts or post for you. Profiles here are labels that tell the planner where each post is going. When a post is due, EDEN reminds you and opens your share sheet with the video and caption ready.'),
      h('div.row', sel, handle), h('button.btn.primary.sm', { type: 'button', on: { click: () => { if (!handle.value.trim()) { app.toast('Enter a handle', 'err'); return; } Social.addProfile({ platform: sel.value, handle: handle.value }); render(); } } }, 'Add profile'),
      list.children.length ? list : h('div.empty.tiny', 'No profiles yet.'));
  };

  const newView = async () => {
    const d = st.draft; const profs = Social.profiles();
    if (!profs.length) return h('div', h('div.empty.tiny', 'Add at least one profile first.'), h('button.btn.primary.sm', { type: 'button', on: { click: () => { st.tab = 'profiles'; render(); } } }, 'Add a profile'));
    const assets = (await Library.list()).filter((a) => a.kind === 'video' || a.kind === 'image');
    const title = h('input.field', { value: d.title, placeholder: 'Post title (for you)', maxlength: 80, on: { input: (e) => { d.title = e.target.value; } } });
    const limit = () => tightestLimit(d.profiles); const count = h('small', '');
    const cap = h('textarea.field', { style: { height: '110px' }, placeholder: 'Caption', on: { input: (e) => { d.caption = e.target.value; upd(); } } }, d.caption);
    const tags = h('input.field', { value: d.tags, placeholder: 'Hashtags, separated by spaces', on: { input: (e) => { d.tags = e.target.value; upd(); } } });
    const upd = () => { const n = composeText(d).length; count.textContent = `${n} / ${limit()} characters`; count.style.color = n > limit() ? 'var(--bad,#ff6b6b)' : ''; };
    const media = h('select.field', { on: { change: (e) => { d.assetId = e.target.value || null; } } }, h('option', { value: '' }, 'No video attached'), ...assets.map((a) => h('option', { value: a.id, selected: a.id === d.assetId }, `${a.name} (${a.kind})`)));
    const file = h('input', { type: 'file', accept: 'video/*,image/*', hidden: true, on: { change: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; const r = await Library.add(app, [f]); if (r[0]) { d.assetId = r[0].id; app.toast('Saved to your library and attached', 'ok'); render(); } } } });
    const chips = h('div.chips', ...profs.map((p) => h('button.chip' + (d.profiles.includes(p.id) ? '.on' : ''), { type: 'button', on: { click: () => { d.profiles = d.profiles.includes(p.id) ? d.profiles.filter((x) => x !== p.id) : [...d.profiles, p.id]; render(); } } }, `${platform(p.platform)?.name} @${p.handle}`)));
    const when = h('input.field', { type: 'datetime-local', value: localInput(d.when), 'aria-label': 'Date and time', on: { change: (e) => { const t = new Date(e.target.value).getTime(); if (!isNaN(t)) d.when = t; } } });
    upd();
    return h('div', title, h('div.sub', 'Video or photo'), media, h('button.btn.ghost.sm', { type: 'button', on: { click: () => file.click() } }, icon('upload', 14), h('span', ' Choose a file')), file,
      h('div.sub', 'Post to'), chips, h('div.sub', 'Caption'), cap, tags, count, h('div.sub', 'When'), when,
      h('button.btn.primary', { type: 'button', style: { marginTop: '14px' }, on: { click: async () => {
        if (!d.profiles.length) { app.toast('Pick at least one profile', 'err'); return; }
        if (d.when < Date.now() - 60000) { app.toast('That time is in the past', 'err'); return; }
        Social.savePost({ title: d.title.trim() || 'Untitled post', caption: d.caption, tags: d.tags, profiles: d.profiles, assetId: d.assetId, when: d.when });
        st.draft = { assetId: null, title: '', caption: '', tags: '', profiles: [], when: tomorrow9() }; st.tab = 'queue'; app.toast('Scheduled. EDEN will remind you.', 'ok'); render();
        askNotify();
      } } }, 'Schedule post'));
  };

  const queueView = () => {
    const posts = Social.posts(); const profs = Social.profiles();
    if (!posts.length) return h('div', h('div.empty.tiny', 'Nothing scheduled yet.'), h('button.btn.primary.sm', { type: 'button', on: { click: () => { st.tab = 'new'; render(); } } }, 'Plan a post'));
    const rows = posts.map((p) => {
      const targets = p.profiles.map((i) => profs.find((x) => x.id === i)).filter(Boolean); const overdue = p.status === 'scheduled' && p.when <= Date.now();
      return h('div.post' + (p.status === 'posted' ? '.done' : overdue ? '.due' : ''),
        h('div.ph', h('b', p.title), h('small', (p.status === 'posted' ? 'Posted · ' : overdue ? 'Due now · ' : '') + fmtWhen(p.when))),
        h('div.chips', ...targets.map((t) => h('span.chip.static', h('span.dot', { style: { background: platform(t.platform)?.color } }), ` ${platform(t.platform)?.name}`))),
        p.status === 'posted' ? null : h('div.row.wrapr', ...targets.map((t) => h('button.btn.sm' + (overdue ? '.primary' : ''), { type: 'button', on: { click: async () => { const r = await publishNow(p, t); app.toast(r === 'shared' ? 'Shared' : r === 'downloaded' ? 'Video downloaded, caption copied. Paste it on the upload page.' : r === 'opened' ? 'Caption copied. Opened the upload page.' : 'Cancelled', r === 'cancelled' ? '' : 'ok', 4500); } } }, `Post to ${platform(t.platform)?.name}`)),
          h('button.btn.ghost.sm', { type: 'button', on: { click: () => { Social.markPosted(p.id); render(); } } }, 'Mark posted')),
        h('div.row', h('button.btn.ghost.sm', { type: 'button', on: { click: () => { Social.removePost(p.id); render(); } } }, 'Delete')));
    });
    return h('div', ...rows, h('div.row.wrapr', h('button.btn.sm', { type: 'button', on: { click: () => downloadBlob(new Blob([postsToIcs(posts)], { type: 'text/calendar' }), 'eden-posts.ics') } }, 'Add to my calendar (.ics)'),
      h('button.btn.ghost.sm', { type: 'button', on: { click: async () => app.toast((await askNotify()) ? 'Reminders on while EDEN is open' : 'Notifications are blocked in your browser settings', 'ok') } }, 'Turn on reminders')),
      h('div.hint', 'The calendar file sets a 10-minute alert on your phone, so you are reminded even when EDEN is closed.'));
  };

  m = app.modal({ title: 'Publish planner', body, wide: true, dismiss: true, actions: [{ label: 'Close', ghost: true }] });
  render(); return m;
}
