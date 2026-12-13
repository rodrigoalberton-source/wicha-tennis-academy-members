// Router and app startup (single-page app with hash routes like #/drills).
import { app, esc, api, go, state, isStaff, isCoach, isMember, memberStatus, runCleanup, bindVideos } from './core.js';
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
  if (!isStaff()) return [['#/', '📅', 'Sessions'], ['#/drills', '🎾', 'Drills'], ['#/profile', '👤', 'Profile']];
  const l = [['#/', '📅', 'Today'], ['#/week', '🗓️', 'Week'], ['#/drills', '🎾', 'Drills']];
  if (isCoach()) l.push(['#/club', '⚙️', 'Club']);
  l.push(['#/profile', '👤', 'Profile']);
  return l;
}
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
    `<a href="${h}" class="${cur === h ? 'active' : ''}"><span class="ni">${i}</span><span>${esc(t)}</span></a>`).join('');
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
bindVideos();
route();
