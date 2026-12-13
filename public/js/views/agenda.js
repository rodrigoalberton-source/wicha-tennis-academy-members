// Schedule: "Today" by court (staff), week view, and upcoming sessions (players).
import {
  $, app, esc, api, go, state, isStaff, isCoach, catOptions, iso, parseISO, addDays, weekStart, today, fmtDay, fmtDayShort, fmtShort,
  toMin, fromMin, fmtTime, timeRangeShort, activeCourts, plural, TYPES, typeTag, classTitle, classWho, isMember,
} from '../core.js';

const planMeta = (p) => [
  p.court_name ? esc(p.court_name) : (p.location ? esc(p.location) : ''),
  p.coach_name ? esc(p.coach_name) : '',
  p.drill_count ? `${plural(p.drill_count, 'drill')}${p.total_min ? ` · ${p.total_min} min` : ''}` : 'no drills yet',
].filter(Boolean).join(' · ');

const planCard = (p) => `
  <a class="card card-link plan-item type-${p.type}" href="#/plan/${p.id}">
    ${p.start_time ? `<div class="time">${fmtTime(p.start_time, true)}<small>${fmtTime(p.end_time, true)}</small></div>` : ''}
    <div class="grow"><strong>${esc(classTitle(p))}</strong>
      ${p.type !== 'academy' ? typeTag(p.type) : ''}${p.title ? `<span class="tag">${esc(classWho(p))}</span>` : ''}
      <div class="muted small">${planMeta(p)}</div></div>
    ${commentBadge(p)}
  </a>`;
// 💬 on classes with coach feedback (highlighted while the head coach hasn't read it)
const commentBadge = (p) => (p.comment_count ? `<span class="cbadge ${p.unseen_count && isCoach() ? 'new' : ''}" title="Coach feedback">💬 ${p.comment_count}</span>` : '');

