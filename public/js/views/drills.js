// Biblioteca de drills: lista, detalle, formulario (con fotos) e importación desde planilla.
import {
  $, $$, app, esc, lines, api, go, toast, state, isStaff, isCoach, LEVELS, catTags, catOptions, catChecks, checked,
  videosHtml, dosage, mediaUrl,
} from '../core.js';
import { uploadImage } from '../images.js';
import { parseCSV, rowsToDrills, TEMPLATE_CSV } from '../csv.js';

// Bloque de detalle de un drill: lo usan la ficha y el modo práctica.
// `o` = valores del plan que pisan los del drill (minutos, series, reps, notas del día).
export function drillDetailHtml(d, o = {}) {
  const list = (title, text, cls = '') => {
    const l = lines(text);
    return l.length ? `<h3>${title}</h3><ul class="${cls}">${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  };
  const steps = lines(d.steps);
  const dose = dosage({ sets: o.sets ?? d.sets, reps: o.reps || d.reps, rest_sec: d.rest_sec, minutes: o.minutes ?? d.duration_min });
  return `
    ${d.objective ? `<p class="objective">${esc(d.objective)}</p>` : ''}
    ${dose ? `<p class="dose">${dose}</p>` : ''}
    ${o.notes ? `<div class="note"><strong>Hoy:</strong> ${esc(o.notes)}</div>` : ''}
    ${d.images?.length ? `<div class="carousel">${d.images.map((im) => `<figure><img src="${mediaUrl(im.filename)}" alt="${esc(im.caption)}" loading="lazy">${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ''}</figure>`).join('')}</div>
      ${d.images.length > 1 ? '<p class="muted small center">Deslizá para ver más fotos →</p>' : ''}` : ''}
    ${videosHtml(d.videos)}
    ${d.players || d.materials || d.setup ? `<div class="card info">
      ${d.players ? `<p><strong>Jugadores:</strong> ${esc(d.players)}</p>` : ''}
      ${d.materials ? `<p><strong>Materiales:</strong> ${esc(d.materials)}</p>` : ''}
      ${d.setup ? `<p class="pre"><strong>Organización:</strong> ${esc(d.setup)}</p>` : ''}</div>` : ''}
    ${steps.length ? `<h3>Paso a paso</h3><ol class="steps-list">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    ${list('Claves técnicas', d.keys, 'keys')}
    ${list('Errores comunes', d.errors, 'errors')}
    ${list('Variantes y progresiones', d.variations)}`;
}

export async function viewDrills(q) {
  const drills = await api('GET', '/api/drills');
  app.innerHTML = `
    <div class="row spread"><h1>Drills</h1>
      ${isStaff() ? `<div class="row">${isCoach() ? '<a class="btn secondary" href="#/drills/importar">Importar</a>' : ''}<a class="btn" href="#/drill/new">+ Nuevo</a></div>` : ''}</div>
    <div class="filters">
      <input id="q" type="search" placeholder="Buscar…" value="${esc(q.q || '')}">
      <select id="c">${catOptions(q.cat || '', 'Categoría')}</select>
      <select id="l"><option value="">Nivel</option>${Object.entries(LEVELS).filter(([k]) => k !== 'todos').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    </div>
    <p class="muted small" id="count"></p>
    <div class="drill-list" id="list"></div>`;
  function render() {
    const text = $('#q').value.toLowerCase();
    const c = Number($('#c').value);
    const l = $('#l').value;
    const list = drills.filter((d) => (!text || d.title.toLowerCase().includes(text) || (d.objective || '').toLowerCase().includes(text))
      && (!c || d.categories.includes(c)) && (!l || d.level === l || d.level === 'todos'));
    $('#count').textContent = `${list.length} de ${drills.length} drills`;
    $('#list').innerHTML = list.map((d) => `
      <a class="card card-link drill-card" href="#/drill/${d.id}">
        ${d.thumb ? `<img class="thumb" src="${mediaUrl(d.thumb)}" alt="" loading="lazy">` : '<div class="thumb ph">🎾</div>'}
        <div class="drill-card-body">
          <strong>${esc(d.title)}</strong> ${d.has_video ? '<span class="vid" title="Tiene video">▶</span>' : ''}
          ${d.objective ? `<div class="muted small clamp">${esc(d.objective)}</div>` : ''}
          <div class="small">${dosage({ sets: d.sets, reps: d.reps, minutes: d.duration_min })}</div>
          <div><span class="tag level">${esc(LEVELS[d.level] || d.level)}</span>${catTags(d.categories)}</div>
        </div>
      </a>`).join('') || `<p class="muted">${drills.length ? 'No hay drills con ese filtro.' : 'Todavía no hay drills cargados.'}</p>`;
  }
  ['#q', '#c', '#l'].forEach((s) => $(s).addEventListener('input', render));
  render();
}

export async function viewDrill(id) {
  const d = await api('GET', `/api/drills/${id}`);
  app.innerHTML = `
    <a href="#/drills" class="back">‹ Drills</a>
    <h1>${esc(d.title)}</h1>
    <p><span class="tag level">${esc(LEVELS[d.level] || d.level)}</span>${catTags(d.categories)}</p>
    <div class="drill-detail">${drillDetailHtml(d)}</div>
    ${isStaff() ? `<div class="row actions"><a class="btn" href="#/drill/${d.id}/edit">Editar</a>${isCoach() ? '<button class="danger" id="del">Borrar</button>' : ''}</div>` : ''}`;
  $('#del')?.addEventListener('click', async () => {
    if (!confirm('¿Borrar este drill? También se quita de los planes donde esté.')) return;
    await api('DELETE', `/api/drills/${d.id}`); toast('Drill borrado'); go('#/drills');
  });
}

export async function viewDrillForm(id) {
  if (!isStaff()) return go('#/drills');
  const d = id ? await api('GET', `/api/drills/${id}`) : { level: 'todos', categories: [], images: [] };
  const images = d.images.map((i) => ({ filename: i.filename, caption: i.caption }));
  const val = (k) => esc(d[k] ?? '');
  const ta = (name, label, hint, rows = 4) => `<div class="full"><label>${label}</label><textarea name="${name}" rows="${rows}" placeholder="${hint}">${val(name)}</textarea></div>`;

  app.innerHTML = `
    <a href="${id ? `#/drill/${id}` : '#/drills'}" class="back">‹ Cancelar</a>
    <h1>${id ? 'Editar drill' : 'Nuevo drill'}</h1>
    <form id="f" class="stack">
      <fieldset class="card fields"><legend>Básico</legend>
        <div class="full"><label>Nombre del drill *</label><input name="title" value="${val('title')}" required placeholder="Ej: Ocho cruzado de derecha"></div>
        <div class="full"><label>Objetivo</label><input name="objective" value="${val('objective')}" placeholder="Ej: Consistencia y profundidad en la derecha cruzada"></div>
        <div><label>Nivel</label><select name="level">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${d.level === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="full"><label>Categorías</label>${catChecks('cat', d.categories)}<p class="muted small">Los alumnos ven en la biblioteca los drills de sus categorías.</p></div>
      </fieldset>
      <fieldset class="card fields"><legend>Tiempos y repeticiones</legend>
        <div><label>Duración total (min)</label><input type="number" inputmode="numeric" min="0" name="duration_min" value="${val('duration_min')}"></div>
        <div><label>Series</label><input type="number" inputmode="numeric" min="0" name="sets" value="${val('sets')}" placeholder="Ej: 3"></div>
        <div><label>Repeticiones por serie</label><input name="reps" value="${val('reps')}" placeholder="Ej: 10 · 20 golpes · 45 s"></div>
        <div><label>Descanso entre series (seg)</label><input type="number" inputmode="numeric" min="0" name="rest_sec" value="${val('rest_sec')}" placeholder="Ej: 60"></div>
      </fieldset>
      <fieldset class="card fields"><legend>Organización</legend>
        <div><label>Jugadores</label><input name="players" value="${val('players')}" placeholder="Ej: 2–4"></div>
        <div><label>Materiales</label><input name="materials" value="${val('materials')}" placeholder="Ej: conos, canasto"></div>
        ${ta('setup', 'Ubicación en la cancha', 'Ej: coach en la T con canasto, alumnos en fila detrás de la línea de base', 2)}
      </fieldset>
      <fieldset class="card fields"><legend>Explicación <span class="muted small">(una idea por línea)</span></legend>
        ${ta('steps', 'Paso a paso', 'Un paso por línea', 6)}
        ${ta('keys', 'Claves técnicas', 'Ej: Split-step cuando el rival impacta')}
        ${ta('errors', 'Errores comunes', 'Ej: Quedarse parado después de pegar', 3)}
        ${ta('variations', 'Variantes y progresiones', 'Ej: Agregar un objetivo en el fondo', 3)}
      </fieldset>
      <fieldset class="card fields"><legend>Fotos y videos</legend>
        <div class="full"><label>Fotos (diagramas, posiciones…)</label>
          <div id="imgs" class="img-edit"></div>
          <label class="btn secondary file-btn">📷 Agregar fotos<input type="file" id="file" accept="image/*" multiple hidden></label>
          <span id="upl" class="muted small"></span></div>
        ${ta('videos', 'Links de videos (uno por línea)', 'YouTube, Instagram (reels), Vimeo, TikTok o Google Drive', 3)}
      </fieldset>
      <p class="error" id="err"></p>
      <div class="row sticky-actions"><button type="submit">Guardar drill</button></div>
    </form>`;

  const form = $('#f');
  function renderImgs() {
    $('#imgs').innerHTML = images.map((im, i) => `
      <div class="img-item" data-i="${i}">
        <img src="${mediaUrl(im.filename)}" alt="">
        <input data-cap value="${esc(im.caption)}" placeholder="Descripción (opcional)">
        <div class="row"><button type="button" class="icon" data-act="left" ${i === 0 ? 'disabled' : ''} aria-label="Mover antes">←</button>
          <button type="button" class="icon" data-act="right" ${i === images.length - 1 ? 'disabled' : ''} aria-label="Mover después">→</button>
          <button type="button" class="icon" data-act="rm" aria-label="Quitar">✕</button></div>
      </div>`).join('');
  }
  $('#imgs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = Number(b.closest('[data-i]').dataset.i);
    if (b.dataset.act === 'rm') images.splice(i, 1);
    if (b.dataset.act === 'left') [images[i - 1], images[i]] = [images[i], images[i - 1]];
    if (b.dataset.act === 'right') [images[i + 1], images[i]] = [images[i], images[i + 1]];
    renderImgs();
  });
  $('#imgs').addEventListener('input', (e) => {
    if (e.target.matches('[data-cap]')) images[Number(e.target.closest('[data-i]').dataset.i)].caption = e.target.value;
  });
  $('#file').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const submit = $('button[type=submit]', form);
    submit.disabled = true;
    for (const [n, file] of files.entries()) {
      $('#upl').textContent = `Subiendo ${n + 1} de ${files.length}…`;
      try { const r = await uploadImage(file); images.push({ filename: r.filename, caption: '' }); renderImgs(); } catch (err) { toast(err.message, true); }
    }
    $('#upl').textContent = '';
    submit.disabled = false;
  });
  renderImgs();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    delete body.cat;
    body.categories = checked(form, 'cat');
    body.images = images;
    try {
      const r = await api(id ? 'PUT' : 'POST', id ? `/api/drills/${id}` : '/api/drills', body);
      toast('Drill guardado'); go(`#/drill/${r.id}`);
    } catch (err) { $('#err').textContent = err.message; }
  });
}

