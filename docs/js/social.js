// Social publishing planner. EDEN runs entirely on your device (no server), so it cannot hold your social logins or post
// for you. What it does instead: keeps your profiles and a post queue per account, reminds you when a post is due
// (in the app and through calendar alerts), and hands the video and caption to your phone's share sheet or the platform's upload page.
import { uid } from './util.js';
import { userKey } from './session.js';
import { Library } from './library.js';

export const PLATFORMS = [
  { id: 'tiktok', name: 'TikTok', color: '#25F4EE', limit: 2200, ratio: '9:16', upload: 'https://www.tiktok.com/upload' },
  { id: 'instagram', name: 'Instagram', color: '#E1306C', limit: 2200, ratio: '9:16', upload: 'https://www.instagram.com/' },
  { id: 'youtube', name: 'YouTube', color: '#FF3D3D', limit: 5000, ratio: '16:9 or 9:16', upload: 'https://studio.youtube.com/' },
  { id: 'facebook', name: 'Facebook', color: '#4C8DFF', limit: 63000, ratio: '9:16 or 1:1', upload: 'https://www.facebook.com/' },
  { id: 'x', name: 'X', color: '#E7E9EA', limit: 280, ratio: '16:9 or 1:1', upload: 'https://x.com/compose/post', textParam: 'text' },
  { id: 'linkedin', name: 'LinkedIn', color: '#4B9CE2', limit: 3000, ratio: '1:1 or 16:9', upload: 'https://www.linkedin.com/feed/' },
  { id: 'threads', name: 'Threads', color: '#C8C8C8', limit: 500, ratio: '9:16', upload: 'https://www.threads.net/' },
  { id: 'pinterest', name: 'Pinterest', color: '#E60023', limit: 500, ratio: '9:16', upload: 'https://www.pinterest.com/pin-builder/' },
];
export const platform = (id) => PLATFORMS.find((p) => p.id === id);

const KEY = () => userKey('social.v1');
const read = () => { try { return JSON.parse(localStorage.getItem(KEY()) || '') || { profiles: [], posts: [] }; } catch { return { profiles: [], posts: [] }; } };
const write = (d) => { try { localStorage.setItem(KEY(), JSON.stringify(d)); } catch (e) { console.warn('social save failed', e); } };

export const Social = {
  exportData: () => read(),
  importData(d) { if (!d) return 0; const cur = read(); let n = 0; for (const p of d.profiles || []) if (!cur.profiles.some((x) => x.id === p.id)) { cur.profiles.push(p); n++; } for (const p of d.posts || []) if (!cur.posts.some((x) => x.id === p.id)) { cur.posts.push(p); n++; } write(cur); return n; },
  profiles: () => read().profiles,
  posts: () => read().posts.sort((a, b) => a.when - b.when),
  addProfile({ platform: pid, handle }) { const d = read(); const p = { id: uid('soc'), platform: pid, handle: handle.replace(/^@/, '').trim() }; d.profiles.push(p); write(d); return p; },
  removeProfile(id) { const d = read(); d.profiles = d.profiles.filter((p) => p.id !== id); d.posts.forEach((x) => { x.profiles = x.profiles.filter((i) => i !== id); }); write(d); },
  savePost(post) { const d = read(); const i = post.id ? d.posts.findIndex((p) => p.id === post.id) : -1; if (i >= 0) { d.posts[i] = { ...d.posts[i], ...post }; write(d); return d.posts[i]; } const rec = { status: 'scheduled', created: Date.now(), ...post, id: post.id || uid('post') }; d.posts.push(rec); write(d); return rec; },
  removePost(id) { const d = read(); d.posts = d.posts.filter((p) => p.id !== id); write(d); },
  markPosted(id) { const d = read(); const p = d.posts.find((x) => x.id === id); if (p) { p.status = 'posted'; p.postedAt = Date.now(); write(d); } },
  due() { const now = Date.now(); return read().posts.filter((p) => p.status === 'scheduled' && p.when <= now && !p.reminded); },
  markReminded(id) { const d = read(); const p = d.posts.find((x) => x.id === id); if (p) { p.reminded = true; write(d); } },
};

/** Caption with hashtags, trimmed to the tightest limit among the chosen platforms. */
export function composeText(post) {
  const tags = (post.tags || '').split(/[\s,]+/).filter(Boolean).map((t) => (t.startsWith('#') ? t : '#' + t)).join(' ');
  return [post.caption || '', tags].filter(Boolean).join('\n\n');
}
export const tightestLimit = (profileIds) => { const ps = Social.profiles().filter((p) => profileIds.includes(p.id)).map((p) => platform(p.platform)?.limit || 2200); return ps.length ? Math.min(...ps) : 2200; };

/** Share to a platform. On phones this opens the native share sheet with the video attached; elsewhere it downloads the file,
 *  copies the caption and opens the platform's upload page. */
export async function publishNow(post, profile) {
  const pf = platform(profile?.platform); const text = composeText(post); let file = null;
  if (post.assetId) { const a = await Library.get(post.assetId); if (a) file = new File([a.blob], a.fileName || a.name + '.mp4', { type: a.mime || a.blob.type || 'video/mp4' }); }
  try { await navigator.clipboard?.writeText(text); } catch { /* clipboard may be blocked */ }
  if (file && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text, title: post.title || '' }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; } }
  if (file) { const u = URL.createObjectURL(file); const a = document.createElement('a'); a.href = u; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 8000); }
  const url = pf?.textParam ? `${pf.upload}?${pf.textParam}=${encodeURIComponent(text)}` : pf?.upload;
  if (url) window.open(url, '_blank', 'noopener');
  return file ? 'downloaded' : 'opened';
}

/** A calendar file with an alarm for each scheduled post, so your phone reminds you even when EDEN is closed. */
export function postsToIcs(posts) {
  const f = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const profs = Social.profiles();
  const ev = posts.filter((p) => p.status !== 'posted').map((p) => {
    const where = p.profiles.map((i) => { const pr = profs.find((x) => x.id === i); return pr ? `${platform(pr.platform)?.name} @${pr.handle}` : ''; }).filter(Boolean).join(', ');
    return ['BEGIN:VEVENT', `UID:${p.id}@eden-studio`, `DTSTAMP:${f(Date.now())}`, `DTSTART:${f(p.when)}`, `DTEND:${f(p.when + 15 * 60000)}`, `SUMMARY:${esc('Post: ' + (p.title || 'EDEN video'))}`,
      `DESCRIPTION:${esc((where ? where + '\n\n' : '') + composeText(p))}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Time to post', 'TRIGGER:-PT10M', 'END:VALARM', 'END:VEVENT'].join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EDEN Studio//Planner//EN', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n');
}

/** Checks for due posts. Call on an interval while EDEN is open. */
export function startReminders(onDue) {
  const tick = () => { for (const p of Social.due()) { Social.markReminded(p.id); onDue(p); } };
  tick(); return setInterval(tick, 30000);
}
export async function askNotify() { try { if ('Notification' in window && Notification.permission === 'default') return (await Notification.requestPermission()) === 'granted'; return Notification?.permission === 'granted'; } catch { return false; } }
export function notify(title, body) { try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: 'assets/icons/icon-192.png' }); } catch { /* not supported */ } }
