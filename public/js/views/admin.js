// Admin (head coach only): club & courts, users, groups.
import { $, app, esc, api, go, toast, state, isCoach, ROLES, catTags, catChecks, checked, plural } from '../core.js';

const reloadSettings = async () => { state.settings = await api('GET', '/api/settings'); };

// ---------- Club ----------
export function viewClub() {
  if (!isCoach()) return go('#/');
  const s = state.settings;
  app.innerHTML = `
    <h1>Club</h1>
    <div class="menu-grid">
      <a class="card card-link" href="#/users"><strong>👥 Users</strong><span class="muted small">Coaches and players</span></a>
      <a class="card card-link" href="#/groups"><strong>🏷️ Groups</strong><span class="muted small">Player groups</span></a>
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

// ---------- Users ----------
export async function viewUsers() {
  if (!isCoach()) return go('#/');
  const users = await api('GET', '/api/users');
  const staff = users.filter((u) => u.role !== 'student');
  const players = users.filter((u) => u.role === 'student');
  const row = (u) => `<button type="button" class="card user-row" data-edit="${u.id}">
      <div><strong>${esc(u.name)}</strong> ${u.active ? '' : '<span class="tag off">inactive</span>'}<br>
      <span class="muted small">${esc(u.username)} · ${ROLES[u.role]}</span></div>
      <div class="small">${catTags(u.categories)}</div></button>`;
  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <div class="row spread"><h1>Users</h1><button id="new">+ New</button></div>
    <div id="form-wrap"></div>
    <div id="ulist">
      <h2>Coaches (${staff.length})</h2>${staff.map(row).join('')}
      <h2>Players (${players.length})</h2>${players.map(row).join('') || '<p class="muted">No players yet.</p>'}
    </div>
    <p class="muted small"><strong>Head coach</strong>: everything. <strong>Coach</strong>: adds drills and creates/edits their own classes. <strong>Player</strong>: sees classes and drills for their groups.</p>`;

  function openForm(u) {
    const isNew = !u;
    u = u || { name: '', username: '', role: 'student', categories: [], active: 1 };
    $('#form-wrap').innerHTML = `
      <form id="uf" class="card fields">
        <h2 class="full">${isNew ? 'New user' : 'Edit ' + esc(u.name)}</h2>
        <div><label>Full name</label><input name="name" value="${esc(u.name)}" required></div>
        <div><label>Username (to sign in)</label><input name="username" value="${esc(u.username)}" ${isNew ? 'required' : 'disabled'} autocapitalize="none" autocomplete="off" placeholder="e.g. john.smith"></div>
        <div><label>Role</label><select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>${isNew ? 'Password' : 'New password (leave empty to keep)'}</label><input name="password" type="text" autocomplete="new-password" ${isNew ? 'required minlength="6"' : ''}></div>
        <div class="full"><label>Groups ${u.role === 'student' ? '' : '<span class="muted small">(for players)</span>'}</label>${catChecks('ucat', u.categories)}</div>
        ${isNew ? '' : `<div class="full checks"><label><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Active (can sign in)</label></div>`}
        <p class="error full" id="err"></p>
        <div class="row full"><button type="submit">Save</button><button type="button" class="secondary" id="cancel">Cancel</button>
          ${isNew || u.id === state.me.id ? '' : '<button type="button" class="danger" id="udel">Delete</button>'}</div>
      </form>`;
    const f = $('#uf');
    f.scrollIntoView({ behavior: 'smooth' });
    $('#cancel').addEventListener('click', () => { $('#form-wrap').innerHTML = ''; });
    $('#udel')?.addEventListener('click', async () => {
      if (!confirm(`Delete ${u.name}? To just remove their access, uncheck "Active" instead.`)) return;
      await api('DELETE', `/api/users/${u.id}`); toast('User deleted'); viewUsers();
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { name: f.name.value, role: f.role.value, categories: checked(f, 'ucat') };
      if (f.password.value) body.password = f.password.value;
      if (isNew) body.username = f.username.value; else body.active = f.active.checked;
      try {
        await api(isNew ? 'POST' : 'PUT', isNew ? '/api/users' : `/api/users/${u.id}`, body);
        toast(isNew ? `Done. Send ${body.name} their username and password.` : 'User updated');
        viewUsers();
      } catch (err) { $('#err').textContent = err.message; }
    });
  }
  $('#new').addEventListener('click', () => openForm(null));
  $('#ulist').addEventListener('click', (e) => {
    const b = e.target.closest('[data-edit]');
    if (b) openForm(users.find((u) => u.id === Number(b.dataset.edit)));
  });
}

// ---------- Groups ----------
export function viewGroups() {
  if (!isCoach()) return go('#/');
  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <h1>Groups</h1>
    <p class="muted">Player groups (e.g. Red Ball, Juniors, Adults, High Performance). Each class is for one group, and players only see their own groups.</p>
    <form id="cf" class="card fields">
      <div><input name="name" placeholder="New group" required></div>
      <div><input name="description" placeholder="Description (optional)"></div>
      <div><button type="submit">Add</button></div>
    </form>
    <div class="stack" id="list">${state.categories.map((c) => `
      <form class="card fields" data-id="${c.id}">
        <div><input name="name" value="${esc(c.name)}" required></div>
        <div><input name="description" value="${esc(c.description)}" placeholder="Description"></div>
        <div class="row"><span class="muted small">${plural(c.students, 'player')}</span>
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
