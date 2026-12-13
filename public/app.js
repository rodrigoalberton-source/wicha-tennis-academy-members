'use strict';
/* Área de miembros – Tenis Drills (SPA sin dependencias) */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LEVELS = { todos: 'Todos los niveles', principiante: 'Principiante', intermedio: 'Intermedio', avanzado: 'Avanzado', competencia: 'Competencia' };
const ROLES = { coach: 'Coach', subcoach: 'Sub-coach', student: 'Alumno' };

const state = { me: null, categories: [] };
const isStaff = () => state.me && ['coach', 'subcoach'].includes(state.me.role);
const isCoach = () => state.me && state.me.role === 'coach';

// ---------- API ----------
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me) { state.me = null; go('#/login'); }
  if (!res.ok) throw new Error(data.error || 'Error inesperado');
  return data;
}

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), 3000);
}

// ---------- Fechas ----------
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
const fmtDay = (s) => parseISO(s).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = (d) => d.toLocaleDateString('es', { day: 'numeric', month: 'short' });

const catName = (id) => (state.categories.find((c) => c.id === id) || {}).name || '';
const catTags = (ids) => ids.map((id) => `<span class="tag">${esc(catName(id))}</span>`).join('');
const catOptions = (sel, empty) =>
  (empty ? `<option value="">${esc(empty)}</option>` : '') +
  state.categories.map((c) => `<option value="${c.id}" ${String(c.id) === String(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const catChecks = (name, selected = []) => state.categories.length
  ? `<div class="checks">${state.categories.map((c) => `<label><input type="checkbox" name="${name}" value="${c.id}" ${selected.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>`
  : '<p class="muted small">Todavía no hay categorías. ' + (isCoach() ? '<a href="#/categorias">Crear categorías</a>' : '') + '</p>';
const checked = (form, name) => $$(`input[name="${name}"]:checked`, form).map((i) => Number(i.value));

// ---------- Router ----------
function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }

const routes = [
  [/^#\/login$/, viewLogin, true],
  [/^#\/?$/, viewAgenda],
  [/^#\/plan\/new$/, (q) => viewPlanForm(null, q)],
  [/^#\/plan\/(\d+)\/edit$/, (q, id) => viewPlanForm(Number(id), q)],
  [/^#\/plan\/(\d+)$/, (q, id) => viewPlan(Number(id))],
  [/^#\/drills$/, viewDrills],
  [/^#\/drill\/new$/, () => viewDrillForm(null)],
  [/^#\/drill\/(\d+)\/edit$/, (q, id) => viewDrillForm(Number(id))],
  [/^#\/drill\/(\d+)$/, (q, id) => viewDrill(Number(id))],
  [/^#\/usuarios$/, viewUsers],
  [/^#\/categorias$/, viewCategories],
  [/^#\/perfil$/, viewProfile],
];

async function route() {
  const [path, qs] = (location.hash || '#/').split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const match = routes.map(([re, fn, pub]) => [path.match(re), fn, pub]).find(([m]) => m);
  if (!match) return go('#/');
  const [m, fn, pub] = match;

  if (!pub && !state.me) {
    try { state.me = (await api('GET', '/api/me')).user; } catch { return go('#/login'); }
  }
  if (state.me && !pub) state.categories = await api('GET', '/api/categories').catch(() => []);
  renderNav(path);
  window.scrollTo(0, 0);
  try { await fn(q, ...m.slice(1)); } catch (e) { app.innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p><a href="#/">Volver al inicio</a></div>`; }
}
window.addEventListener('hashchange', route);

function renderNav(path) {
  $('#topbar').classList.toggle('hidden', !state.me || path === '#/login');
  if (!state.me) return;
  const links = [['#/', 'Agenda'], ['#/drills', 'Drills']];
  if (isCoach()) links.push(['#/usuarios', 'Usuarios'], ['#/categorias', 'Categorías']);
  links.push(['#/perfil', state.me.name.split(' ')[0]]);
  const base = path.replace(/^#\/(plan|drill)\/.*/, (_, a) => (a === 'drill' ? '#/drills' : '#/'));
  $('#nav').innerHTML = links.map(([h, t]) => `<a href="${h}" class="${base === h || (h === '#/' && base === '#') ? 'active' : ''}">${esc(t)}</a>`).join('');
}

// ---------- Login ----------
function viewLogin() {
  if (state.me) return go('#/');
  app.innerHTML = `
    <div class="login card">
      <img class="logo" src="/icon.svg" alt="">
      <h1 class="center">Área de miembros</h1>
      <form id="f" class="stack">
        <div><label for="u">Usuario</label><input id="u" name="username" autocomplete="username" autocapitalize="none" required></div>
        <div><label for="p">Contraseña</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
        <p class="error" id="err"></p>
        <button type="submit" class="full-w">Entrar</button>
      </form>
      <p class="muted small center">¿No tenés usuario? Pedíselo a tu coach.</p>
    </div>`;
  $('#u').focus();
  $('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      const r = await api('POST', '/api/login', { username: $('#u').value, password: $('#p').value });
      state.me = r.user;
      go('#/');
    } catch (err) { $('#err').textContent = err.message; btn.disabled = false; }
  });
}

// ---------- Agenda (semana) ----------
async function viewAgenda(q) {
  const start = mondayOf(q.semana ? parseISO(q.semana) : new Date());
  const end = addDays(start, 6);
  const cat = q.cat || '';
  const params = new URLSearchParams({ from: iso(start), to: iso(end) });
  if (cat) params.set('category', cat);
  const plans = await api('GET', '/api/plans?' + params);
  const today = iso(new Date());
  const link = (w, c = cat) => `#/?semana=${iso(w)}${c ? '&cat=' + c : ''}`;

  const days = [...Array(7)].map((_, i) => iso(addDays(start, i)));
  const myCats = state.me.role === 'student' ? state.categories.filter((c) => state.me.categories.includes(c.id)) : [];

  app.innerHTML = `
    <div class="row spread">
      <h1>${state.me.role === 'student' ? 'Mis prácticas' : 'Agenda de prácticas'}</h1>
      ${isStaff() ? `<a class="btn" href="#/plan/new?date=${days.includes(today) ? today : iso(start)}${cat ? '&cat=' + cat : ''}">+ Nuevo plan</a>` : ''}
    </div>
    ${state.me.role === 'student' ? `<p class="muted small">Tus categorías: ${myCats.length ? myCats.map((c) => `<span class="tag">${esc(c.name)}</span>`).join('') : 'ninguna todavía (avisale a tu coach)'}</p>` : ''}
    <div class="row spread card">
      <a class="btn secondary" href="${link(addDays(start, -7))}">‹ Anterior</a>
      <strong>${fmtShort(start)} – ${fmtShort(end)}</strong>
      <a class="btn secondary" href="${link(addDays(start, 7))}">Siguiente ›</a>
    </div>
    ${isStaff() ? `<div class="row"><select id="cat">${catOptions(cat, 'Todas las categorías')}</select>
      ${!days.includes(today) ? `<a href="${link(new Date())}">Ir a hoy</a>` : ''}</div>` : (!days.includes(today) ? `<p><a href="${link(new Date())}">Ir a esta semana</a></p>` : '')}
    <div class="stack">
      ${days.map((d) => {
        const list = plans.filter((p) => p.date === d);
        return `<section class="day ${d === today ? 'today' : ''}">
          <div class="day-head">${d === today ? 'Hoy · ' : ''}${esc(fmtDay(d))}</div>
          ${list.length ? list.map((p) => `
            <a class="card card-link plan-item" href="#/plan/${p.id}">
              <div><strong>${esc(p.title || 'Práctica')}</strong><br><span class="tag">${esc(p.category_name)}</span></div>
              <div class="muted small">${p.drill_count} drill${p.drill_count === 1 ? '' : 's'}${p.total_min ? ` · ${p.total_min} min` : ''}</div>
            </a>`).join('') : `<div class="empty-day">Sin práctica ${isStaff() ? `· <a href="#/plan/new?date=${d}${cat ? '&cat=' + cat : ''}">planificar</a>` : ''}</div>`}
        </section>`;
      }).join('')}
    </div>`;
  const sel = $('#cat');
  if (sel) sel.addEventListener('change', () => go(link(start, sel.value)));
}

// ---------- Ver plan ----------
async function viewPlan(id) {
  const p = await api('GET', `/api/plans/${id}`);
  const total = p.drills.reduce((s, d) => s + (d.minutes ?? d.duration_min ?? 0), 0);
  app.innerHTML = `
    <a href="#/?semana=${p.date}">‹ Volver a la agenda</a>
    <h1>${esc(p.title || 'Práctica')}</h1>
    <p><strong class="pre">${esc(fmtDay(p.date))}</strong> · <span class="tag">${esc(p.category_name)}</span>
      ${total ? `· <span class="total">${total} min en total</span>` : ''}</p>
    ${p.notes ? `<div class="note">${esc(p.notes)}</div>` : ''}
    <h2>Drills (${p.drills.length})</h2>
    ${p.drills.length ? `<ol class="steps">${p.drills.map((d) => `
      <li class="card">
        <div class="row spread"><a href="#/drill/${d.drill_id}"><strong>${esc(d.title)}</strong></a>
          <span class="muted small">${d.minutes ?? d.duration_min ?? '–'} min</span></div>
        ${d.objective ? `<div class="muted small">${esc(d.objective)}</div>` : ''}
        ${d.notes ? `<div class="note small">${esc(d.notes)}</div>` : ''}
      </li>`).join('')}</ol>` : '<p class="muted">Este plan todavía no tiene drills.</p>'}
    ${isStaff() ? `<div class="row">
      <a class="btn" href="#/plan/${p.id}/edit">Editar</a>
      <button class="secondary" id="dup">Duplicar a otra fecha</button>
      <button class="danger" id="del">Borrar</button></div>
      <p class="muted small">Creado por ${esc(p.created_by_name || '—')}</p>` : ''}`;
  if (!isStaff()) return;
  $('#dup').addEventListener('click', async () => {
    const date = prompt('¿Para qué fecha? (AAAA-MM-DD)', iso(addDays(parseISO(p.date), 7)));
    if (!date) return;
    try { const n = await api('POST', `/api/plans/${p.id}/duplicate`, { date }); toast('Plan duplicado'); go(`#/plan/${n.id}`); } catch (e) { toast(e.message, true); }
  });
  $('#del').addEventListener('click', async () => {
    if (!confirm('¿Borrar este plan?')) return;
    await api('DELETE', `/api/plans/${p.id}`); toast('Plan borrado'); go(`#/?semana=${p.date}`);
  });
}

// ---------- Crear / editar plan ----------
async function viewPlanForm(id, q) {
  if (!isStaff()) return go('#/');
  const [plan, drills] = await Promise.all([
    id ? api('GET', `/api/plans/${id}`) : { date: q.date || iso(new Date()), category_id: q.cat || '', title: '', notes: '', drills: [] },
    api('GET', '/api/drills'),
  ]);
  if (!state.categories.length) {
    app.innerHTML = `<div class="card">Primero hay que crear al menos una categoría. ${isCoach() ? '<a href="#/categorias">Crear categorías</a>' : 'Pedíselo al coach.'}</div>`;
    return;
  }
  let selected = plan.drills.map((d) => ({ drill_id: d.drill_id, minutes: d.minutes ?? '', notes: d.notes || '' }));
  const byId = Object.fromEntries(drills.map((d) => [d.id, d]));

  app.innerHTML = `
    <a href="${id ? `#/plan/${id}` : '#/'}">‹ Cancelar</a>
    <h1>${id ? 'Editar plan' : 'Nuevo plan de práctica'}</h1>
    <form id="f" class="stack">
      <div class="card fields">
        <div><label>Fecha</label><input type="date" name="date" value="${esc(plan.date)}" required></div>
        <div><label>Categoría</label><select name="category_id" required>${catOptions(plan.category_id, 'Elegí…')}</select></div>
        <div class="full"><label>Título (opcional)</label><input name="title" value="${esc(plan.title)}" placeholder="Ej: Derecha cruzada + saque"></div>
        <div class="full"><label>Notas para el grupo (opcional)</label><textarea name="notes" placeholder="Calentamiento, foco del día, qué traer…">${esc(plan.notes)}</textarea></div>
      </div>
      <div class="card">
        <div class="row spread"><h2>Drills del plan</h2><span class="total" id="total"></span></div>
        <div id="sel"></div>
        <h2>Agregar drills</h2>
        <div class="filters"><input id="pq" placeholder="Buscar drill…"><select id="pcat">${catOptions(plan.category_id, 'Todas las categorías')}</select></div>
        <div class="picker" id="picker"></div>
        ${drills.length ? '' : '<p class="muted small">No hay drills cargados. <a href="#/drill/new">Cargar el primero</a></p>'}
      </div>
      <p class="error" id="err"></p>
      <div class="row"><button type="submit">Guardar plan</button><a class="btn secondary" href="${id ? `#/plan/${id}` : '#/'}">Cancelar</a></div>
    </form>`;

  const form = $('#f');
  function renderSelected() {
    $('#sel').innerHTML = selected.length ? selected.map((s, i) => {
      const d = byId[s.drill_id] || { title: '(drill borrado)' };
      return `<div class="card sel-drill" data-i="${i}">
        <div class="row spread"><strong>${i + 1}. ${esc(d.title)}</strong>
          <div class="row"><button type="button" class="icon" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Subir">↑</button>
          <button type="button" class="icon" data-act="down" ${i === selected.length - 1 ? 'disabled' : ''} aria-label="Bajar">↓</button>
          <button type="button" class="icon" data-act="rm" aria-label="Quitar">✕</button></div></div>
        <div class="fields"><div><label>Minutos</label><input type="number" min="0" data-f="minutes" value="${esc(s.minutes)}" placeholder="${esc(d.duration_min ?? '')}"></div>
        <div><label>Indicaciones para hoy</label><input data-f="notes" value="${esc(s.notes)}" placeholder="Ej: 3 series de 10, foco en el split-step"></div></div>
      </div>`;
    }).join('') : '<p class="muted">Todavía no agregaste drills. Elegilos de la lista de abajo.</p>';
    const total = selected.reduce((t, s) => t + (Number(s.minutes) || byId[s.drill_id]?.duration_min || 0), 0);
    $('#total').textContent = total ? `${total} min` : '';
  }
  function renderPicker() {
    const text = $('#pq').value.toLowerCase();
    const c = Number($('#pcat').value);
    const list = drills.filter((d) => (!text || d.title.toLowerCase().includes(text) || (d.objective || '').toLowerCase().includes(text)) && (!c || d.categories.includes(c)));
    $('#picker').innerHTML = list.map((d) => `<button type="button" data-add="${d.id}"><span>+ ${esc(d.title)} <span class="tag level">${esc(LEVELS[d.level] || d.level)}</span></span><span class="muted small">${d.duration_min ? d.duration_min + ' min' : ''}</span></button>`).join('')
      || '<p class="muted small center">No hay drills con ese filtro.</p>';
  }
  $('#sel').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const i = Number(b.closest('[data-i]').dataset.i);
    if (b.dataset.act === 'rm') selected.splice(i, 1);
    if (b.dataset.act === 'up') [selected[i - 1], selected[i]] = [selected[i], selected[i - 1]];
    if (b.dataset.act === 'down') [selected[i + 1], selected[i]] = [selected[i], selected[i + 1]];
    renderSelected();
  });
  $('#sel').addEventListener('input', (e) => {
    const f = e.target.dataset.f; if (!f) return;
    selected[Number(e.target.closest('[data-i]').dataset.i)][f] = e.target.value;
    if (f === 'minutes') { const t = selected.reduce((s, x) => s + (Number(x.minutes) || byId[x.drill_id]?.duration_min || 0), 0); $('#total').textContent = t ? `${t} min` : ''; }
  });
  $('#picker').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-add]'); if (!b) return;
    selected.push({ drill_id: Number(b.dataset.add), minutes: '', notes: '' });
    renderSelected(); toast('Drill agregado');
  });
  $('#pq').addEventListener('input', renderPicker);
  $('#pcat').addEventListener('change', renderPicker);
  form.category_id.addEventListener('change', () => { $('#pcat').value = form.category_id.value; renderPicker(); });
  renderSelected(); renderPicker();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      date: form.date.value, category_id: Number(form.category_id.value), title: form.title.value, notes: form.notes.value,
      drills: selected,
    };
    try {
      const r = await api(id ? 'PUT' : 'POST', id ? `/api/plans/${id}` : '/api/plans', body);
      toast('Plan guardado'); go(`#/plan/${r.id}`);
    } catch (err) { $('#err').textContent = err.message; }
  });
}

// ---------- Biblioteca de drills ----------
async function viewDrills(q) {
  const drills = await api('GET', '/api/drills');
  app.innerHTML = `
    <div class="row spread"><h1>Biblioteca de drills</h1>${isStaff() ? '<a class="btn" href="#/drill/new">+ Nuevo drill</a>' : ''}</div>
    <div class="filters">
      <input id="q" placeholder="Buscar por nombre u objetivo…" value="${esc(q.q || '')}">
      <select id="c">${catOptions(q.cat || '', 'Todas las categorías')}</select>
      <select id="l"><option value="">Todos los niveles</option>${Object.entries(LEVELS).filter(([k]) => k !== 'todos').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    </div>
    <p class="muted small" id="count"></p>
    <div class="grid" id="list"></div>`;
  function render() {
    const text = $('#q').value.toLowerCase();
    const c = Number($('#c').value);
    const l = $('#l').value;
    const list = drills.filter((d) => (!text || d.title.toLowerCase().includes(text) || (d.objective || '').toLowerCase().includes(text))
      && (!c || d.categories.includes(c)) && (!l || d.level === l || d.level === 'todos'));
    $('#count').textContent = `${list.length} de ${drills.length} drills`;
    $('#list').innerHTML = list.map((d) => `
      <a class="card card-link" href="#/drill/${d.id}">
        <strong>${esc(d.title)}</strong> ${d.video_url ? '<span title="Tiene video">▶</span>' : ''}
        ${d.objective ? `<div class="muted small">${esc(d.objective)}</div>` : ''}
        <div><span class="tag level">${esc(LEVELS[d.level] || d.level)}</span>${d.duration_min ? `<span class="tag">${d.duration_min} min</span>` : ''}${catTags(d.categories)}</div>
      </a>`).join('') || `<p class="muted">${drills.length ? 'No hay drills con ese filtro.' : 'Todavía no hay drills cargados.'}</p>`;
  }
  ['#q', '#c', '#l'].forEach((s) => $(s).addEventListener('input', render));
  render();
}

function videoEmbed(url) {
  let m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
  m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (m) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
}

async function viewDrill(id) {
  const d = await api('GET', `/api/drills/${id}`);
  const embed = d.video_url && videoEmbed(d.video_url);
  const info = [['Objetivo', d.objective], ['Jugadores', d.players], ['Materiales', d.materials]].filter(([, v]) => v);
  app.innerHTML = `
    <a href="#/drills">‹ Biblioteca</a>
    <h1>${esc(d.title)}</h1>
    <p><span class="tag level">${esc(LEVELS[d.level] || d.level)}</span>${d.duration_min ? `<span class="tag">${d.duration_min} min</span>` : ''}${catTags(d.categories)}</p>
    ${embed ? `<div class="video"><iframe src="${esc(embed)}" allow="fullscreen; picture-in-picture" allowfullscreen title="Video del drill"></iframe></div>`
      : d.video_url ? `<p><a class="btn secondary" href="${esc(d.video_url)}" target="_blank" rel="noopener">▶ Ver video</a></p>` : ''}
    ${info.length ? `<div class="card">${info.map(([k, v]) => `<p><strong>${k}:</strong> ${esc(v)}</p>`).join('')}</div>` : ''}
    ${d.description ? `<h2>Cómo se hace</h2><div class="card pre">${esc(d.description)}</div>` : ''}
    ${isStaff() ? `<div class="row"><a class="btn" href="#/drill/${d.id}/edit">Editar</a>${isCoach() ? '<button class="danger" id="del">Borrar</button>' : ''}</div>` : ''}`;
  const del = $('#del');
  if (del) del.addEventListener('click', async () => {
    if (!confirm('¿Borrar este drill? También se quita de los planes donde esté.')) return;
    await api('DELETE', `/api/drills/${d.id}`); toast('Drill borrado'); go('#/drills');
  });
}

async function viewDrillForm(id) {
  if (!isStaff()) return go('#/drills');
  const d = id ? await api('GET', `/api/drills/${id}`) : { title: '', objective: '', description: '', level: 'todos', duration_min: '', players: '', materials: '', video_url: '', categories: [] };
  app.innerHTML = `
    <a href="${id ? `#/drill/${id}` : '#/drills'}">‹ Cancelar</a>
    <h1>${id ? 'Editar drill' : 'Nuevo drill'}</h1>
    <form id="f" class="card fields">
      <div class="full"><label>Nombre del drill *</label><input name="title" value="${esc(d.title)}" required placeholder="Ej: Ocho cruzado de derecha"></div>
      <div class="full"><label>Objetivo</label><input name="objective" value="${esc(d.objective)}" placeholder="Ej: Consistencia y profundidad en la derecha cruzada"></div>
      <div><label>Nivel</label><select name="level">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${d.level === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label>Duración sugerida (min)</label><input type="number" min="0" name="duration_min" value="${esc(d.duration_min ?? '')}"></div>
      <div><label>Jugadores</label><input name="players" value="${esc(d.players)}" placeholder="Ej: 2–4"></div>
      <div><label>Materiales</label><input name="materials" value="${esc(d.materials)}" placeholder="Ej: conos, canasto de pelotas"></div>
      <div class="full"><label>Cómo se hace</label><textarea name="description" rows="7" placeholder="Paso a paso, variantes, errores comunes…">${esc(d.description)}</textarea></div>
      <div class="full"><label>Link de video (YouTube, Vimeo, Drive…)</label><input name="video_url" type="url" value="${esc(d.video_url)}" placeholder="https://"></div>
      <div class="full"><label>Categorías</label>${catChecks('cat', d.categories)}
        <p class="muted small">Los alumnos ven en la biblioteca los drills de sus categorías.</p></div>
      <p class="error full" id="err"></p>
      <div class="row full"><button type="submit">Guardar</button></div>
    </form>`;
  const form = $('#f');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    body.categories = checked(form, 'cat');
    try {
      const r = await api(id ? 'PUT' : 'POST', id ? `/api/drills/${id}` : '/api/drills', body);
      toast('Drill guardado'); go(`#/drill/${r.id}`);
    } catch (err) { $('#err').textContent = err.message; }
  });
}

// ---------- Usuarios ----------
async function viewUsers() {
  if (!isCoach()) return go('#/');
  const users = await api('GET', '/api/users');
  app.innerHTML = `
    <div class="row spread"><h1>Usuarios</h1><button id="new">+ Nuevo usuario</button></div>
    <div id="form-wrap"></div>
    <div class="card"><table>
      <thead><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th class="hide-sm">Categorías</th><th></th></tr></thead>
      <tbody>${users.map((u) => `<tr>
        <td>${esc(u.name)} ${u.active ? '' : '<span class="tag off">inactivo</span>'}</td>
        <td>${esc(u.username)}</td>
        <td><span class="tag role-${u.role}">${ROLES[u.role]}</span></td>
        <td class="hide-sm">${catTags(u.categories) || '<span class="muted small">—</span>'}</td>
        <td><button class="icon" data-edit="${u.id}">Editar</button></td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small"><strong>Coach</strong>: todo. <strong>Sub-coach</strong>: carga drills y arma planes. <strong>Alumno</strong>: ve los planes y drills de sus categorías.</p>`;

  function openForm(u) {
    const isNew = !u;
    u = u || { name: '', username: '', role: 'student', categories: [], active: 1 };
    $('#form-wrap').innerHTML = `
      <form id="uf" class="card fields">
        <h2 class="full">${isNew ? 'Nuevo usuario' : 'Editar ' + esc(u.name)}</h2>
        <div><label>Nombre y apellido</label><input name="name" value="${esc(u.name)}" required></div>
        <div><label>Usuario (para entrar)</label><input name="username" value="${esc(u.username)}" ${isNew ? 'required' : 'disabled'} autocapitalize="none" placeholder="ej: juan.perez"></div>
        <div><label>Rol</label><select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>${isNew ? 'Contraseña' : 'Nueva contraseña (dejar vacío para no cambiar)'}</label><input name="password" type="text" autocomplete="new-password" ${isNew ? 'required minlength="6"' : ''}></div>
        <div class="full"><label>Categorías</label>${catChecks('ucat', u.categories)}</div>
        ${isNew ? '' : `<div class="full checks"><label><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Activo (puede entrar)</label></div>`}
        <p class="error full" id="err"></p>
        <div class="row full"><button type="submit">Guardar</button><button type="button" class="secondary" id="cancel">Cancelar</button>
          ${isNew || u.id === state.me.id ? '' : '<button type="button" class="danger" id="udel">Borrar usuario</button>'}</div>
      </form>`;
    const f = $('#uf');
    f.scrollIntoView({ behavior: 'smooth' });
    $('#cancel').addEventListener('click', () => { $('#form-wrap').innerHTML = ''; });
    const del = $('#udel');
    if (del) del.addEventListener('click', async () => {
      if (!confirm(`¿Borrar a ${u.name}? Si solo querés quitarle el acceso, desmarcá "Activo".`)) return;
      await api('DELETE', `/api/users/${u.id}`); toast('Usuario borrado'); viewUsers();
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { name: f.name.value, role: f.role.value, categories: checked(f, 'ucat') };
      if (f.password.value) body.password = f.password.value;
      if (isNew) body.username = f.username.value;
      else body.active = f.active.checked;
      try {
        await api(isNew ? 'POST' : 'PUT', isNew ? '/api/users' : `/api/users/${u.id}`, body);
        toast(isNew ? `Usuario creado. Pasale usuario y contraseña a ${body.name}.` : 'Usuario actualizado');
        viewUsers();
      } catch (err) { $('#err').textContent = err.message; }
    });
  }
  $('#new').addEventListener('click', () => openForm(null));
  $('tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-edit]');
    if (b) openForm(users.find((u) => u.id === Number(b.dataset.edit)));
  });
}

// ---------- Categorías ----------
async function viewCategories() {
  if (!isCoach()) return go('#/');
  const cats = state.categories;
  app.innerHTML = `
    <h1>Categorías</h1>
    <p class="muted">Grupos de alumnos (ej: Mini tenis, Juveniles, Adultos intermedios, Competencia). Cada plan es para una categoría y cada alumno ve solo las suyas.</p>
    <form id="cf" class="card row">
      <input name="name" placeholder="Nueva categoría" required>
      <input name="description" placeholder="Descripción (opcional)">
      <button type="submit">Agregar</button>
    </form>
    <div class="stack" id="list">${cats.map((c) => `
      <form class="card row" data-id="${c.id}">
        <input name="name" value="${esc(c.name)}" required>
        <input name="description" value="${esc(c.description)}" placeholder="Descripción">
        <span class="muted small">${c.students} alumno${c.students === 1 ? '' : 's'}</span>
        <button type="submit" class="secondary">Guardar</button>
        <button type="button" class="danger" data-del="${c.id}">Borrar</button>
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
    if (!confirm('¿Borrar esta categoría? Se borran también los planes de esa categoría.')) return;
    await api('DELETE', `/api/categories/${b.dataset.del}`); toast('Categoría borrada'); reload();
  });
}

// ---------- Perfil ----------
function viewProfile() {
  app.innerHTML = `
    <h1>Mi perfil</h1>
    <div class="card"><p><strong>${esc(state.me.name)}</strong> · ${esc(state.me.username)} · <span class="tag role-${state.me.role}">${ROLES[state.me.role]}</span></p>
      ${state.me.categories.length ? `<p>Categorías: ${catTags(state.me.categories)}</p>` : ''}</div>
    <form id="pf" class="card stack">
      <h2>Cambiar contraseña</h2>
      <div><label>Contraseña actual</label><input type="password" name="current" autocomplete="current-password" required></div>
      <div><label>Nueva contraseña</label><input type="password" name="next" autocomplete="new-password" minlength="6" required></div>
      <p class="error" id="err"></p>
      <button type="submit">Cambiar contraseña</button>
    </form>
    <button class="secondary" id="out">Cerrar sesión</button>`;
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/me/password', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('Contraseña cambiada'); } catch (err) { $('#err').textContent = err.message; }
  });
  $('#out').addEventListener('click', async () => { await api('POST', '/api/logout', {}); state.me = null; go('#/login'); });
}

route();
