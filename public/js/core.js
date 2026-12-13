// Shared core: state, API calls, HTML helpers, dates and videos.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const app = document.getElementById('app');

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const lines = (t) => String(t || '').split('\n').map((s) => s.trim()).filter(Boolean);

export const LEVELS = { all: 'All levels', beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', competition: 'Competition' };
// Three kinds of account. 'student' in the code = Member in the app (outside the academy; academy players have no account).
export const ROLES = { coach: 'Head coach', subcoach: 'Coach', student: 'Member' };
// Training types (classes and drills). Keep in sync with TYPES / FOCUS / PLACES in src/util.js.
export const TYPES = {
  academy: { label: 'Academy', icon: '', hint: 'Group classes' },
  private: { label: 'Private', icon: '', hint: 'Private lessons' },
  fitness: { label: 'Fitness', icon: '', hint: 'Gym & conditioning' },
};
export const FOCUS = { speed: 'Speed', agility: 'Agility', power: 'Power', strength: 'Strength', endurance: 'Endurance', footwork: 'Footwork', core: 'Core', mobility: 'Mobility', recovery: 'Recovery', technique: 'Technique', tactics: 'Tactics' };
export const PLACES = { court: 'Court', gym: 'Gym', outdoor: 'Outdoor', home: 'Home' };
export const splitList = (s) => String(s || '').split(',').filter(Boolean);
export const typeTag = (t) => (TYPES[t] ? `<span class="tag type-${t}">${TYPES[t].label}</span>` : '');
export const typeTags = (list) => splitList(list).map(typeTag).join('');
export const listTags = (list, labels, cls = '') => splitList(list).map((k) => `<span class="tag ${cls}">${esc(labels[k] || k)}</span>`).join('');
// Checkbox chips for a fixed set of values; `selected` is a comma list or an array.
export const valueChecks = (name, labels, selected = []) => {
  const sel = Array.isArray(selected) ? selected : splitList(selected);
  return `<div class="checks">${Object.entries(labels).map(([k, v]) => `<label><input type="checkbox" name="${name}" value="${k}" ${sel.includes(k) ? 'checked' : ''}> ${esc(typeof v === 'string' ? v : v.label)}</label>`).join('')}</div>`;
};
// Who a class is for, and its display title: group name, else the players, else the type.
export const classWho = (p) => p.category_name || p.player_names || (p.players || []).map((x) => x.name).join(', ') || TYPES[p.type]?.label || '';
export const classTitle = (p) => p.title || classWho(p);
export const checkedValues = (form, name) => $$(`input[name="${name}"]:checked`, form).map((i) => i.value);

export const state = { me: null, categories: [], settings: null };
export const isStaff = () => !!state.me && ['coach', 'subcoach'].includes(state.me.role);
export const isCoach = () => !!state.me && state.me.role === 'coach';
// Members: players from outside the academy with a paid membership (private lessons + fitness only).
export const isMember = (u = state.me) => !!u && u.role === 'student';
export const daysUntil = (s) => Math.round((parseISO(s) - parseISO(today())) / 86400000);
// Membership status for a user (or the `membership` object from the API): { key, label, cls }.
export function memberStatus(u) {
  const end = u.membership_end ?? u.end;
  const start = u.membership_start ?? u.start;
  if (start && start > today()) return { key: 'upcoming', label: `Starts ${fmtShort(parseISO(start))}`, cls: 'level' };
  if (!end) return { key: 'active', label: 'Active', cls: 'ok' };
  const d = daysUntil(end);
  if (d < 0) return { key: 'expired', label: `Expired ${fmtShort(parseISO(end))}`, cls: 'off' };
  if (d <= 7) return { key: 'soon', label: d === 0 ? 'Expires today' : `Expires in ${d} day${d === 1 ? '' : 's'}`, cls: 'level' };
  return { key: 'active', label: `Active until ${fmtShort(parseISO(end))}`, cls: 'ok' };
}
export const memberTag = (u) => { const s = memberStatus(u); return `<span class="tag ${s.cls}">${esc(s.label)}</span>`; };

// Cleanup for the current view (timers, wake lock…). The router calls it when the screen changes.
let cleanupFn = null;
export const onLeave = (fn) => { cleanupFn = fn; };
export const runCleanup = () => { if (cleanupFn) { try { cleanupFn(); } catch { /* ignore */ } cleanupFn = null; } };

export function go(hash) {
  if (location.hash !== hash) location.hash = hash;
  else window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export async function api(method, url, body) {
  // Every write must be JSON (server-side CSRF check), even a DELETE with nothing to send.
  if (body === undefined && method !== 'GET') body = {};
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me) { state.me = null; go('#/login'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Check your connection.');
  return data;
}

export function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), err ? 5000 : 2500);
}