// ---------- TODAY / day by court ----------
export async function viewDay(q) {
  if (!isStaff()) return viewUpcoming();
  const date = q.date || today();
  const mine = q.mine === '1';
  const type = TYPES[q.type] ? q.type : '';
  const view = q.view || (window.innerWidth < 700 ? 'list' : 'courts');
  const link = (o = {}) => {
    const p = new URLSearchParams({ date, view, ...(mine ? { mine: '1' } : {}), ...(type ? { type } : {}), ...o });
    if (p.get('mine') === '0') p.delete('mine');
    if (!p.get('type')) p.delete('type');
    return '#/?' + p;
  };
  const params = new URLSearchParams({ from: date, to: date });
  if (mine) params.set('coach', 'me');
  if (type) params.set('type', type);
  const plans = await api('GET', '/api/plans?' + params);
  const s = state.settings;
  const courts = activeCourts();

  app.innerHTML = `
    <div class="day-nav">
      <a class="btn secondary" href="${link({ date: iso(addDays(parseISO(date), -1)) })}" aria-label="Previous day">‹</a>
      <label class="day-title"><span>${date === today() ? 'Today · ' : ''}${esc(fmtDay(date))}</span>
        <input type="date" id="pick" value="${date}"></label>
      <a class="btn secondary" href="${link({ date: iso(addDays(parseISO(date), 1)) })}" aria-label="Next day">›</a>
    </div>
    <div class="row spread toolbar">
      <div class="seg">
        <a href="${link({ view: 'courts' })}" class="${view === 'courts' ? 'on' : ''}">Courts</a>
        <a href="${link({ view: 'list' })}" class="${view === 'list' ? 'on' : ''}">List</a>
      </div>
      <div class="row">
        ${isCoach() ? `<a href="${link({ mine: mine ? '0' : '1' })}" class="chip ${mine ? 'on' : ''}">${mine ? '✓ ' : ''}My classes</a>` : ''}
        ${date !== today() ? `<a class="chip" href="${link({ date: today() })}">Today</a>` : ''}
      </div>
    </div>
    <div class="type-chips">
      <a href="${link({ type: '' })}" class="chip ${type ? '' : 'on'}">All</a>
      ${Object.entries(TYPES).map(([k, t]) => `<a href="${link({ type: k })}" class="chip t-${k} ${type === k ? 'on' : ''}">${t.icon} ${t.label}</a>`).join('')}
    </div>
    ${isCoach() ? '<div id="fbnote"></div>' : '<p class="muted small">Your classes, prepared by the head coach. Open one to see the drills or leave feedback.</p>'}
    <p class="muted small">${esc(s.club_name)} · ${plural(courts.length, 'court')} · ${fmtTime(s.day_start)} to ${fmtTime(s.day_end)}</p>
    <div id="body"></div>
    ${isCoach() ? `<a class="fab" href="#/plan/new?date=${date}${type ? `&type=${type}` : ''}" aria-label="New class">+</a>` : ''}`;
  if (isCoach()) {
    api('GET', '/api/feedback').then((fb) => {
      const el = $('#fbnote');
      if (el && fb.unseen) el.innerHTML = `<a class="card banner warn card-link" href="#/feedback">💬 <strong>${plural(fb.unseen, 'new comment')}</strong> from your coaches ›</a>`;
    }).catch(() => {});
  }
  $('#pick').addEventListener('change', (e) => e.target.value && go(link({ date: e.target.value })));

  const body = $('#body');
  if (view === 'list') {
    body.innerHTML = plans.length ? plans.map(planCard).join('') : '<p class="muted center">No classes on this day.</p>';
    return;
  }

  // Grid: rows = time slots, columns = courts
  const start = toMin(s.day_start);
  const end = toMin(s.day_end);
  const slot = s.slot_minutes;
  const nSlots = Math.max(1, Math.ceil((end - start) / slot));
  const placed = plans.filter((p) => p.start_time && p.court_id && courts.some((c) => c.id === p.court_id));
  const unplaced = plans.filter((p) => !placed.includes(p));
  const cells = [];
  courts.forEach((c, ci) => {
    for (let r = 0; r < nSlots; r++) {
      const t = fromMin(start + r * slot);
      cells.push(isCoach() ? `<a class="cell" data-r="${r + 2}" data-c="${ci + 2}" href="#/plan/new?date=${date}&start=${t}&court=${c.id}" aria-label="New class on ${esc(c.name)} at ${fmtTime(t)}"></a>`
        : `<div class="cell" data-r="${r + 2}" data-c="${ci + 2}"></div>`);
    }
  });
  body.innerHTML = `
    <div class="grid-scroll"><div class="court-grid" id="grid">
      <div class="gh corner"></div>
      ${courts.map((c, ci) => `<div class="gh" data-r="1" data-c="${ci + 2}">${esc(c.name)}</div>`).join('')}
      ${[...Array(nSlots)].map((_, r) => `<div class="gt" data-r="${r + 2}" data-c="1">${fmtTime(fromMin(start + r * slot), true)}</div>`).join('')}
      ${cells.join('')}
      ${placed.map((p) => {
        const ci = courts.findIndex((c) => c.id === p.court_id) + 2;
        const r1 = Math.max(0, Math.floor((toMin(p.start_time) - start) / slot)) + 2;
        const r2 = Math.min(nSlots, Math.ceil((toMin(p.end_time) - start) / slot)) + 2;
        return `<a class="gp t-${p.type} ${p.coach_id === state.me.id ? 'mine' : ''}" href="#/plan/${p.id}" data-r="${r1}" data-r2="${Math.max(r2, r1 + 1)}" data-c="${ci}">
          <strong>${p.type !== 'academy' ? TYPES[p.type].icon + ' ' : ''}${esc(classTitle(p))}</strong><span>${timeRangeShort(p)}</span>
          <span>${esc(p.coach_name || 'no coach')}${p.comment_count ? ` · 💬${p.comment_count}` : ''}</span></a>`;
      }).join('')}
    </div></div>
    ${unplaced.length ? `<h2>Gym & other (no court or time)</h2>${unplaced.map(planCard).join('')}` : ''}`;
  // Grid placement via CSSOM (the security policy doesn't allow style="" in HTML)
  const grid = $('#grid');
  grid.style.gridTemplateColumns = `3.5rem repeat(${courts.length}, minmax(7.5rem, 1fr))`;
  grid.style.gridTemplateRows = `auto repeat(${nSlots}, minmax(3.5rem, auto))`;
  for (const el of grid.querySelectorAll('[data-r]')) {
    el.style.gridRow = `${el.dataset.r} / ${el.dataset.r2 || Number(el.dataset.r) + 1}`;
    el.style.gridColumn = el.dataset.c;
  }
}

