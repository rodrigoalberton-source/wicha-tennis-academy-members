// Clases / planes: ver, crear/editar y "modo práctica" para seguir en la cancha desde el celular.
import {
  $, app, esc, api, go, toast, state, isStaff, LEVELS, catOptions, options, iso, parseISO, addDays, today, fmtDay,
  toMin, fromMin, timeRange, activeCourts, dosage, fmtClock, onLeave,
} from '../core.js';
import { drillDetailHtml } from './drills.js';

const eff = (d) => ({ minutes: d.minutes ?? d.duration_min, sets: d.sets ?? d.drill_sets, reps: d.reps || d.drill_reps, rest_sec: d.rest_sec });

// ---------- Ver clase ----------
export async function viewPlan(id) {
  const p = await api('GET', `/api/plans/${id}`);
  const total = p.drills.reduce((s, d) => s + (eff(d).minutes || 0), 0);
  app.innerHTML = `
    <a href="${isStaff() ? `#/?fecha=${p.date}` : '#/'}" class="back">‹ Agenda</a>
    <h1>${esc(p.title || p.category_name)}</h1>
    <div class="card plan-head">
      <p>📅 <strong>${esc(fmtDay(p.date))}</strong>${p.start_time ? ` · 🕐 ${timeRange(p)}` : ''}</p>
      <p>${p.court_name ? `🎾 ${esc(p.court_name)} · ` : ''}<span class="tag">${esc(p.category_name)}</span></p>
      ${p.coach_name ? `<p>👤 Coach: ${esc(p.coach_name)}</p>` : ''}
      ${total ? `<p class="total">${p.drills.length} drills · ${total} min</p>` : ''}
    </div>
    ${p.notes ? `<div class="note">${esc(p.notes)}</div>` : ''}
    ${p.drills.length ? `<a class="btn big start" href="#/plan/${p.id}/practica">▶ Empezar práctica</a>` : ''}
    <h2>Drills</h2>
    ${p.drills.length ? `<ol class="steps">${p.drills.map((d) => `
      <li class="card"><a class="card-link" href="#/drill/${d.drill_id}">
        <div class="row spread"><strong>${esc(d.title)}</strong><span class="muted small">${eff(d).minutes ? eff(d).minutes + ' min' : ''}</span></div>
        <div class="small">${dosage({ ...eff(d), minutes: null })}</div>
        ${d.notes ? `<div class="note small">${esc(d.notes)}</div>` : ''}</a>
      </li>`).join('')}</ol>` : '<p class="muted">Esta clase todavía no tiene drills.</p>'}
    ${p.can_edit ? `<div class="row actions">
      <a class="btn" href="#/plan/${p.id}/edit">Editar</a>
      <button class="secondary" id="dup">Duplicar</button>
      <button class="danger" id="del">Borrar</button></div>` : ''}
    ${isStaff() && !p.can_edit ? `<p class="actions"><button class="secondary" id="dup">Duplicar</button></p>` : ''}
    ${isStaff() ? `<p class="muted small">Creado por ${esc(p.created_by_name || '—')}</p>` : ''}`;
  $('#dup')?.addEventListener('click', async () => {
    const date = prompt('¿Para qué fecha? (AAAA-MM-DD)\nSe copia con la misma cancha, horario y coach.', iso(addDays(parseISO(p.date), 7)));
    if (!date) return;
    try { const n = await api('POST', `/api/plans/${p.id}/duplicate`, { date }); toast('Clase duplicada'); go(`#/plan/${n.id}`); } catch (e) { toast(e.message, true); }
  });
  $('#del')?.addEventListener('click', async () => {
    if (!confirm('¿Borrar esta clase?')) return;
    await api('DELETE', `/api/plans/${p.id}`); toast('Clase borrada'); go(`#/?fecha=${p.date}`);
  });
}