// ---------- Dates (always in the device's local time) ----------
const LOCALE = 'en-US';
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const weekStart = (d) => addDays(d, -d.getDay()); // weeks start on Sunday
export const today = () => iso(new Date());
export const fmtDay = (s) => parseISO(s).toLocaleDateString(LOCALE, { weekday: 'long', month: 'long', day: 'numeric' });
export const fmtDayShort = (s) => parseISO(s).toLocaleDateString(LOCALE, { weekday: 'short', month: 'short', day: 'numeric' });
export const fmtShort = (d) => d.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric' });
export const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
// "17:30" -> "5:30 PM"; short: "17:00" -> "5 PM"
export const fmtTime = (t, short = false) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ap = h % 24 < 12 ? 'AM' : 'PM';
  return short && m === 0 ? `${h % 12 || 12} ${ap}` : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ap}`;
};
export const timeRange = (p) => (p.start_time ? `${fmtTime(p.start_time)} – ${fmtTime(p.end_time)}` : '');
// Compact range for tight spaces: "5–6 PM", "5:30–7 PM", "11 AM–12:30 PM"
export const timeRangeShort = (p) => {
  if (!p.start_time) return '';
  const a = fmtTime(p.start_time, true); const b = fmtTime(p.end_time, true);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
};
export const fmtClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- Groups (categories) / courts ----------
export const catName = (id) => (state.categories.find((c) => c.id === id) || {}).name || '';
export const catTags = (ids) => (ids || []).map((id) => `<span class="tag">${esc(catName(id))}</span>`).join('');
export const options = (list, sel, empty, label = (x) => x.name) =>
  (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
  list.map((x) => `<option value="${x.id}" ${String(x.id) === String(sel ?? '') ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
export const catOptions = (sel, empty) => options(state.categories, sel, empty);
export const catChecks = (name, selected = []) => (state.categories.length
  ? `<div class="checks">${state.categories.map((c) => `<label><input type="checkbox" name="${name}" value="${c.id}" ${selected.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>`
  : `<p class="muted small">No groups yet. ${isCoach() ? '<a href="#/groups">Create groups</a>' : ''}</p>`);
export const checked = (form, name) => $$(`input[name="${name}"]:checked`, form).map((i) => Number(i.value));
export const activeCourts = () => (state.settings?.courts || []).filter((c) => c.active);

// ---------- Videos: YouTube, Vimeo, Instagram, TikTok, Google Drive ----------
export function videoEmbed(url) {
  let m;
  if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/))) {
    return { src: `https://www.youtube-nocookie.com/embed/${m[1]}`, vertical: url.includes('/shorts/'), label: 'YouTube' };
  }
  if ((m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/))) return { src: `https://player.vimeo.com/video/${m[1]}`, label: 'Vimeo' };
  if ((m = url.match(/instagram\.com\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]+)/))) {
    return { src: `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/embed/`, vertical: true, label: 'Instagram' };
  }
  if ((m = url.match(/tiktok\.com\/.*\/video\/(\d+)/))) return { src: `https://www.tiktok.com/embed/v2/${m[1]}`, vertical: true, label: 'TikTok' };
  if ((m = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/))) return { src: `https://drive.google.com/file/d/${m[1]}/preview`, label: 'Drive' };
  return null;
}

// Video list: a button that only loads the player when tapped (saves mobile data).
export function videosHtml(videos) {
  const list = lines(videos);
  if (!list.length) return '';
  const n = (i) => (list.length > 1 ? ` ${i + 1}` : '');
  return `<div class="videos">${list.map((url, i) => {
    const e = videoEmbed(url);
    return e
      ? `<div class="video-wrap"><div class="video-slot" data-src="${esc(e.src)}" data-vertical="${e.vertical ? 1 : ''}"><button type="button" class="secondary video-load">▶ Watch video${n(i)} (${e.label})</button></div>
         <a class="small video-open" href="${esc(url)}" target="_blank" rel="noopener">Not playing? Open in ${e.label} ↗</a></div>`
      : `<a class="btn secondary" href="${esc(url)}" target="_blank" rel="noopener">▶ Open video${n(i)}</a>`;
  }).join('')}</div>`;
}
// Registered once (main.js) on document.
export function bindVideos() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.video-load');
    if (!b) return;
    const slot = b.closest('.video-slot');
    slot.className = 'video' + (slot.dataset.vertical ? ' vertical' : '');
    // YouTube refuses to play embeds that don't say which site they're on (error 153), so send our origin (only the origin).
    slot.innerHTML = `<iframe src="${esc(slot.dataset.src)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin" title="Video"></iframe>`;
  });
}

// Drill dosage: "3 sets × 10 · 45 s rest · 12 min"
export function dosage({ sets, reps, rest_sec, minutes }) {
  const parts = [];
  if (sets && reps) parts.push(`${sets} sets × ${esc(reps)}`);
  else if (sets) parts.push(plural(sets, 'set'));
  else if (reps) parts.push(esc(reps));
  if (rest_sec) parts.push(`${rest_sec >= 60 && rest_sec % 60 === 0 ? rest_sec / 60 + ' min' : rest_sec + ' s'} rest`);
  if (minutes) parts.push(`${minutes} min`);
  return parts.join(' · ');
}

export const mediaUrl = (f) => `/media/${encodeURIComponent(f)}`;
