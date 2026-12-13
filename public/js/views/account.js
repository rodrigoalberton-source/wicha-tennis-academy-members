// Sign-in and profile.
import { $, app, esc, api, go, toast, state, onLeave, ROLES, catTags, isMember, memberTag, typeTags, parseISO, fmtShort } from '../core.js';

export async function viewLogin() {
  if (state.me) return go('#/');
  const s = await api('GET', '/api/public-settings').catch(() => ({ app_name: 'Tennis', club_name: '' }));
  document.title = s.app_name;
  document.body.classList.add('login-page');
  onLeave(() => document.body.classList.remove('login-page'));
  app.innerHTML = `
    <div class="login">
      <img class="logo" src="/brand/double-logo-white.png" alt="Wicha Tennis · Coral Oaks">
      <p class="eyebrow">High-performance tennis · Miami</p>
      <h1>Members <em>area.</em></h1>
      <p class="lede">${esc(s.app_name)}${s.club_name ? ` · ${esc(s.club_name)}` : ''}</p>
      <form id="f" class="stack">
        <div><label for="u">Username</label><input id="u" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" required></div>
        <div><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
        <p class="error" id="err"></p>
        <button type="submit" class="big">Sign in</button>
      </form>
      <p class="foot">Don’t have an account? Ask your coach.</p>
    </div>`;
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      await api('POST', '/api/login', { username: $('#u').value, password: $('#p').value });
      state.me = null; // the router loads the full profile (incl. membership) from /api/me
      go('#/');
    } catch (err) { $('#err').textContent = err.message; btn.disabled = false; }
  });
}

export async function viewProfile() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const me = (await api('GET', '/api/me')).user;
  Object.assign(state.me, me);
  const forced = !!me.must_change;
  const pwForm = `
    <form id="pf" class="card stack ${forced ? 'must' : ''}">
      <h2>${forced ? '🔑 Choose your own password' : 'Change password'}</h2>
      ${forced ? '<p>You signed in with a temporary password. Pick a new one to continue.</p>' : ''}
      <div><label>${forced ? 'Temporary password' : 'Current password'}</label><input type="password" name="current" autocomplete="current-password" required></div>
      <div><label>New password <span class="muted small">(at least 6 characters)</span></label><input type="password" name="next" autocomplete="new-password" minlength="6" required></div>
      <p class="error" id="err"></p>
      <button type="submit" class="${forced ? 'big' : ''}">${forced ? 'Save and continue' : 'Change password'}</button>
    </form>`;
  app.innerHTML = forced ? `<h1>Welcome, ${esc(me.name.split(' ')[0])}!</h1>${pwForm}<button class="secondary" id="out">Sign out</button>` : `
    <h1>Profile</h1>
    <div class="card"><p><strong>${esc(me.name)}</strong><br><span class="muted">${esc(me.username)} · ${isMember(me) ? 'Member' : ROLES[me.role]}</span></p>
      ${me.categories.length ? `<p>${catTags(me.categories)}</p>` : ''}</div>
    ${isMember(me) ? `<div class="card membership">
      <h2>💳 My membership</h2>
      <p>${memberTag(me.membership)}</p>
      <dl class="kv">
        <dt>Plan</dt><dd>${esc(me.membership.plan || 'Membership')}</dd>
        <dt>Includes</dt><dd>${typeTags(me.membership.types.join(','))}</dd>
        ${me.membership.start ? `<dt>Since</dt><dd>${esc(fmtShort(parseISO(me.membership.start)))}</dd>` : ''}
        <dt>Valid until</dt><dd>${me.membership.end ? esc(parseISO(me.membership.end).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })) : 'No end date'}</dd>
      </dl>
      <p class="muted small">To renew or change your plan, talk to your coach.</p>
    </div>` : ''}
    <form id="mf" class="card fields">
      <h2 class="full">My details</h2>
      <div class="full"><label>Name</label><input name="name" value="${esc(me.name)}" required></div>
      <div><label>Phone</label><input name="phone" type="tel" value="${esc(me.phone)}" placeholder="(305) 555-0123"></div>
      <div><label>Email</label><input name="email" type="email" value="${esc(me.email)}" autocapitalize="none" placeholder="name@email.com"></div>
      <p class="error full" id="merr"></p>
      <div class="full"><button type="submit">Save</button></div>
    </form>
    ${pwForm}
    <div class="card">
      <h2>📱 Install on your phone</h2>
      ${ios ? '<p>In Safari, tap <strong>Share</strong> (the square with an arrow) → <strong>Add to Home Screen</strong>.</p>'
        : '<p>In Chrome, tap the <strong>⋮</strong> menu → <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>'}
      <p class="muted small">It shows up as an icon and opens full screen, like an app.</p>
    </div>
    <button class="secondary big" id="out">Sign out</button>`;
  $('#mf')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('PUT', '/api/me', Object.fromEntries(new FormData(e.target)));
      Object.assign(state.me, r.user); $('#merr').textContent = ''; toast('Saved');
    } catch (err) { $('#merr').textContent = err.message; }
  });
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/api/me/password', Object.fromEntries(new FormData(e.target)));
      e.target.reset(); toast('Password changed');
      if (forced) { state.me.must_change = false; go('#/'); }
    } catch (err) { $('#err').textContent = err.message; }
  });
  $('#out').addEventListener('click', async () => { await api('POST', '/api/logout', {}); state.me = null; go('#/login'); });
}