// ---------- Crear / editar clase ----------
export async function viewPlanForm(id, q) {
  if (!isStaff()) return go('#/');
  const s = state.settings;
  const slot = s.slot_minutes;
  const [plan, drills, coaches] = await Promise.all([
    id ? api('GET', `/api/plans/${id}`) : {
      date: q.date || today(), start_time: q.start || '', end_time: q.start ? fromMin(Math.min(1440, toMin(q.start) + slot)) : '',
      court_id: q.court || '', coach_id: state.me.id, category_id: q.cat || '', title: '', notes: '', drills: [],
    },
    api('GET', '/api/drills'),
    api('GET', '/api/coaches'),
  ]);
  if (!state.categories.length) {
    app.innerHTML = `<div class="card">Primero hay que crear al menos una categoría. ${state.me.role === 'coach' ? '<a href="#/categorias">Crear categorías</a>' : 'Pedíselo al coach principal.'}</div>`;
    return;
  }
  const selected = plan.drills.map((d) => ({ drill_id: d.drill_id, minutes: d.minutes ?? '', sets: d.sets ?? '', reps: d.reps || '', notes: d.notes || '' }));
  const byId = Object.fromEntries(drills.map((d) => [d.id, d]));
  const courts = (s.courts || []).filter((c) => c.active || c.id === plan.court_id);

  app.innerHTML = `
    <a href="${id ? `#/plan/${id}` : '#/'}" class="back">‹ Cancelar</a>
    <h1>${id ? 'Editar clase' : 'Nueva clase'}</h1>
    <form id="f" class="stack">
      <fieldset class="card fields"><legend>Cuándo y dónde</legend>
        <div class="full"><label>Fecha</label><input type="date" name="date" value="${esc(plan.date)}" required></div>
        <div><label>Desde</label><input type="time" name="start_time" value="${esc(plan.start_time || '')}" step="300"></div>
        <div><label>Hasta</label><input type="time" name="end_time" value="${esc(plan.end_time === '24:00' ? '23:59' : plan.end_time || '')}" step="300"></div>
        <div><label>Cancha</label><select name="court_id">${options(courts, plan.court_id, 'Sin cancha')}</select></div>
        <div><label>Coach</label><select name="coach_id">${options(coaches, plan.coach_id, 'Sin asignar')}</select></div>
        <div class="full"><label>Categoría / grupo</label><select name="category_id" required>${catOptions(plan.category_id, 'Elegí…')}</select></div>
        <div class="full"><label>Título (opcional)</label><input name="title" value="${esc(plan.title)}" placeholder="Ej: Derecha cruzada + saque"></div>
        <div class="full"><label>Notas para el grupo (opcional)</label><textarea name="notes" rows="2" placeholder="Foco del día, qué traer…">${esc(plan.notes)}</textarea></div>
      </fieldset>
      <fieldset class="card"><legend>Drills <span class="total" id="total"></span></legend>
        <div id="sel"></div>
        <h3>Agregar drills</h3>
        <div class="filters two"><input id="pq" type="search" placeholder="Buscar drill…"><select id="pcat">${catOptions(plan.category_id, 'Todas las categorías')}</select></div>
        <div class="picker" id="picker"></div>
        ${drills.length ? '' : '<p class="muted small">No hay drills cargados. <a href="#/drill/new">Cargar el primero</a></p>'}
      </fieldset>
      <p class="error" id="err"></p>
      <div class="row sticky-actions"><button type="submit">Guardar clase</button></div>
    </form>`;

  const form = $('#f');
  // Al elegir hora de inicio, completa la de fin con la duración de turno por defecto
  form.start_time.addEventListener('change', () => {
    if (form.start_time.value && (!form.end_time.value || form.end_time.value <= form.start_time.value)) {
      form.end_time.value = fromMin(Math.min(1439, toMin(form.start_time.value) + slot));
    }
  });
  const totalMin = () => selected.reduce((t, x) => t + (Number(x.minutes) || byId[x.drill_id]?.duration_min || 0), 0);
  const showTotal = () => { const t = totalMin(); $('#total').textContent = t ? `· ${t} min` : ''; };

  function renderSelected() {
    $('#sel').innerHTML = selected.length ? selected.map((x, i) => {
      const d = byId[x.drill_id] || { title: '(drill borrado)' };
      return `<div class="card sel-drill" data-i="${i}">
        <div class="row spread"><strong>${i + 1}. ${esc(d.title)}</strong>
          <div class="row nowrap"><button type="button" class="icon" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Subir">↑</button>
          <button type="button" class="icon" data-act="down" ${i === selected.length - 1 ? 'disabled' : ''} aria-label="Bajar">↓</button>
          <button type="button" class="icon" data-act="rm" aria-label="Quitar">✕</button></div></div>
        <div class="fields three">
          <div><label>Min</label><input type="number" inputmode="numeric" min="0" data-f="minutes" value="${esc(x.minutes)}" placeholder="${esc(d.duration_min ?? '')}"></div>
          <div><label>Series</label><input type="number" inputmode="numeric" min="0" data-f="sets" value="${esc(x.sets)}" placeholder="${esc(d.sets ?? '')}"></div>
          <div><label>Reps</label><input data-f="reps" value="${esc(x.reps)}" placeholder="${esc(d.reps || '')}"></div>
          <div class="full"><input data-f="notes" value="${esc(x.notes)}" placeholder="Indicaciones para hoy (opcional)"></div>
        </div>
      </div>`;
    }).join('') : '<p class="muted">Todavía no agregaste drills. Elegilos de la lista de abajo.</p>';
    showTotal();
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
    if (f === 'minutes') showTotal();
  });
  $('#picker').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-add]'); if (!b) return;
    selected.push({ drill_id: Number(b.dataset.add), minutes: '', sets: '', reps: '', notes: '' });
    renderSelected(); toast(`Agregado: ${byId[b.dataset.add].title}`);
  });
  $('#pq').addEventListener('input', renderPicker);
  $('#pcat').addEventListener('change', renderPicker);
  form.category_id.addEventListener('change', () => { $('#pcat').value = form.category_id.value; renderPicker(); });
  renderSelected(); renderPicker();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let end = form.end_time.value;
    if (end === '23:59') end = '24:00';
    const body = {
      date: form.date.value, start_time: form.start_time.value, end_time: end,
      court_id: form.court_id.value || null, coach_id: form.coach_id.value || null,
      category_id: Number(form.category_id.value), title: form.title.value, notes: form.notes.value, drills: selected,
    };
    try {
      const r = await api(id ? 'PUT' : 'POST', id ? `/api/plans/${id}` : '/api/plans', body);
      toast('Clase guardada'); go(`#/plan/${r.id}`);
    } catch (err) { $('#err').textContent = err.message; $('#err').scrollIntoView({ block: 'center' }); }
  });
}

