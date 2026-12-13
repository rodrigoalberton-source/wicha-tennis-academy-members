// People (head coach only): coaches and players with contact details, usernames,
// temporary passwords and password resets.
import { $, app, esc, api, go, toast, state, isCoach, ROLES, catTags, catChecks, checked } from '../core.js';

const LOCALE = 'en-US';
const initials = (name) => String(name || '?').split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const telHref = (p) => `tel:${p.replace(/[^\d+]/g, '')}`;
// WhatsApp needs the full international number; 10-digit numbers are assumed to be US (+1).
const waNumber = (p) => { const d = p.replace(/\D/g, ''); return d.length === 10 ? `1${d}` : d; };
const lastSeen = (s) => {
  if (!s) return 'Never signed in';
  const d = new Date(s.replace(' ', 'T') + 'Z');
  return `Last sign-in ${d.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric' })}, ${d.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' })}`;
};
// Same style as the server's temporary passwords, e.g. "court-4827-kp".
function suggestPassword() {
  const words = ['ace', 'court', 'serve', 'volley', 'rally', 'smash', 'lob', 'spin', 'net', 'deuce', 'clay', 'match'];
  const r = crypto.getRandomValues(new Uint32Array(3));
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  return `${words[r[0] % words.length]}-${1000 + (r[1] % 9000)}-${letters[r[2] % 23]}${letters[(r[2] >>> 8) % 23]}`;
}

// Card shown after creating a user or resetting a password: the only time the password is visible.
function credentialsHtml(u, password, title) {
  const first = u.name.split(' ')[0];
  const msg = `Hi ${first}! Your ${state.settings?.app_name || 'members'} login:\n${location.origin}\nUsername: ${u.username}\nPassword: ${password}\nYou’ll choose your own password after signing in.`;
  const enc = encodeURIComponent(msg);
  return `
    <div class="card creds" id="creds">
      <h2>${esc(title)}</h2>
      <p class="muted small">Send these to ${esc(first)} now. For security the password can’t be shown again (you can always reset it).</p>
      <dl class="kv">
        <dt>Link</dt><dd>${esc(location.origin)}</dd>
        <dt>Username</dt><dd><strong>${esc(u.username)}</strong></dd>
        <dt>Password</dt><dd><strong class="pw">${esc(password)}</strong></dd>
      </dl>
      <div class="share-row">
        <button type="button" id="copy">📋 Copy</button>
        ${u.phone ? `<a class="btn secondary" href="https://wa.me/${waNumber(u.phone)}?text=${enc}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="btn secondary" href="sms:${u.phone.replace(/[^\d+]/g, '')}?&body=${enc}">Text</a>` : ''}
        ${u.email ? `<a class="btn secondary" href="mailto:${esc(u.email)}?subject=${encodeURIComponent('Your login')}&body=${enc}">Email</a>` : ''}
      </div>
    </div>`;
}
function bindCredentials(u, password) {
  const first = u.name.split(' ')[0];
  const msg = `Hi ${first}! Your ${state.settings?.app_name || 'members'} login:\n${location.origin}\nUsername: ${u.username}\nPassword: ${password}\nYou’ll choose your own password after signing in.`;
  $('#copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(msg); toast('Copied. Paste it in a message.'); } catch { toast('Couldn’t copy. Select the text instead.', true); }
  });
  $('#creds').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- List ----------
export async function viewUsers(q = {}) {
  if (!isCoach()) return go('#/');
  const users = await api('GET', '/api/users');
  const tab = q.tab === 'players' ? 'players' : 'coaches';
  const staff = users.filter((u) => u.role !== 'student');
  const players = users.filter((u) => u.role === 'student');
  const row = (u) => `<a class="card person" href="#/user/${u.id}" data-search="${esc([u.name, u.username, u.email, u.phone].join(' ').toLowerCase())}">
      <span class="avatar ${u.active ? '' : 'off'}">${esc(initials(u.name))}</span>
      <span class="person-main"><strong>${esc(u.name)}</strong>
        ${u.active ? '' : '<span class="tag off">inactive</span>'}${u.must_change_password ? '<span class="tag level">temp password</span>' : ''}<br>
        <span class="muted small">${esc(ROLES[u.role])} · ${esc(u.username)}${u.phone ? ' · ' + esc(u.phone) : ''}</span></span>
      <span class="chev">›</span></a>`;
  const list = tab === 'players' ? players : staff;
  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <div class="row spread"><h1>People</h1><a class="btn" href="#/user/new?role=${tab === 'players' ? 'student' : 'subcoach'}">+ New</a></div>
    <div class="seg">
      <a href="#/users" class="${tab === 'coaches' ? 'on' : ''}">Coaches (${staff.length})</a>
      <a href="#/users?tab=players" class="${tab === 'players' ? 'on' : ''}">Players (${players.length})</a>
    </div>
    <input id="q" type="search" placeholder="Search name, username, phone, email…" autocomplete="off">
    <div id="plist">${list.map(row).join('') || `<p class="muted">No ${tab} yet.</p>`}</div>
    <p class="muted small">Tap someone to see their details, call or message them, or reset their password.</p>`;
  $('#q').addEventListener('input', (e) => {
    const t = e.target.value.trim().toLowerCase();
    for (const el of app.querySelectorAll('.person')) el.classList.toggle('hidden', !!t && !el.dataset.search.includes(t));
  });
}

