// Content calendar: a month grid and an agenda of every scheduled post, draft and posted item. Tap a day to plan, drag a post to move it.
import { h, downloadBlob } from '../util.js';
import { icon } from './icons.js';
import { Social, platform, postsToIcs } from '../social.js';
import { openPlanner, postRow } from './planner.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const timeOf = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const FILTERS = [['all', 'All'], ['scheduled', 'Scheduled'], ['draft', 'Drafts'], ['posted', 'Posted']];

export async function viewCalendar(app) {
  const st = (app.calState ||= { month: new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(), mode: 'month', filter: 'all' });
  const redraw = () => app.showHome('calendar');
  const profs = Social.profiles(); const all = Social.posts();
  const posts = all.filter((p) => st.filter === 'all' || p.status === st.filter);
  const first = new Date(st.month); const today = new Date();
  const title = first.toLocaleDateString([], { month: 'long', year: 'numeric' });
  const col = (p) => platform(profs.find((x) => x.id === p.profiles[0])?.platform)?.color || '#7cf5c8';
  const plan = (date) => openPlanner(app, { date, onClose: redraw });
  const edit = (p) => openPlanner(app, { edit: p, onClose: redraw });

  const nav = h('div.cal-nav',
    h('button.btn.ghost.icon', { type: 'button', 'aria-label': 'Previous month', on: { click: () => { st.month = new Date(first.getFullYear(), first.getMonth() - 1, 1).getTime(); redraw(); } } }, icon('chevron', 16, 'flipx')),
    h('h2', title),
    h('button.btn.ghost.icon', { type: 'button', 'aria-label': 'Next month', on: { click: () => { st.month = new Date(first.getFullYear(), first.getMonth() + 1, 1).getTime(); redraw(); } } }, icon('chevron', 16)),
    h('button.btn.ghost.sm', { type: 'button', on: { click: () => { st.month = new Date(today.getFullYear(), today.getMonth(), 1).getTime(); redraw(); } } }, 'Today'));

  const dayList = (d) => posts.filter((p) => sameDay(new Date(p.when), d));
  const openDay = (d) => {
    const list = dayList(d);
    const body = h('div.planner');
    const draw = () => { const l = dayList(d); body.replaceChildren(...(l.length ? l.map((p) => postRow(app, p, { onChange: () => { m.close(); redraw(); }, onEdit: (x) => { m.close(); edit(x); } })) : [h('div.empty.tiny', 'Nothing planned for this day.')])); };
    const m = app.modal({ title: d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }), body, dismiss: true, actions: [{ label: 'Close', ghost: true }, { label: 'Plan a post', primary: true, onClick: () => { setTimeout(() => plan(ymd(d)), 50); } }] });
    draw();
  };

  const grid = h('div.cal-grid', ...DAYS.map((d) => h('div.cal-dow', d)));
  const lead = (first.getDay() + 6) % 7; const start = new Date(first.getFullYear(), first.getMonth(), 1 - lead);
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i); if (i >= 35 && d.getMonth() !== first.getMonth()) break;
    const list = dayList(d); const out = d.getMonth() !== first.getMonth();
    const cell = h('div.cal-cell' + (out ? '.out' : '') + (sameDay(d, today) ? '.today' : ''), { tabindex: 0, role: 'button', 'aria-label': `${d.toDateString()}, ${list.length} posts`, on: { click: () => openDay(d), keydown: (e) => { if (e.key === 'Enter') openDay(d); } } },
      h('span.dn', String(d.getDate())),
      h('div.pills', ...list.slice(0, 3).map((p) => { const pill = h('span.pill' + (p.status === 'posted' ? '.done' : p.status === 'draft' ? '.draft' : ''), { draggable: true, style: `--pc:${col(p)}`, title: p.title, on: { click: (e) => { e.stopPropagation(); edit(p); } } }, h('i'), h('em', timeOf(p.when)), ' ' + p.title);
        pill.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/eden-post', p.id); e.dataTransfer.effectAllowed = 'move'; }); return pill; }),
        list.length > 3 ? h('span.more', `+${list.length - 3} more`) : null),
      h('div.dots', ...list.slice(0, 4).map((p) => h('i', { style: `background:${col(p)}` }))));
    cell.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/eden-post')) { e.preventDefault(); cell.classList.add('over'); } });
    cell.addEventListener('dragleave', () => cell.classList.remove('over'));
    cell.addEventListener('drop', (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/eden-post'); const p = all.find((x) => x.id === id); if (!p) return; const old = new Date(p.when); const nd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), old.getHours(), old.getMinutes()); Social.savePost({ id, when: nd.getTime(), reminded: false }); app.toast(`Moved to ${nd.toLocaleDateString([], { month: 'short', day: 'numeric' })}`, 'ok'); redraw(); });
    grid.append(cell);
  }

  // agenda: upcoming first, grouped by day
  const agenda = () => {
    const list = [...posts].sort((a, b) => a.when - b.when); if (!list.length) return h('div.empty', icon('clock', 24), h('b', 'Nothing here yet'), h('small', 'Plan a post and it shows up in order.'));
    const groups = new Map(); for (const p of list) { const k = ymd(new Date(p.when)); (groups.get(k) || groups.set(k, []).get(k)).push(p); }
    return h('div.agenda', ...[...groups].map(([k, ps]) => h('section', h('h3', new Date(ps[0].when).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })), ...ps.map((p) => postRow(app, p, { onChange: redraw, onEdit: edit })))));
  };

  const counts = { scheduled: all.filter((p) => p.status === 'scheduled').length, draft: all.filter((p) => p.status === 'draft').length };
  const v = h('div.view.v-cal',
    h('header.vh', h('div', h('h1', 'Calendar'), h('p', `${counts.scheduled} scheduled · ${counts.draft} draft${counts.draft === 1 ? '' : 's'}. Plan posts, get reminders, share in one tap.`)),
      h('div.vh-actions', h('button.btn.ghost', { type: 'button', on: { click: () => openPlanner(app, { tab: 'profiles', onClose: redraw }) } }, icon('user', 16), 'Profiles'), h('button.btn.primary', { type: 'button', on: { click: () => plan(ymd(new Date())) } }, icon('plus', 17), 'Plan a post'))),
    !profs.length ? h('div.install-card', h('div.ci', icon('send', 22)), h('div', h('b', 'Add your social profiles'), h('span', 'Tell the calendar where your posts go. EDEN reminds you and opens your share sheet. It never needs your passwords.')), h('button.btn.sm.primary', { type: 'button', on: { click: () => openPlanner(app, { tab: 'profiles', onClose: redraw }) } }, 'Add')) : null,
    h('div.cal-bar', h('div.seg', ...[['month', 'Month'], ['agenda', 'Agenda']].map(([id, n]) => h('button' + (st.mode === id ? '.on' : ''), { type: 'button', on: { click: () => { st.mode = id; redraw(); } } }, n))),
      h('div.chips.nomask', ...FILTERS.map(([id, n]) => h('button.chip' + (st.filter === id ? '.on' : ''), { type: 'button', on: { click: () => { st.filter = id; redraw(); } } }, n)))),
    st.mode === 'month' ? h('div', nav, grid) : agenda(),
    all.length ? h('div.row.wrapr', h('button.btn.ghost.sm', { type: 'button', on: { click: () => downloadBlob(new Blob([postsToIcs(all)], { type: 'text/calendar' }), 'eden-content-calendar.ics') } }, icon('download', 15), 'Add to phone calendar (.ics)')) : null);
  return v;
}