// ---------- Modo práctica (pantalla completa, un drill por vez) ----------
export async function viewPractice(id) {
  const p = await api('GET', `/api/plans/${id}`);
  const details = await Promise.all(p.drills.map((d) => api('GET', `/api/drills/${d.drill_id}`)));
  const key = `practice-${id}`;
  let idx = Math.min(Number(localStorage.getItem(key)) || 0, p.drills.length - 1);
  document.body.classList.add('practice');

  // Mantener la pantalla encendida mientras se practica
  let wakeLock = null;
  const lock = async () => { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* no soportado */ } };
  const onVis = () => { if (document.visibilityState === 'visible') lock(); };
  lock();
  document.addEventListener('visibilitychange', onVis);

  // Cronómetro (cuenta regresiva) + descanso entre series
  let audio = null;
  const beep = () => {
    navigator.vibrate?.([300, 150, 300]);
    try {
      audio ||= new AudioContext();
      [0, 0.35, 0.7].forEach((t) => {
        const o = audio.createOscillator(); const g = audio.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(0.3, audio.currentTime + t); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.2);
      });
    } catch { /* sin audio */ }
  };
  const timer = { total: 0, left: 0, endAt: 0, running: false };
  const rest = { left: 0, endAt: 0, on: false };
  let done = 0;
  const tick = setInterval(() => {
    if (timer.running) {
      timer.left = Math.max(0, Math.round((timer.endAt - Date.now()) / 1000));
      if (timer.left === 0) { timer.running = false; beep(); }
      paintTimer();
    }
    if (rest.on) {
      rest.left = Math.max(0, Math.round((rest.endAt - Date.now()) / 1000));
      if (rest.left === 0) { rest.on = false; beep(); }
      paintRest();
    }
  }, 250);

  onLeave(() => {
    clearInterval(tick);
    document.body.classList.remove('practice');
    document.removeEventListener('visibilitychange', onVis);
    wakeLock?.release?.();
    audio?.close?.();
  });

  function paintTimer() {
    const el = $('#clock'); if (!el) return;
    el.textContent = fmtClock(timer.left);
    el.classList.toggle('over', timer.left === 0 && timer.total > 0);
    $('#tplay').textContent = timer.running ? '❚❚ Pausa' : (timer.left === timer.total ? '▶ Empezar' : '▶ Seguir');
  }
  function paintRest() {
    const el = $('#rest'); if (!el) return;
    el.classList.toggle('hidden', !rest.on);
    $('#restclock').textContent = fmtClock(rest.left);
  }
  function paintSets(sets) {
    const el = $('#sets'); if (!el) return;
    el.innerHTML = [...Array(sets)].map((_, i) => `<button type="button" class="set ${i < done ? 'done' : ''}" data-set="${i + 1}">${i + 1}</button>`).join('');
    $('#setlabel').textContent = done >= sets ? '¡Series completas!' : `Serie ${done + 1} de ${sets}`;
  }

  function render() {
    const d = p.drills[idx];
    const det = details[idx];
    const e = eff(d);
    localStorage.setItem(key, idx);
    timer.total = timer.left = (e.minutes || 0) * 60; timer.running = false;
    rest.on = false; done = 0;
    app.innerHTML = `
      <div class="pr-top">
        <a href="#/plan/${p.id}" class="pr-close" aria-label="Salir">✕</a>
        <div class="pr-progress"><div id="bar"></div></div>
        <span class="pr-count">${idx + 1}/${p.drills.length}</span>
      </div>
      <h1 class="pr-title">${esc(d.title)}</h1>
      ${timer.total ? `<div class="pr-timer card">
        <div id="clock" class="clock">${fmtClock(timer.left)}</div>
        <div class="row center-row"><button type="button" id="tplay" class="big"></button><button type="button" id="treset" class="secondary">↺</button>
          <button type="button" id="tplus" class="secondary">+1 min</button></div>
      </div>` : ''}
      ${e.sets ? `<div class="pr-sets card"><div class="row spread"><strong id="setlabel"></strong><span class="muted small">${dosage({ ...e, minutes: null, sets: null }) || ''}</span></div>
        <div id="sets" class="sets"></div>
        <div id="rest" class="rest hidden">Descanso <strong id="restclock"></strong> <button type="button" class="secondary" id="skip">Saltar</button></div></div>` : ''}
      <div class="drill-detail">${drillDetailHtml(det, { minutes: e.minutes, sets: e.sets, reps: e.reps, notes: d.notes })}</div>
      <div class="pr-nav">
        <button type="button" class="secondary" id="prev" ${idx === 0 ? 'disabled' : ''}>‹ Anterior</button>
        <button type="button" id="next">${idx === p.drills.length - 1 ? 'Terminar ✓' : 'Siguiente ›'}</button>
      </div>`;
    $('#bar').style.width = `${((idx + 1) / p.drills.length) * 100}%`;
    window.scrollTo(0, 0);
    if (timer.total) {
      paintTimer();
      $('#tplay').addEventListener('click', () => {
        if (timer.running) { timer.running = false; } else {
          if (timer.left === 0) timer.left = timer.total;
          timer.endAt = Date.now() + timer.left * 1000; timer.running = true;
          audio ||= new AudioContext(); // se habilita el sonido con el toque del usuario
        }
        paintTimer();
      });
      $('#treset').addEventListener('click', () => { timer.running = false; timer.left = timer.total; paintTimer(); });
      $('#tplus').addEventListener('click', () => { timer.left += 60; timer.total = Math.max(timer.total, timer.left); timer.endAt += 60000; paintTimer(); });
    }
    if (e.sets) {
      paintSets(e.sets);
      $('#sets').addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-set]'); if (!b) return;
        const n = Number(b.dataset.set);
        const advancing = n > done;
        done = n === done ? n - 1 : n;
        paintSets(e.sets);
        if (advancing && e.rest_sec && done < e.sets) { rest.on = true; rest.endAt = Date.now() + e.rest_sec * 1000; rest.left = e.rest_sec; paintRest(); }
      });
      $('#skip').addEventListener('click', () => { rest.on = false; paintRest(); });
    }
    $('#prev').addEventListener('click', () => { if (idx > 0) { idx--; render(); } });
    $('#next').addEventListener('click', () => {
      if (idx < p.drills.length - 1) { idx++; render(); } else { localStorage.removeItem(key); toast('¡Práctica terminada! 🎾'); go(`#/plan/${p.id}`); }
    });
  }
  render();
}
