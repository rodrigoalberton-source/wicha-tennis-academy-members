// Agenda: "Hoy" por canchas (staff), semana, y próximas prácticas (alumnos).
import {
  $, app, esc, api, go, state, isStaff, catOptions, iso, parseISO, addDays, mondayOf, today, fmtDay, fmtDayShort, fmtShort,
  toMin, fromMin, fmtTime, timeRange, activeCourts,
} from '../core.js';

const planMeta = (p, { court = true, coach = true } = {}) => [
  court && p.court_name ? esc(p.court_name) : '',
  coach && p.coach_name ? esc(p.coach_name) : '',
  p.drill_count ? `${p.drill_count} drill${p.drill_count === 1 ? '' : 's'}${p.total_min ? ` · ${p.total_min} min` : ''}` : 'sin drills',
].filter(Boolean).join(' · ');

const planCard = (p, opts) => `
  <a class="card card-link plan-item" href="#/plan/${p.id}">
    ${p.start_time ? `<div class="time">${fmtTime(p.start_time)}<small>${fmtTime(p.end_time)}</small></div>` : ''}
    <div class="grow"><strong>${esc(p.title || p.category_name)}</strong>
      ${p.title ? `<span class="tag">${esc(p.category_name)}</span>` : ''}
      <div class="muted small">${planMeta(p, opts)}</div></div>
  </a>`;

// ---------- HOY / día por canchas ----------
export async function viewDay(q) {
  if (!isStaff()) return viewUpcoming();
  const date = q.fecha || today();
  const mine = q.mias === '1';
  const view = q.vista || (window.innerWidth < 700 ? 'lista' : 'canchas');
  const link = (o = {}) => {
    const p = new URLSearchParams({ fecha: date, vista: view, ...(mine ? { mias: '1' } : {}), ...o });
    if (p.get('mias') === '0') p.delete('mias');
    return '#/?' + p;
  };
  const params = new URLSearchParams({ from: date, to: date });
  if (mine) params.set('coach', 'me');
  const plans = await api('GET', '/api/plans?' + params);
  const s = state.settings;
  const courts = activeCourts();

  app.innerHTML = `
    <div class="day-nav">
      <a class="btn secondary" href="${link({ fecha: iso(addDays(parseISO(date), -1)) })}" aria-label="Día anterior">‹</a>
      <label class="day-title"><span>${date === today() ? 'Hoy · ' : ''}${esc(fmtDay(date))}</span>
        <input type="date" id="pick" value="${date}"></label>
      <a class="btn secondary" href="${link({ fecha: iso(addDays(parseISO(date), 1)) })}" aria-label="Día siguiente">›</a>
    </div>
    <div class="row spread toolbar">
      <div class="seg">
        <a href="${link({ vista: 'canchas' })}" class="${view === 'canchas' ? 'on' : ''}">Canchas</a>
        <a href="${link({ vista: 'lista' })}" class="${view === 'lista' ? 'on' : ''}">Lista</a>
      </div>
      <div class="row">
        <a href="${link({ mias: mine ? '0' : '1' })}" class="chip ${mine ? 'on' : ''}">${mine ? '✓ ' : ''}Solo mis clases</a>
        ${date !== today() ? `<a class="chip" href="${link({ fecha: today() })}">Hoy</a>` : ''}
      </div>
    </div>
    <p class="muted small">${esc(s.club_name)} · ${courts.length} canchas · ${fmtTime(s.day_start)} a ${fmtTime(s.day_end)}</p>
    <div id="body"></div>
    <a class="fab" href="#/plan/new?date=${date}" aria-label="Nueva clase">+</a>`;
  $('#pick').addEventListener('change', (e) => e.target.value && go(link({ fecha: e.target.value })));

  const body = $('#body');
  if (view === 'lista') {
    body.innerHTML = plans.length ? plans.map((p) => planCard(p)).join('') : '<p class="muted center">No hay clases este día.</p>';
    return;
  }

  // Grilla: filas = franjas horarias, columnas = canchas
  const start = toMin(s.day_start);
  const end = toMin(s.day_end);
  const slot = s.slot_minutes;
  const nSlots = Math.max(1, Math.ceil((end - start) / slot));
  const placed = plans.filter((p) => p.start_time && p.court_id && courts.some((c) => c.id === p.court_id));
  const unplaced = plans.filter((p) => !placed.includes(p));
  const cells = [];
  courts.forEach((c, ci) => {
    for (let r = 0; r < nSlots; r++) {
      cells.push(`<a class="cell" data-r="${r + 2}" data-c="${ci + 2}" href="#/plan/new?date=${date}&start=${fromMin(start + r * slot)}&court=${c.id}" aria-label="Nueva clase ${esc(c.name)} ${fromMin(start + r * slot)}"></a>`);
    }
  });
  body.innerHTML = `
    <div class="grid-scroll"><div class="court-grid" id="grid">
      <div class="gh corner"></div>
      ${courts.map((c, ci) => `<div class="gh" data-r="1" data-c="${ci + 2}">${esc(c.name)}</div>`).join('')}
      ${[...Array(nSlots)].map((_, r) => `<div class="gt" data-r="${r + 2}" data-c="1">${fmtTime(fromMin(start + r * slot))}</div>`).join('')}
      ${cells.join('')}
      ${placed.map((p) => {
        const ci = courts.findIndex((c) => c.id === p.court_id) + 2;
        const r1 = Math.max(0, Math.floor((toMin(p.start_time) - start) / slot)) + 2;
        const r2 = Math.min(nSlots, Math.ceil((toMin(p.end_time) - start) / slot)) + 2;
        return `<a class="gp ${p.coach_id === state.me.id ? 'mine' : ''}" href="#/plan/${p.id}" data-r="${r1}" data-r2="${Math.max(r2, r1 + 1)}" data-c="${ci}">
          <strong>${esc(p.title || p.category_name)}</strong><span>${timeRange(p)}</span>
          <span>${esc(p.coach_name || 'sin coach')}</span></a>`;
      }).join('')}
    </div></div>
    ${unplaced.length ? `<h2>Sin cancha u horario</h2>${unplaced.map((p) => planCard(p)).join('')}` : ''}`;
  // Ubicación en la grilla vía CSSOM (la política de seguridad no permite style="" en el HTML)
  const grid = $('#grid');
  grid.style.gridTemplateColumns = `3.5rem repeat(${courts.length}, minmax(7.5rem, 1fr))`;
  grid.style.gridTemplateRows = `auto repeat(${nSlots}, minmax(3.5rem, auto))`;
  for (const el of grid.querySelectorAll('[data-r]')) {
    el.style.gridRow = `${el.dataset.r} / ${el.dataset.r2 || Number(el.dataset.r) + 1}`;
    el.style.gridColumn = el.dataset.c;
  }
}

