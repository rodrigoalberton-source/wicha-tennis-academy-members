// Administración (solo coach principal): club y canchas, usuarios, categorías.
import { $, app, esc, api, go, toast, state, isCoach, ROLES, catTags, catChecks, checked } from '../core.js';

const reloadSettings = async () => { state.settings = await api('GET', '/api/settings'); };

// ---------- Club ----------
export function viewClub() {
  if (!isCoach()) return go('#/');
  const s = state.settings;
  app.innerHTML = `
    <h1>Club</h1>
    <div class="menu-grid">
      <a class="card card-link" href="#/usuarios"><strong>👥 Usuarios</strong><span class="muted small">Coaches y alumnos</span></a>
      <a class="card card-link" href="#/categorias"><strong>🏷️ Categorías</strong><span class="muted small">Grupos de alumnos</span></a>
      <a class="card card-link" href="#/drills/importar"><strong>📄 Importar drills</strong><span class="muted small">Desde Excel / Sheets</span></a>
      <a class="card card-link" href="/api/export" download><strong>💾 Backup</strong><span class="muted small">Descargar todo (JSON)</span></a>
    </div>
    <form id="sf" class="card fields">
      <h2 class="full">Datos generales</h2>
      <div><label>Nombre de la app</label><input name="app_name" value="${esc(s.app_name)}"></div>
      <div><label>Club</label><input name="club_name" value="${esc(s.club_name)}"></div>
      <div><label>Primer turno</label><input type="time" name="day_start" value="${esc(s.day_start)}"></div>
      <div><label>Fin del último turno</label><input type="time" name="day_end" value="${esc(s.day_end === '24:00' ? '23:59' : s.day_end)}"></div>
      <div><label>Duración de cada turno</label><select name="slot_minutes">${[30, 45, 60, 90, 120].map((m) => `<option value="${m}" ${s.slot_minutes === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></div>
      <div class="row full"><button type="submit">Guardar</button></div>
    </form>
    <div class="card">
      <h2>Canchas</h2>
      <div id="courts" class="stack">${s.courts.map((c) => `
        <form class="row court-row" data-id="${c.id}">
          <input name="name" value="${esc(c.name)}" required>
          <label class="inline"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Activa</label>
          <button type="submit" class="secondary">Guardar</button>
          <button type="button" class="danger" data-del="${c.id}" aria-label="Borrar cancha">✕</button>
        </form>`).join('')}</div>
      <form id="cf" class="row court-row"><input name="name" placeholder="Nueva cancha" required><button type="submit">Agregar</button></form>
    </div>`;
  $('#sf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (body.day_end === '23:59') body.day_end = '24:00';
    try { await api('PUT', '/api/settings', body); await reloadSettings(); toast('Guardado'); viewClub(); document.title = state.settings.app_name; } catch (err) { toast(err.message, true); }
  });
  $('#courts').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api('PUT', `/api/courts/${f.dataset.id}`, { name: f.name.value, active: f.active.checked }); await reloadSettings(); toast('Cancha guardada'); } catch (err) { toast(err.message, true); }
  });
  $('#courts').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!confirm('¿Borrar esta cancha? Las clases que la usaban quedan "sin cancha". Si es temporal, mejor desmarcá "Activa".')) return;
    await api('DELETE', `/api/courts/${b.dataset.del}`); await reloadSettings(); viewClub();
  });
  $('#cf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/courts', { name: e.target.name.value }); await reloadSettings(); viewClub(); } catch (err) { toast(err.message, true); }
  });
}

// ---------- Usuarios ----------
export async function viewUsers() {
  if (!isCoach()) return go('#/');
  const users = await api('GET', '/api/users');
  const group = (role) => users.filter((u) => u.role === role || (role === 'subcoach' && u.role === 'coach'));
  const row = (u) => `<button type="button" class="card user-row" data-edit="${u.id}">
      <div><strong>${esc(u.name)}</strong> ${u.active ? '' : '<span class="tag off">inactivo</span>'}<br>
      <span class="muted small">${esc(u.username)} · ${ROLES[u.role]}</span></div>
      <div class="small">${catTags(u.categories)}</div></button>`;
  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <div class="row spread"><h1>Usuarios</h1><button id="new">+ Nuevo</button></div>
    <div id="form-wrap"></div>
    <div id="ulist">
    <h2>Coaches (${group('subcoach').length})</h2>${group('subcoach').map(row).join('')}
    <h2>Alumnos (${group('student').length})</h2>${group('student').map(row).join('') || '<p class="muted">Todavía no hay alumnos.</p>'}
    </div>
    <p class="muted small"><strong>Coach principal</strong>: todo. <strong>Coach</strong>: carga drills y arma/edita sus clases. <strong>Alumno</strong>: ve las clases y drills de sus categorías.</p>`;

  function openForm(u) {
    const isNew = !u;
    u = u || { name: '', username: '', role: 'student', categories: [], active: 1 };
    $('#form-wrap').innerHTML = `
      <form id="uf" class="card fields">
        <h2 class="full">${isNew ? 'Nuevo usuario' : 'Editar ' + esc(u.name)}</h2>
        <div><label>Nombre y apellido</label><input name="name" value="${esc(u.name)}" required></div>
        <div><label>Usuario (para entrar)</label><input name="username" value="${esc(u.username)}" ${isNew ? 'required' : 'disabled'} autocapitalize="none" autocomplete="off" placeholder="ej: juan.perez"></div>
        <div><label>Rol</label><select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>${isNew ? 'Contraseña' : 'Nueva contraseña (vacío = no cambiar)'}</label><input name="password" type="text" autocomplete="new-password" ${isNew ? 'required minlength="6"' : ''}></div>
        <div class="full"><label>Categorías ${u.role === 'student' ? '' : '<span class="muted small">(para alumnos)</span>'}</label>${catChecks('ucat', u.categories)}</div>
        ${isNew ? '' : `<div class="full checks"><label><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Activo (puede entrar)</label></div>`}
        <p class="error full" id="err"></p>
        <div class="row full"><button type="submit">Guardar</button><button type="button" class="secondary" id="cancel">Cancelar</button>
          ${isNew || u.id === state.me.id ? '' : '<button type="button" class="danger" id="udel">Borrar</button>'}</div>
      </form>`;
    const f = $('#uf');
    f.scrollIntoView({ behavior: 'smooth' });
    $('#cancel').addEventListener('click', () => { $('#form-wrap').innerHTML = ''; });
    $('#udel')?.addEventListener('click', async () => {
      if (!confirm(`¿Borrar a ${u.name}? Si solo querés quitarle el acceso, desmarcá "Activo".`)) return;
      await api('DELETE', `/api/users/${u.id}`); toast('Usuario borrado'); viewUsers();
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { name: f.name.value, role: f.role.value, categories: checked(f, 'ucat') };
      if (f.password.value) body.password = f.password.value;
      if (isNew) body.username = f.username.value; else body.active = f.active.checked;
      try {
        await api(isNew ? 'POST' : 'PUT', isNew ? '/api/users' : `/api/users/${u.id}`, body);
        toast(isNew ? `Listo. Pasale a ${body.name} su usuario y contraseña.` : 'Usuario actualizado');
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

// ---------- Categorías ----------
export function viewCategories() {
  if (!isCoach()) return go('#/');
  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <h1>Categorías</h1>
    <p class="muted">Grupos de alumnos (ej: Mini tenis, Juveniles, Adultos, Competencia). Cada clase es para una categoría y cada alumno ve solo las suyas.</p>
    <form id="cf" class="card fields">
      <div><input name="name" placeholder="Nueva categoría" required></div>
      <div><input name="description" placeholder="Descripción (opcional)"></div>
      <div><button type="submit">Agregar</button></div>
    </form>
    <div class="stack" id="list">${state.categories.map((c) => `
      <form class="card fields" data-id="${c.id}">
        <div><input name="name" value="${esc(c.name)}" required></div>
        <div><input name="description" value="${esc(c.description)}" placeholder="Descripción"></div>
        <div class="row"><span class="muted small">${c.students} alumno${c.students === 1 ? '' : 's'}</span>
          <button type="submit" class="secondary">Guardar</button>
          <button type="button" class="danger" data-del="${c.id}">Borrar</button></div>
      </form>`).join('') || '<p class="muted">Todavía no hay categorías.</p>'}</div>`;
  const reload = async () => { state.categories = await api('GET', '/api/categories'); viewCategories(); };
  $('#cf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/categories', Object.fromEntries(new FormData(e.target))); toast('Categoría creada'); reload(); } catch (err) { toast(err.message, true); }
  });
  $('#list').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('PUT', `/api/categories/${e.target.dataset.id}`, Object.fromEntries(new FormData(e.target))); toast('Guardado'); reload(); } catch (err) { toast(err.message, true); }
  });
  $('#list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!confirm('¿Borrar esta categoría? Se borran también sus clases.')) return;
    await api('DELETE', `/api/categories/${b.dataset.del}`); toast('Categoría borrada'); reload();
  });
}
