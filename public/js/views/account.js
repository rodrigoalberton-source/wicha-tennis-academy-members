// Login y perfil.
import { $, app, esc, api, go, toast, state, ROLES, catTags } from '../core.js';

export async function viewLogin() {
  if (state.me) return go('#/');
  const s = await api('GET', '/api/public-settings').catch(() => ({ app_name: 'Tenis', club_name: '' }));
  document.title = s.app_name;
  app.innerHTML = `
    <div class="login card">
      <img class="logo" src="/icon.svg" alt="">
      <h1 class="center">${esc(s.app_name)}</h1>
      <p class="center muted">Área de miembros${s.club_name ? ` · ${esc(s.club_name)}` : ''}</p>
      <form id="f" class="stack">
        <div><label for="u">Usuario</label><input id="u" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" required></div>
        <div><label for="p">Contraseña</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
        <p class="error" id="err"></p>
        <button type="submit" class="big">Entrar</button>
      </form>
      <p class="muted small center">¿No tenés usuario? Pedíselo a tu coach.</p>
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
    <h1>Mi perfil</h1>
    <div class="card"><p><strong>${esc(state.me.name)}</strong><br><span class="muted">${esc(state.me.username)} · ${ROLES[state.me.role]}</span></p>
      ${state.me.categories.length ? `<p>${catTags(state.me.categories)}</p>` : ''}</div>
    <div class="card">
      <h2>📱 Instalar en el celular</h2>
      ${ios ? '<p>En Safari tocá <strong>Compartir</strong> (el cuadrado con flecha) → <strong>Agregar a inicio</strong>.</p>'
        : '<p>En Chrome tocá el menú <strong>⋮</strong> → <strong>Instalar app</strong> o <strong>Agregar a pantalla principal</strong>.</p>'}
      <p class="muted small">Queda como un ícono más y se abre a pantalla completa.</p>
    </div>
    <form id="pf" class="card stack">
      <h2>Cambiar contraseña</h2>
      <div><label>Contraseña actual</label><input type="password" name="current" autocomplete="current-password" required></div>
      <div><label>Nueva contraseña</label><input type="password" name="next" autocomplete="new-password" minlength="6" required></div>
      <p class="error" id="err"></p>
      <button type="submit">Cambiar contraseña</button>
    </form>
    <button class="secondary big" id="out">Cerrar sesión</button>`;
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/me/password', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('Contraseña cambiada'); } catch (err) { $('#err').textContent = err.message; }
  });
  $('#out').addEventListener('click', async () => { await api('POST', '/api/logout', {}); state.me = null; go('#/login'); });
}
