// Sign-in and profile.
import { $, app, esc, api, go, toast, state, ROLES, catTags } from '../core.js';

export async function viewLogin() {
  if (state.me) return go('#/');
  const s = await api('GET', '/api/public-settings').catch(() => ({ app_name: 'Tennis', club_name: '' }));
  document.title = s.app_name;
  app.innerHTML = `
    <div class="login card">
      <img class="logo" src="/brand/double-logo-color.png" alt="Wicha Tennis · Coral Oaks">
      <h1 class="center">Members</h1>
      <p class="center muted">${esc(s.app_name)}${s.club_name ? ` · ${esc(s.club_name)}` : ''}</p>
      <form id="f" class="stack">
        <div><label for="u">Username</label><input id="u" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" required></div>
        <div><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
        <p class="error" id="err"></p>
        <button type="submit" class="big">Sign in</button>
      </form>
      <p class="muted small center">Don’t have an account? Ask your coach.</p>
    </div>`;
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      state.me = (await api('POST', '/api/login', { username: $('#u').value, password: $('#p').value })).user;
      go('#/');
    } catch (err) { $('#err').textContent = err.message; btn.disabled = false; }
  });
}

export function viewProfile() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  app.innerHTML = `
    <h1>Profile</h1>
    <div class="card"><p><strong>${esc(state.me.name)}</strong><br><span class="muted">${esc(state.me.username)} · ${ROLES[state.me.role]}</span></p>
      ${state.me.categories.length ? `<p>${catTags(state.me.categories)}</p>` : ''}</div>
    <div class="card">
      <h2>📱 Install on your phone</h2>
      ${ios ? '<p>In Safari, tap <strong>Share</strong> (the square with an arrow) → <strong>Add to Home Screen</strong>.</p>'
        : '<p>In Chrome, tap the <strong>⋮</strong> menu → <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>'}
      <p class="muted small">It shows up as an icon and opens full screen, like an app.</p>
    </div>
    <form id="pf" class="card stack">
      <h2>Change password</h2>
      <div><label>Current password</label><input type="password" name="current" autocomplete="current-password" required></div>
      <div><label>New password</label><input type="password" name="next" autocomplete="new-password" minlength="6" required></div>
      <p class="error" id="err"></p>
      <button type="submit">Change password</button>
    </form>
    <button class="secondary big" id="out">Sign out</button>`;
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/me/password', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('Password changed'); } catch (err) { $('#err').textContent = err.message; }
  });
  $('#out').addEventListener('click', async () => { await api('POST', '/api/logout', {}); state.me = null; go('#/login'); });
}