// ---------- Profile card ----------
export async function viewUser(id, q = {}) {
  if (!isCoach()) return go('#/');
  const users = await api('GET', '/api/users');
  const u = users.find((x) => x.id === id);
  if (!u) return go('#/users');
  const me = u.id === state.me.id;
  const back = u.role === 'student' ? '#/users?tab=players' : '#/users';
  app.innerHTML = `
    <a href="${back}" class="back">‹ People</a>
    <div class="card profile-head">
      <span class="avatar big ${u.active ? '' : 'off'}">${esc(initials(u.name))}</span>
      <div><h1>${esc(u.name)}</h1>
        <p class="muted">${esc(ROLES[u.role])}${u.active ? '' : ' · <span class="tag off">inactive</span>'}</p></div>
    </div>
    ${u.phone || u.email ? `<div class="contact-row">
      ${u.phone ? `<a class="btn secondary" href="${telHref(u.phone)}">📞 Call</a>
        <a class="btn secondary" href="https://wa.me/${waNumber(u.phone)}" target="_blank" rel="noopener">💬 WhatsApp</a>
        <a class="btn secondary" href="sms:${u.phone.replace(/[^\d+]/g, '')}">✉️ Text</a>` : ''}
      ${u.email ? `<a class="btn secondary" href="mailto:${esc(u.email)}">📧 Email</a>` : ''}
    </div>` : ''}
    <div id="creds-wrap"></div>
    <div class="card">
      <dl class="kv">
        <dt>Username</dt><dd><strong>${esc(u.username)}</strong></dd>
        <dt>Password</dt><dd>${u.must_change_password ? 'Temporary – they’ll choose their own after signing in' : 'Set by them (hidden)'}</dd>
        <dt>Phone</dt><dd>${u.phone ? `<a href="${telHref(u.phone)}">${esc(u.phone)}</a>` : '<span class="muted">—</span>'}</dd>
        <dt>Email</dt><dd>${u.email ? `<a href="mailto:${esc(u.email)}">${esc(u.email)}</a>` : '<span class="muted">—</span>'}</dd>
        ${u.role === 'student' || u.categories.length ? `<dt>Groups</dt><dd>${catTags(u.categories) || '<span class="muted">—</span>'}</dd>` : ''}
        <dt>Activity</dt><dd>${esc(lastSeen(u.last_login_at))}</dd>
        ${u.notes ? `<dt>Notes</dt><dd class="pre">${esc(u.notes)}</dd>` : ''}
      </dl>
    </div>
    <div class="stack">
      <a class="btn big" href="#/user/${u.id}/edit">✏️ Edit details</a>
      ${me ? '<a class="btn secondary big" href="#/profile">Change my password (Profile)</a>'
        : '<button type="button" class="secondary big" id="reset">🔑 Reset password</button>'}
    </div>`;
  if (q.created) {
    const pw = sessionStorage.getItem('newpw');
    sessionStorage.removeItem('newpw');
    if (pw) { $('#creds-wrap').innerHTML = credentialsHtml(u, pw, 'Account created'); bindCredentials(u, pw); }
  }
  $('#reset')?.addEventListener('click', async () => {
    if (!confirm(`Reset ${u.name}’s password?\n\nThey’ll get a new temporary password and will be signed out of their devices.`)) return;
    try {
      const r = await api('POST', `/api/users/${u.id}/reset-password`, {});
      $('#creds-wrap').innerHTML = credentialsHtml(r.user, r.password, 'New temporary password');
      bindCredentials(r.user, r.password);
    } catch (err) { toast(err.message, true); }
  });
}

