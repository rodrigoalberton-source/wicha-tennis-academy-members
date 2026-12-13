// Admin (head coach only): club & courts, groups. People (users) live in people.js.
import { $, app, esc, api, go, toast, state, isCoach, ROLES, catTags, catChecks, checked, plural } from '../core.js';

const reloadSettings = async () => { state.settings = await api('GET', '/api/settings'); };

// ---------- Club ----------
export function viewClub() {
  if (!isCoach()) return go('#/');
  const s = state.settings;
  app.innerHTML = `
    <h1>Club</h1>
    <div class="menu-grid">
      <a class="card card-link" href="#/users"><strong>👥 People</strong><span class="muted small">Coaches & members: contacts, logins, passwords</span></a>
      <a class="card card-link" href="#/feedback"><strong>💬 Feedback</strong><span class="muted small">Comments from coaches on their classes</span></a>
      <a class="card card-link" href="#/memberships"><strong>💳 Memberships</strong><span class="muted small">Outside members: plans, expiry, renewals</span></a>
      <a class="card card-link" href="#/groups"><strong>🏷️ Groups</strong><span class="muted small">Academy groups for classes</span></a>
      <a class="card card-link" href="#/drills/import"><strong>📄 Import drills</strong><span class="muted small">From Excel / Sheets</span></a>
      <a class="card card-link" href="/api/export" download><strong>💾 Backup</strong><span class="muted small">Download everything (JSON)</span></a>
    </div>
    <form id="sf" class="card fields">
      <h2 class="full">General</h2>
      <div><label>App name</label><input name="app_name" value="${esc(s.app_name)}"></div>
      <div><label>Club</label><input name="club_name" value="${esc(s.club_name)}"></div>
      <div><label>First slot starts</label><input type="time" name="day_start" value="${esc(s.day_start)}"></div>
      <div><label>Last slot ends</label><input type="time" name="day_end" value="${esc(s.day_end === '24:00' ? '23:59' : s.day_end)}"></div>
      <div><label>Slot length</label><select name="slot_minutes">${[30, 45, 60, 90, 120].map((m) => `<option value="${m}" ${s.slot_minutes === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></div>
      <div class="row full"><button type="submit">Save</button></div>
    </form>
    <div class="card">
      <h2>Courts</h2>
      <div id="courts" class="stack">${s.courts.map((c) => `
        <form class="row court-row" data-id="${c.id}">
          <input name="name" value="${esc(c.name)}" required>
          <label class="inline"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Active</label>
          <button type="submit" class="secondary">Save</button>
          <button type="button" class="danger" data-del="${c.id}" aria-label="Delete court">✕</button>
        </form>`).join('')}</div>
      <form id="cf" class="row court-row"><input name="name" placeholder="New court" required><button type="submit">Add</button></form>
    </div>`;
  $('#sf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (body.day_end === '23:59') body.day_end = '24:00';
    try { await api('PUT', '/api/settings', body); await reloadSettings(); toast('Saved'); viewClub(); document.title = state.settings.app_name; } catch (err) { toast(err.message, true); }
  });
  $('#courts').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api('PUT', `/api/courts/${f.dataset.id}`, { name: f.name.value, active: f.active.checked }); await reloadSettings(); toast('Court saved'); } catch (err) { toast(err.message, true); }
  });
  $('#courts').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!confirm('Delete this court? Classes on it will show "no court". If it\'s temporary, uncheck "Active" instead.')) return;
    await api('DELETE', `/api/courts/${b.dataset.del}`); await reloadSettings(); viewClub();
  });
  $('#cf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/courts', { name: e.target.name.value }); await reloadSettings(); viewClub(); } catch (err) { toast(err.message, true); }
  });
}

// ---------- Groups ----------
export function viewGroups() {
  if (!isCoach()) return go('#/');
  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <h1>Groups</h1>
    <p class="muted">Academy groups (e.g. Red Ball, Juniors, Adults, High Performance). Each academy class is for one group. Academy players don’t have accounts, so groups are just labels for the schedule.</p>
    <form id="cf" class="card fields">
      <div><input name="name" placeholder="New group" required></div>
      <div><input name="description" placeholder="Description (optional)"></div>
      <div><button type="submit">Add</button></div>
    </form>
    <div class="stack" id="list">${state.categories.map((c) => `
      <form class="card fields" data-id="${c.id}">
        <div><input name="name" value="${esc(c.name)}" required></div>
        <div><input name="description" value="${esc(c.description)}" placeholder="Description"></div>
        <div class="row">
          <button type="submit" class="secondary">Save</button>
          <button type="button" class="danger" data-del="${c.id}">Delete</button></div>
      </form>`).join('') || '<p class="muted">No groups yet.</p>'}</div>`;
  const reload = async () => { state.categories = await api('GET', '/api/categories'); viewGroups(); };
  $('#cf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/categories', Object.fromEntries(new FormData(e.target))); toast('Group created'); reload(); } catch (err) { toast(err.message, true); }
  });
  $('#list').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('PUT', `/api/categories/${e.target.dataset.id}`, Object.fromEntries(new FormData(e.target))); toast('Saved'); reload(); } catch (err) { toast(err.message, true); }
  });
  $('#list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!confirm('Delete this group? Its classes will be deleted too.')) return;
    await api('DELETE', `/api/categories/${b.dataset.del}`); toast('Group deleted'); reload();
  });
}