// ---------- Week ----------
export async function viewWeek(q) {
  const start = weekStart(q.week ? parseISO(q.week) : new Date());
  const end = addDays(start, 6);
  const group = q.group || '';
  const type = TYPES[q.type] ? q.type : '';
  const mine = q.mine === '1';
  const link = (w, o = {}) => {
    const p = new URLSearchParams({ week: iso(w) });
    const g = o.group ?? group; if (g) p.set('group', g);
    const ty = o.type ?? type; if (ty) p.set('type', ty);
    if (o.mine ?? mine) p.set('mine', '1');
    return '#/week?' + p;
  };
  const params = new URLSearchParams({ from: iso(start), to: iso(end) });
  if (group) params.set('category', group);
  if (type) params.set('type', type);
  if (mine) params.set('coach', 'me');
  const plans = await api('GET', '/api/plans?' + params);
  const days = [...Array(7)].map((_, i) => iso(addDays(start, i)));
  const t = today();

  app.innerHTML = `
    <h1>${isStaff() ? 'This <em>week</em>' : 'My <em>sessions</em>'}</h1>
    <div class="day-nav">
      <a class="btn secondary" href="${link(addDays(start, -7))}" aria-label="Previous week">‹</a>
      <div class="day-title"><span>${fmtShort(start)} – ${fmtShort(end)}</span></div>
      <a class="btn secondary" href="${link(addDays(start, 7))}" aria-label="Next week">›</a>
    </div>
    ${isStaff() ? `<div class="type-chips">
      <a href="${link(start, { type: '' })}" class="chip ${type ? '' : 'on'}">All</a>
      ${Object.entries(TYPES).map(([k, t]) => `<a href="${link(start, { type: k })}" class="chip t-${k} ${type === k ? 'on' : ''}">${t.icon} ${t.label}</a>`).join('')}
    </div>` : ''}
    ${isStaff() ? `<div class="row toolbar"><select id="grp">${catOptions(group, 'All groups')}</select>
      ${isCoach() ? `<a href="${link(start, { mine: !mine })}" class="chip ${mine ? 'on' : ''}">${mine ? '✓ ' : ''}My classes</a>` : ''}</div>` : ''}
    ${!days.includes(t) ? `<p><a href="${link(new Date())}">Go to this week</a></p>` : ''}
    ${days.map((d) => {
      const list = plans.filter((p) => p.date === d);
      return `<section class="day ${d === t ? 'today' : ''}">
        <div class="day-head">${d === t ? 'Today · ' : ''}${esc(fmtDay(d))}</div>
        ${list.length ? list.map(planCard).join('') : `<div class="empty-day">No classes${isCoach() ? ` · <a href="#/plan/new?date=${d}">add one</a>` : ''}</div>`}
      </section>`;
    }).join('')}`;
  $('#grp')?.addEventListener('change', (e) => go(link(start, { group: e.target.value })));
}

// ---------- Members: upcoming sessions ----------
export async function viewUpcoming() {
  const from = today();
  const plans = await api('GET', `/api/plans?from=${from}&to=${iso(addDays(new Date(), 21))}`);
  const byDay = {};
  for (const p of plans) (byDay[p.date] ||= []).push(p);
  app.innerHTML = `
    <h1>My <em>sessions</em></h1>
    <p class="muted small">Your private lessons and fitness sessions</p>
    ${Object.keys(byDay).length ? Object.entries(byDay).map(([d, list]) => `
      <section class="day ${d === from ? 'today' : ''}">
        <div class="day-head">${d === from ? 'Today · ' : ''}${esc(d === from ? fmtDay(d) : fmtDayShort(d))}</div>
        ${list.map(planCard).join('')}
      </section>`).join('') : '<p class="muted">No sessions scheduled in the next 3 weeks.</p>'}
    <p><a href="#/week">View by week</a> · <a href="#/week?week=${iso(addDays(new Date(), -7))}">last week</a></p>`;
}