// ---------- Create / edit ----------
export async function viewUserForm(id, q = {}) {
  if (!isCoach()) return go('#/');
  const isNew = !id;
  let u = { name: '', username: '', role: ['coach', 'subcoach', 'student'].includes(q.role) ? q.role : 'subcoach', phone: '', email: '', notes: '', categories: [], active: 1 };
  if (!isNew) {
    u = (await api('GET', '/api/users')).find((x) => x.id === id);
    if (!u) return go('#/users');
  }
  const me = !isNew && u.id === state.me.id;
  app.innerHTML = `
    <a href="${isNew ? '#/users' : `#/user/${u.id}`}" class="back">‹ ${isNew ? 'People' : esc(u.name)}</a>
    <h1>${isNew ? 'New person' : 'Edit details'}</h1>
    <form id="uf" class="card fields">
      <div class="full"><label>Full name</label><input name="name" value="${esc(u.name)}" required autocomplete="off"></div>
      <div><label>Role</label><select name="role" ${me ? 'disabled' : ''}>${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label>Username (to sign in)</label><input name="username" value="${esc(u.username)}" required autocapitalize="none" autocorrect="off" autocomplete="off" placeholder="e.g. john.smith"></div>
      <div><label>Phone</label><input name="phone" type="tel" value="${esc(u.phone)}" placeholder="(305) 555-0123" autocomplete="off"></div>
      <div><label>Email</label><input name="email" type="email" value="${esc(u.email)}" autocapitalize="none" placeholder="name@email.com" autocomplete="off"></div>
      ${isNew ? `<div class="full"><label>Password</label>
        <div class="pwrow"><input name="password" id="pw" type="text" value="${suggestPassword()}" required minlength="6" autocomplete="off" autocapitalize="none">
        <button type="button" class="secondary" id="gen" title="New suggestion">↻</button></div>
        <p class="muted small">They’ll be asked to choose their own after the first sign-in.</p></div>` : ''}
      <div class="full" id="groups-wrap"><label>Groups <span class="muted small">(which classes and drills a player sees)</span></label>${catChecks('ucat', u.categories)}</div>
      <div class="full"><label>Private notes <span class="muted small">(only you see these)</span></label><textarea name="notes" rows="3" placeholder="e.g. Available Mon/Wed/Fri · USPTA certified">${esc(u.notes)}</textarea></div>
      ${isNew || me ? '' : `<div class="full checks"><label><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Active (can sign in)</label></div>`}
      <p class="error full" id="err"></p>
      <div class="row full"><button type="submit" class="big">${isNew ? 'Create account' : 'Save'}</button>
        ${isNew || me ? '' : '<button type="button" class="danger" id="udel">Delete</button>'}</div>
    </form>
    <p class="muted small"><strong>Head coach</strong>: everything. <strong>Coach</strong>: adds drills and creates/edits their own classes. <strong>Player</strong>: sees classes and drills for their groups.</p>`;
  const f = $('#uf');
  const syncGroups = () => $('#groups-wrap').classList.toggle('hidden', f.role.value !== 'student' && !u.categories.length);
  f.role.addEventListener('change', syncGroups); syncGroups();
  $('#gen')?.addEventListener('click', () => { $('#pw').value = suggestPassword(); });
  $('#udel')?.addEventListener('click', async () => {
    if (!confirm(`Delete ${u.name}? This can’t be undone.\n\nTo just remove their access, uncheck "Active" instead.`)) return;
    try { await api('DELETE', `/api/users/${u.id}`); toast('Deleted'); go(u.role === 'student' ? '#/users?tab=players' : '#/users'); } catch (err) { $('#err').textContent = err.message; }
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { name: f.name.value, username: f.username.value.trim(), phone: f.phone.value, email: f.email.value.trim(), notes: f.notes.value, categories: checked(f, 'ucat') };
    if (!me) body.role = f.role.value;
    if (isNew) body.password = f.password.value; else if (!me) body.active = f.active.checked;
    const btn = $('button[type=submit]', f); btn.disabled = true;
    try {
      const saved = await api(isNew ? 'POST' : 'PUT', isNew ? '/api/users' : `/api/users/${u.id}`, body);
      if (me) Object.assign(state.me, { name: saved.name, username: saved.username });
      if (isNew) { sessionStorage.setItem('newpw', body.password); go(`#/user/${saved.id}?created=1`); } else { toast('Saved'); go(`#/user/${saved.id}`); }
    } catch (err) { $('#err').textContent = err.message; btn.disabled = false; }
  });
}