// ---------- Semana ----------
export async function viewWeek(q) {
  const start = mondayOf(q.semana ? parseISO(q.semana) : new Date());
  const end = addDays(start, 6);
  const cat = q.cat || '';
  const mine = q.mias === '1';
  const link = (w, o = {}) => {
    const p = new URLSearchParams({ semana: iso(w) });
    const c = o.cat ?? cat; if (c) p.set('cat', c);
    if (o.mias ?? mine) p.set('mias', '1');
    return '#/semana?' + p;
  };
  const params = new URLSearchParams({ from: iso(start), to: iso(end) });
  if (cat) params.set('category', cat);
  if (mine) params.set('coach', 'me');
  const plans = await api('GET', '/api/plans?' + params);
  const days = [...Array(7)].map((_, i) => iso(addDays(start, i)));
  const t = today();

  app.innerHTML = `
    <h1>${isStaff() ? 'Semana' : 'Mis prácticas'}</h1>
    <div class="day-nav">
      <a class="btn secondary" href="${link(addDays(start, -7))}" aria-label="Semana anterior">‹</a>
      <div class="day-title"><span>${fmtShort(start)} – ${fmtShort(end)}</span></div>
      <a class="btn secondary" href="${link(addDays(start, 7))}" aria-label="Semana siguiente">›</a>
    </div>
    ${isStaff() ? `<div class="row toolbar"><select id="cat">${catOptions(cat, 'Todas las categorías')}</select>
      <a href="${link(start, { mias: !mine })}" class="chip ${mine ? 'on' : ''}">${mine ? '✓ ' : ''}Solo mis clases</a></div>` : ''}
    ${!days.includes(t) ? `<p><a href="${link(new Date())}">Ir a esta semana</a></p>` : ''}
    ${days.map((d) => {
      const list = plans.filter((p) => p.date === d);
      return `<section class="day ${d === t ? 'today' : ''}">
        <div class="day-head">${d === t ? 'Hoy · ' : ''}${esc(fmtDay(d))}</div>
        ${list.length ? list.map((p) => planCard(p)).join('') : `<div class="empty-day">Sin clases${isStaff() ? ` · <a href="#/plan/new?date=${d}">agregar</a>` : ''}</div>`}
      </section>`;
    }).join('')}`;
  $('#cat')?.addEventListener('change', (e) => go(link(start, { cat: e.target.value })));
}

// ---------- Alumnos: próximas prácticas ----------
export async function viewUpcoming() {
  const from = today();
  const plans = await api('GET', `/api/plans?from=${from}&to=${iso(addDays(new Date(), 21))}`);
  const myCats = state.categories.filter((c) => state.me.categories.includes(c.id));
  const byDay = {};
  for (const p of plans) (byDay[p.date] ||= []).push(p);
  app.innerHTML = `
    <h1>Mis prácticas</h1>
    <p class="muted small">Tus categorías: ${myCats.length ? myCats.map((c) => `<span class="tag">${esc(c.name)}</span>`).join('') : 'ninguna todavía (avisale a tu coach)'}</p>
    ${Object.keys(byDay).length ? Object.entries(byDay).map(([d, list]) => `
      <section class="day ${d === from ? 'today' : ''}">
        <div class="day-head">${d === from ? 'Hoy · ' : ''}${esc(d === from ? fmtDay(d) : fmtDayShort(d))}</div>
        ${list.map((p) => planCard(p)).join('')}
      </section>`).join('') : '<p class="muted">No hay prácticas programadas en las próximas 3 semanas.</p>'}
    <p><a href="#/semana">Ver por semana</a> · <a href="#/semana?semana=${iso(addDays(new Date(), -7))}">semana pasada</a></p>`;
}