// ---------- Importar desde Excel / Google Sheets ----------
export function viewImport() {
  if (!isCoach()) return go('#/drills');
  app.innerHTML = `
    <a href="#/drills" class="back">‹ Drills</a>
    <h1>Importar drills desde planilla</h1>
    <div class="card stack">
      <p>Para cargar muchos drills de una vez:</p>
      <ol>
        <li>Descargá la plantilla y abrila en Excel o Google Sheets.</li>
        <li>Completá una fila por drill. Solo <strong>nombre</strong> es obligatorio.</li>
        <li>En los campos con varias líneas (pasos, claves, errores, variantes, videos) separá cada línea con <code>|</code>.</li>
        <li>En <strong>categorias</strong> separá con coma, ej: <code>Juveniles, Adultos</code> (se crean solas si no existen).</li>
        <li>Guardá como CSV, o copiá las celdas, y cargalas acá abajo.</li>
      </ol>
      <p><button type="button" class="secondary" id="tpl">⬇ Descargar plantilla</button></p>
      <p class="muted small">Las fotos se agregan después, editando cada drill desde el celular o la compu.</p>
    </div>
    <div class="card stack">
      <label class="btn secondary file-btn">📄 Elegir archivo CSV<input type="file" id="file" accept=".csv,.tsv,.txt,text/csv" hidden></label>
      <div><label>…o pegá acá las celdas copiadas de la planilla (con la fila de títulos)</label><textarea id="paste" rows="5"></textarea></div>
      <div class="checks"><label><input type="checkbox" id="upd"> Si un drill ya existe con el mismo nombre, actualizarlo</label></div>
      <div id="preview"></div>
      <p class="error" id="err"></p>
      <button id="go" disabled>Importar</button>
    </div>`;
  let parsed = [];
  $('#tpl').addEventListener('click', () => {
    const blob = new Blob(['﻿' + TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'plantilla-drills.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  function load(text) {
    $('#err').textContent = '';
    try {
      parsed = rowsToDrills(parseCSV(text));
      $('#preview').innerHTML = parsed.length ? `<p><strong>${parsed.length} drills</strong> listos para importar:</p>
        <div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Nivel</th><th>Series × reps</th><th>Categorías</th></tr></thead>
        <tbody>${parsed.slice(0, 50).map((d) => `<tr><td>${esc(d.title)}</td><td>${esc(d.level || '')}</td><td>${esc([d.sets, d.reps].filter(Boolean).join(' × '))}</td><td>${esc(d.categories || '')}</td></tr>`).join('')}</tbody></table></div>
        ${parsed.length > 50 ? `<p class="muted small">…y ${parsed.length - 50} más</p>` : ''}` : '';
      $('#go').disabled = !parsed.length;
    } catch (e) { $('#err').textContent = e.message; $('#go').disabled = true; }
  }
  $('#file').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) load(await f.text()); });
  $('#paste').addEventListener('input', (e) => load(e.target.value));
  $('#go').addEventListener('click', async () => {
    $('#go').disabled = true;
    try {
      const r = await api('POST', '/api/drills/import', { drills: parsed, updateExisting: $('#upd').checked });
      state.categories = await api('GET', '/api/categories');
      $('#preview').innerHTML = `<div class="note">✅ Creados: <strong>${r.created}</strong> · Actualizados: <strong>${r.updated}</strong> · Salteados (ya existían): <strong>${r.skipped}</strong>
        ${r.errors.length ? `<br><br>Con problemas:<br>${r.errors.map(esc).join('<br>')}` : ''}</div><p><a href="#/drills">Ver la biblioteca</a></p>`;
    } catch (e) { $('#err').textContent = e.message; $('#go').disabled = false; }
  });
}
