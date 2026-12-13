// Router and app startup (single-page app with hash routes like #/drills).
import { app, esc, api, go, state, isStaff, isCoach, isMember, memberStatus, runCleanup, bindVideos, toast } from './core.js';
import { viewMemberships } from './views/members.js';
import { viewFeedback } from './views/feedback.js';
import { viewDay, viewWeek, viewUpcoming } from './views/agenda.js';
import { viewPlan, viewPlanForm, viewPractice } from './views/plans.js';
import { viewDrills, viewDrill, viewDrillForm, viewImport } from './views/drills.js';
import { viewClub, viewGroups } from './views/admin.js';
import { viewUsers, viewUser, viewUserForm } from './views/people.js';
import { viewLogin, viewProfile } from './views/account.js';

// [pattern, view, public?]
const routes = [
  [/^#\/login$/, viewLogin, true],
  [/^#\/?$/, (q) => (isStaff() ? viewDay(q) : viewUpcoming())],
  [/^#\/week$/, viewWeek],
  [/^#\/plan\/new$/, (q) => viewPlanForm(null, q)],
  [/^#\/plan\/(\d+)\/edit$/, (q, id) => viewPlanForm(Number(id), q)],
  [/^#\/plan\/(\d+)\/practice$/, (q, id) => viewPractice(Number(id))],
  [/^#\/plan\/(\d+)$/, (q, id) => viewPlan(Number(id))],
  [/^#\/drills$/, viewDrills],
  [/^#\/drills\/import$/, viewImport],
  [/^#\/drill\/new$/, (q) => viewDrillForm(null, q)],
  [/^#\/drill\/(\d+)\/edit$/, (q, id) => viewDrillForm(Number(id))],
  [/^#\/drill\/(\d+)$/, (q, id) => viewDrill(Number(id))],
  [/^#\/club$/, viewClub],
  [/^#\/users$/, viewUsers],
  [/^#\/user\/new$/, (q) => viewUserForm(null, q)],
  [/^#\/user\/(\d+)\/edit$/, (q, id) => viewUserForm(Number(id), q)],
  [/^#\/user\/(\d+)$/, (q, id) => viewUser(Number(id), q)],
  [/^#\/groups$/, viewGroups],
  [/^#\/memberships$/, viewMemberships],
  [/^#\/feedback$/, viewFeedback],
  [/^#\/profile$/, viewProfile],
];

// Menu: top bar on desktop, bottom tab bar on phones
function navLinks() {
  if (!isStaff()) return [['#/', 'cal', 'Sessions'], ['#/drills', 'list', 'Drills'], ['#/profile', 'user', 'Profile']];
  const l = [['#/', 'cal', 'Today'], ['#/week', 'week', 'Week'], ['#/drills', 'list', 'Drills']];
  if (isCoach()) l.push(['#/club', 'club', 'Club']);
  l.push(['#/profile', 'user', 'Profile']);
  return l;
}
// Thin line icons (same weight as the website's hamburger / arrows)
const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  cal: svg('<rect x="3.5" y="5" width="17" height="15.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="M8 14h3"/>'),
  week: svg('<rect x="3.5" y="5" width="17" height="15.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4M8 13v4M12 13v4M16 13v4"/>'),
  list: svg('<circle cx="12" cy="12" r="8.5"/><path d="M5.5 6.5c3 2.5 3 8.5 0 11M18.5 6.5c-3 2.5-3 8.5 0 11"/>'),
  club: svg('<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="8" cy="17" r="1.6"/>'),
  user: svg('<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1.2-4 4-5.8 7.5-5.8s6.3 1.8 7.5 5.8"/>'),
};
function section(path) {
  if (/^#\/(drill|drills)/.test(path)) return '#/drills';
  if (/^#\/(club|users?|groups|memberships|feedback)/.test(path)) return '#/club';
  if (path === '#/week') return '#/week';
  if (path === '#/profile') return '#/profile';
  return '#/';
}
function renderNav(path) {
  const show = !!state.me && path !== '#/login';
  document.getElementById('topbar').classList.toggle('hidden', !show);
  document.body.classList.toggle('has-nav', show);
  if (!show) return;
  document.getElementById('brand-name').textContent = state.settings?.app_name || '';
  const cur = section(path);
  document.getElementById('nav').innerHTML = navLinks().map(([h, i, t]) =>
    `<a href="${h}" class="${cur === h ? 'active' : ''}"><span class="ni">${ICONS[i]}</span><span>${esc(t)}</span></a>`).join('');
}

async function route() {
  runCleanup();
  const [path, qs] = (location.hash || '#/').split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const found = routes.map(([re, fn, pub]) => [path.match(re), fn, pub]).find(([m]) => m);
  if (!found) return go('#/');
  const [m, fn, pub] = found;
  const my = ++navSeq;
  // Instant feedback: the tab lights up right away, and a loading bar shows if the screen takes a moment.
  if (state.me && !pub) renderNav(path);
  const slow = setTimeout(() => document.body.classList.add('loading'), 120);
  try {
    if (!pub) {
      // Everything the app needs is fetched in parallel, and only when it's missing or old:
      // profile (members: at most once a minute, so a renewal shows up), club settings (once), groups (every 5 min).
      const stale = (t, ms) => Date.now() - t > ms;
      const res = await Promise.allSettled([
        !state.me || (isMember() && stale(meAt, 60e3)) ? api('GET', '/api/me').then((r) => { state.me = r.user; meAt = Date.now(); }) : null,
        state.settings ? null : api('GET', '/api/settings').then((s) => { state.settings = s; document.title = s.app_name; }),
        stale(catsAt, 300e3) ? api('GET', '/api/categories').then((c) => { state.categories = c; catsAt = Date.now(); }) : null,
      ]);
      if (!state.me) return go('#/login');
      const failed = res.find((r) => r.status === 'rejected');
      if (failed && !state.settings) throw failed.reason;
      // A temporary password (new account or reset by the head coach) must be replaced first.
      if (state.me.must_change && path !== '#/profile') return go('#/profile');
    }
    if (my !== navSeq) return; // the user already tapped somewhere else
    renderNav(path);
    window.scrollTo(0, 0);
    await fn(q, ...m.slice(1));
    if (!pub && isMember() && my === navSeq) memberBanner(path);
  } catch (e) {
    if (my === navSeq) app.innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p><a href="#/">Back to start</a></div>`;
  } finally {
    clearTimeout(slow);
    if (my === navSeq) document.body.classList.remove('loading');
  }
}
let navSeq = 0;
let meAt = 0;
let catsAt = 0;

// Members whose membership has expired (or is about to) see a notice on every screen.
function memberBanner(path) {
  const s = memberStatus(state.me.membership || {});
  if (s.key === 'active' || (path === '#/profile' && s.key !== 'expired')) return;
  const msg = s.key === 'expired' ? '<strong>Your membership has expired.</strong> Private lessons and fitness sessions are hidden until it’s renewed. Contact your coach to renew.'
    : s.key === 'upcoming' ? `Your membership starts soon (${esc(s.label.toLowerCase())}).`
      : `<strong>${esc(s.label)}.</strong> Contact your coach to renew.`;
  app.insertAdjacentHTML('afterbegin', `<div class="card banner ${s.key === 'expired' ? 'bad' : 'warn'}">${msg}</div>`);
}

window.addEventListener('hashchange', route);
// Never fail silently: a button whose request fails shows the reason instead of doing nothing.
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'Something went wrong. Try again.', true));
bindVideos();
route();
