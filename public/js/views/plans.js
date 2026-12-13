// Classes: view, create/edit, and "practice mode" to follow along on court from a phone.
import {
  $, app, esc, api, go, toast, state, isStaff, isCoach, LEVELS, catOptions, options, iso, parseISO, addDays, today, fmtDay,
  toMin, fromMin, timeRange, dosage, fmtClock, onLeave, plural, TYPES, typeTag, splitList, classTitle, classWho,
} from '../core.js';
import { drillDetailHtml } from './drills.js';

const when = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Effective values for a drill inside a class (class overrides → drill defaults)
const eff = (d) => ({ minutes: d.minutes ?? d.duration_min, sets: d.sets ?? d.drill_sets, reps: d.reps || d.drill_reps, rest_sec: d.rest_sec });

// ---------- View class ----------
export async function viewPlan(id) {
  const p = await api('GET', `/api/plans/${id}`);
  const total = p.drills.reduce((s, d) => s + (eff(d).minutes || 0), 0);
  const skipped = new Set((p.comments || []).filter((c) => c.kind === 'skipped').map((c) => c.drill_id));
  app.innerHTML = `
    <a href="${isStaff() ? `#/?date=${p.date}` : '#/'}" class="back">‹ Schedule</a>
    <h1>${esc(classTitle(p))}</h1>
    <div class="card plan-head type-${p.type}">
      <p>${typeTag(p.type)}</p>
      <p class="ph-when"><strong>${esc(fmtDay(p.date))}</strong>${p.start_time ? ` · ${timeRange(p)}` : ''}</p>
      <p>${p.court_name ? esc(p.court_name) : ''}${p.location ? `${p.court_name ? ' · ' : ''}${esc(p.location)}` : ''}${(p.court_name || p.location) && p.category_name ? ' · ' : ''}${p.category_name ? `<span class="tag">${esc(p.category_name)}</span>` : ''}</p>
      ${p.players.length ? `<p><span class="k">Players</span> ${p.players.map((x) => esc(x.name)).join(', ')}</p>` : ''}
      ${p.coach_name ? `<p><span class="k">Coach</span> ${esc(p.coach_name)}</p>` : ''}
      ${total ? `<p class="total">${plural(p.drills.length, 'drill')} · ${total} min</p>` : ''}
    </div>
    ${p.notes ? `<div class="note">${esc(p.notes)}</div>` : ''}
    ${p.drills.length ? `<a class="btn big start" href="#/plan/${p.id}/practice">▶ Start practice</a>` : ''}
    <h2>Drills</h2>
    ${p.drills.length ? `<ol class="steps">${p.drills.map((d) => `
      <li class="card"><a class="card-link" href="#/drill/${d.drill_id}">
        <div class="row spread"><strong>${esc(d.title)}</strong><span class="muted small">${eff(d).minutes ? eff(d).minutes + ' min' : ''}</span></div>
        <div class="small">${dosage({ ...eff(d), minutes: null })}</div>
        ${skipped.has(d.drill_id) ? '<span class="tag off">✕ Couldn’t be done</span>' : ''}
        ${d.notes ? `<div class="note small">${esc(d.notes)}</div>` : ''}</a>
        ${isStaff() && !isCoach() && !skipped.has(d.drill_id) ? `<button type="button" class="link small skipbtn" data-skip="${d.drill_id}">✕ Couldn’t do it</button>` : ''}
      </li>`).join('')}</ol>` : '<p class="muted">This class has no drills yet.</p>'}
    ${p.comments ? `<h2>Feedback</h2>
      <div class="stack" id="comments">${p.comments.map((c) => `
        <div class="card comment ${c.kind === 'skipped' ? 'skipped' : ''} ${c.user_id === state.me.id ? 'mine' : ''}">
          <div class="row spread"><strong>${esc(c.user_name)}</strong><span class="muted small">${esc(when(c.created_at))}</span></div>
          ${c.kind === 'skipped' ? `<p><span class="tag off">✕ Couldn’t do</span> ${esc(c.drill_title || 'a drill')}</p>` : c.drill_title ? `<p class="muted small">About: ${esc(c.drill_title)}</p>` : ''}
          ${c.body ? `<p class="pre">${esc(c.body)}</p>` : ''}
          ${c.user_id === state.me.id || isCoach() ? `<button type="button" class="link small" data-delc="${c.id}">Delete</button>` : ''}
        </div>`).join('') || `<p class="muted small">${isCoach() ? 'No feedback from the coach yet.' : 'Something didn’t go as planned? Tell the head coach here.'}</p>`}</div>
      <form id="cf" class="card stack">
        <textarea name="body" rows="2" placeholder="${isCoach() ? 'Reply to the coach…' : 'e.g. Court was wet, we skipped the serve drill'}"></textarea>
        ${p.drills.length ? `<select name="drill_id"><option value="">About the whole class</option>${p.drills.map((d) => `<option value="${d.drill_id}">${esc(d.title)}</option>`).join('')}</select>` : ''}
        <button type="submit">Send</button>
      </form>` : ''}
    ${p.can_edit ? `<div class="row actions">
      <a class="btn" href="#/plan/${p.id}/edit">Edit</a>
      <button class="secondary" id="dup">Duplicate</button>
      <button class="danger" id="del">Delete</button></div>` : ''}
    ${isCoach() ? `<p class="muted small">Created by ${esc(p.created_by_name || '—')}</p>` : ''}`;
  const reload = () => viewPlan(id);
  app.querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', async () => {
    const note = prompt('Couldn’t do this drill. Why? (optional)', '');
    if (note === null) return;
    try { await api('POST', `/api/plans/${p.id}/comments`, { kind: 'skipped', drill_id: Number(b.dataset.skip), body: note }); toast('Sent to the head coach'); reload(); } catch (e) { toast(e.message, true); }
  }));
  $('#cf')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api('POST', `/api/plans/${p.id}/comments`, { body: f.body.value, drill_id: f.drill_id?.value || null }); toast(isCoach() ? 'Sent' : 'Sent to the head coach'); reload(); } catch (err) { toast(err.message, true); }
  });
  $('#comments')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-delc]'); if (!b) return;
    if (!confirm('Delete this comment?')) return;
    try { await api('DELETE', `/api/comments/${b.dataset.delc}`); reload(); } catch (err) { toast(err.message, true); }
  });
  $('#dup')?.addEventListener('click', async () => {
    const date = prompt('Copy to which date? (YYYY-MM-DD)\nSame court, time and coach.', iso(addDays(parseISO(p.date), 7)));
    if (!date) return;
    try { const n = await api('POST', `/api/plans/${p.id}/duplicate`, { date }); toast('Class duplicated'); go(`#/plan/${n.id}`); } catch (e) { toast(e.message, true); }
  });
  $('#del')?.addEventListener('click', async () => {
    if (!confirm('Delete this class?')) return;
    await api('DELETE', `/api/plans/${p.id}`); toast('Class deleted'); go(`#/?date=${p.date}`);
  });
}

// ---------- Create / edit class ----------
export async function viewPlanForm(id, q) {
  if (!isCoach()) return go('#/'); // only the head coach plans classes
  const s = state.settings;
  const slot = s.slot_minutes;
  const [plan, drills, coaches, students] = await Promise.all([
    id ? api('GET', `/api/plans/${id}`) : {
      type: TYPES[q.type] ? q.type : 'academy',
      date: q.date || today(), start_time: q.start || '', end_time: q.start ? fromMin(Math.min(1440, toMin(q.start) + slot)) : '',
      court_id: q.court || '', coach_id: state.me.id, category_id: q.group || '', location: '', title: '', notes: '', drills: [], players: [],
    },
    api('GET', '/api/drills'),
    api('GET', '/api/coaches'),
    api('GET', '/api/students'),
  ]);
  let type = plan.type;
  const players = plan.players.map((x) => x.id);
  const studentById = Object.fromEntries(students.map((x) => [x.id, x]));
  for (const x of plan.players) studentById[x.id] ||= x; // inactive players already in the class
  const selected = plan.drills.map((d) => ({ drill_id: d.drill_id, minutes: d.minutes ?? '', sets: d.sets ?? '', reps: d.reps || '', notes: d.notes || '' }));
  const byId = Object.fromEntries(drills.map((d) => [d.id, d]));
  const courts = (s.courts || []).filter((c) => c.active || c.id === plan.court_id);

  app.innerHTML = `
    <a href="${id ? `#/plan/${id}` : '#/'}" class="back">‹ Cancel</a>
    <h1>${id ? 'Edit class' : 'New class'}</h1>
    <form id="f" class="stack">
      <div class="seg type-seg" id="tseg">${Object.entries(TYPES).map(([k, t]) => `<button type="button" data-type="${k}" class="${type === k ? 'on' : ''}">${t.label}<small>${t.hint}</small></button>`).join('')}</div>
      <fieldset class="card fields"><legend>When & where</legend>
        <div class="full"><label>Date</label><input type="date" name="date" value="${esc(plan.date)}"></div>
        <div><label>From</label><input type="time" name="start_time" value="${esc(plan.start_time || '')}" step="300"></div>
        <div><label>To</label><input type="time" name="end_time" value="${esc(plan.end_time === '24:00' ? '23:59' : plan.end_time || '')}" step="300"></div>
        <div><label>Court</label><select name="court_id">${options(courts, plan.court_id, 'No court')}</select></div>
        <div><label>Coach</label><select name="coach_id">${options(coaches, plan.coach_id, 'Unassigned')}</select></div>
        <div class="full hidden card banner warn" id="busy" role="alert"></div>
        <div class="full" id="locwrap"><label>Location <span class="muted small">(if not on a court)</span></label><input name="location" value="${esc(plan.location || '')}" placeholder="e.g. Gym · Track · Club house"></div>
        <div class="full" id="grpwrap"><label id="grplabel">Group</label><select name="category_id">${catOptions(plan.category_id, 'Choose…')}</select></div>
        <div class="full" id="plwrap"><label id="pllabel">Members</label>
          <div id="plsel" class="chips"></div>
          <input id="plq" type="search" placeholder="Search players to add…" autocomplete="off">
          <div id="plres" class="picker small-picker"></div></div>
        <div class="full"><label>Title (optional)</label><input name="title" value="${esc(plan.title)}" placeholder="e.g. Crosscourt forehand + serve"></div>
        <div class="full"><label>Notes (optional)</label><textarea name="notes" rows="2" placeholder="Focus of the day, what to bring…">${esc(plan.notes)}</textarea></div>
      </fieldset>
      <fieldset class="card"><legend>Drills <span class="total" id="total"></span></legend>
        <div id="sel"></div>
        <h3>Add drills</h3>
        <div class="filters three-col"><input id="pq" type="search" placeholder="Search drills…">
          <select id="ptype"><option value="">All types</option>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${t.label}</option>`).join('')}</select>
          <select id="pgrp">${catOptions(plan.category_id, 'All groups')}</select></div>
        <div class="picker" id="picker"></div>
        ${drills.length ? '' : '<p class="muted small">No drills yet. <a href="#/drill/new">Add the first one</a></p>'}
      </fieldset>
      <p class="error" id="err"></p>
      <div class="row sticky-actions"><button type="submit">Save class</button></div>
    </form>`;

  const form = $('#f');
  // When a start time is picked, fill in the end time using the default slot length
  form.start_time.addEventListener('change', () => {
    if (form.start_time.value && (!form.end_time.value || form.end_time.value <= form.start_time.value)) {
      form.end_time.value = fromMin(Math.min(1439, toMin(form.start_time.value) + slot));
    }
  });

  // ---- Busy courts and coaches: warn as soon as the date/time/court/coach is picked (saving is still allowed) ----
  const dayCache = {};
  const dayPlans = async (d) => (dayCache[d] ||= api('GET', `/api/plans?from=${d}&to=${d}`).catch(() => []));
  const label0 = (sel) => { for (const o of sel.options) o.dataset.label ||= o.textContent; };
  label0(form.court_id); label0(form.coach_id);
  let conflicts = [];
  async function checkBusy() {
    const d = form.date.value || today();
    const st = form.start_time.value;
    const en = form.end_time.value === '23:59' ? '24:00' : form.end_time.value;
    const others = (await dayPlans(d)).filter((p) => p.id !== id && p.start_time && p.end_time);
    const overl = st && en && en > st ? others.filter((p) => p.start_time < en && p.end_time > st) : [];
    const who = (p) => [classWho(p), p.coach_name].filter(Boolean).join(' · ');
    // mark the options that are taken at that time
    for (const [sel, key] of [[form.court_id, 'court_id'], [form.coach_id, 'coach_id']]) {
      for (const o of sel.options) {
        const hit = o.value && overl.find((p) => String(p[key]) === o.value);
        o.textContent = hit ? `${o.dataset.label} · busy ${timeRange(hit)}` : o.dataset.label;
      }
    }
    conflicts = [];
    const court = form.court_id.value && overl.find((p) => String(p.court_id) === form.court_id.value);
    if (court) conflicts.push(`<strong>${esc(court.court_name)}</strong> is already taken ${esc(timeRange(court))} (${esc(who(court))}).`);
    const coach = form.coach_id.value && overl.find((p) => String(p.coach_id) === form.coach_id.value);
    if (coach) conflicts.push(`<strong>${esc(coach.coach_name)}</strong> already has a class ${esc(timeRange(coach))}${coach.court_name ? ` on ${esc(coach.court_name)}` : ''} (${esc(classTitle(coach))}).`);
    const box = $('#busy');
    box.innerHTML = conflicts.length ? `${conflicts.join('<br>')}<br><span class="small">You can still save, or pick another court, coach or time.</span>` : '';
    box.classList.toggle('hidden', !conflicts.length);
  }
  for (const n of ['date', 'start_time', 'end_time', 'court_id', 'coach_id']) {
    form[n].addEventListener('change', checkBusy);
    form[n].addEventListener('input', checkBusy);
  }
  checkBusy();
  const totalMin = () => selected.reduce((t, x) => t + (Number(x.minutes) || byId[x.drill_id]?.duration_min || 0), 0);
  const showTotal = () => { const t = totalMin(); $('#total').textContent = t ? `· ${t} min` : ''; };

  function renderSelected() {
    $('#sel').innerHTML = selected.length ? selected.map((x, i) => {
      const d = byId[x.drill_id] || { title: '(deleted drill)' };
      return `<div class="card sel-drill" data-i="${i}">
        <div class="row spread"><strong>${i + 1}. ${esc(d.title)}</strong>
          <div class="row nowrap"><button type="button" class="icon" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
          <button type="button" class="icon" data-act="down" ${i === selected.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
          <button type="button" class="icon" data-act="rm" aria-label="Remove">✕</button></div></div>
        <div class="fields three">
          <div><label>Min</label><input type="number" inputmode="numeric" min="0" data-f="minutes" value="${esc(x.minutes)}" placeholder="${esc(d.duration_min ?? '')}"></div>
          <div><label>Sets</label><input type="number" inputmode="numeric" min="0" data-f="sets" value="${esc(x.sets)}" placeholder="${esc(d.sets ?? '')}"></div>
          <div><label>Reps</label><input data-f="reps" value="${esc(x.reps)}" placeholder="${esc(d.reps || '')}"></div>
          <div class="full"><input data-f="notes" value="${esc(x.notes)}" placeholder="Instructions for today (optional)"></div>
        </div>
      </div>`;
    }).join('') : '<p class="muted">No drills added yet. Pick them from the list below.</p>';
    showTotal();
  }
  function renderPicker() {
    const text = $('#pq').value.toLowerCase();
    const g = Number($('#pgrp').value);
    const t = $('#ptype').value;
    const list = drills.filter((d) => (!text || d.title.toLowerCase().includes(text) || (d.objective || '').toLowerCase().includes(text))
      && (!g || d.categories.includes(g)) && (!t || splitList(d.types).includes(t)));
    $('#picker').innerHTML = list.map((d) => `<button type="button" data-add="${d.id}"><span>+ ${esc(d.title)} <span class="tag level">${esc(LEVELS[d.level] || d.level)}</span></span><span class="muted small">${d.duration_min ? d.duration_min + ' min' : ''}</span></button>`).join('')
      || '<p class="muted small center">No drills match that filter.</p>';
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
    renderSelected(); toast(`Added: ${byId[b.dataset.add].title}`);
  });
  $('#pq').addEventListener('input', renderPicker);
  $('#pgrp').addEventListener('change', renderPicker);
  $('#ptype').addEventListener('change', renderPicker);

  // Type switch: academy = group; private = players; fitness = group and/or players, maybe no court.
  function syncType() {
    for (const b of form.querySelectorAll('#tseg button')) b.classList.toggle('on', b.dataset.type === type);
    $('#grpwrap').classList.toggle('hidden', type === 'private');
    $('#grplabel').textContent = type === 'academy' ? 'Group' : 'Group (optional)';
    $('#pllabel').textContent = type === 'private' ? 'Members' : 'Members (optional, besides the group)';
    $('#plwrap').classList.toggle('hidden', type === 'academy');
    $('#locwrap').classList.toggle('hidden', type !== 'fitness' && !form.location.value);
  }
  $('#tseg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    type = b.dataset.type; $('#ptype').value = type; syncType(); renderPicker();
  });
  // Players picker
  function renderPlayers() {
    $('#plsel').innerHTML = players.map((pid) => `<span class="chip on">${esc(studentById[pid]?.name || '?')} <button type="button" class="x" data-rm="${pid}" aria-label="Remove">✕</button></span>`).join('')
      || '<span class="muted small">No members added.</span>';
    const t = $('#plq').value.trim().toLowerCase();
    const list = students.filter((x) => !players.includes(x.id) && (!t || x.name.toLowerCase().includes(t) || x.username.includes(t))).slice(0, t ? 20 : 6);
    $('#plres').innerHTML = list.map((x) => `<button type="button" data-addp="${x.id}"><span>+ ${esc(x.name)}</span><span class="muted small">${esc(x.username)}</span></button>`).join('')
      || `<p class="muted small center">${students.length ? 'No matches.' : 'No members yet. The head coach adds them in Club → Memberships.'}</p>`;
  }
  $('#plwrap').addEventListener('click', (e) => {
    const add = e.target.closest('[data-addp]'); const rm = e.target.closest('[data-rm]');
    if (add) { players.push(Number(add.dataset.addp)); $('#plq').value = ''; }
    if (rm) players.splice(players.indexOf(Number(rm.dataset.rm)), 1);
    if (add || rm) renderPlayers();
  });
  $('#plq').addEventListener('input', renderPlayers);
  renderPlayers(); syncType();
  form.category_id.addEventListener('change', () => { $('#pgrp').value = form.category_id.value; renderPicker(); });
  renderSelected(); renderPicker();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let end = form.end_time.value;
    if (end === '23:59') end = '24:00';
    const body = {
      type, date: form.date.value, start_time: form.start_time.value, end_time: end,
      court_id: form.court_id.value || null, coach_id: form.coach_id.value || null,
      category_id: type === 'private' ? null : (Number(form.category_id.value) || null),
      players: type === 'academy' ? [] : players, location: form.location.value,
      title: form.title.value, notes: form.notes.value, drills: selected,
    };
    await checkBusy();
    const asked = conflicts.length > 0;
    if (asked && !confirm(`${$('#busy').innerText.replace(/\n?You can still save.*$/s, '')}\n\nSave anyway?`)) return;
    try {
      const r = await api(id ? 'PUT' : 'POST', id ? `/api/plans/${id}` : '/api/plans', body);
      if (r.warning && !asked) alert(`Class saved.\n\nHeads-up: ${r.warning}`); else toast('Class saved');
      go(`#/plan/${r.id}`);
    } catch (err) { $('#err').textContent = err.message; $('#err').scrollIntoView({ block: 'center' }); }
  });
}

// ---------- Practice mode (full screen, one drill at a time) ----------
export async function viewPractice(id) {
  const p = await api('GET', `/api/plans/${id}`);
  const details = await Promise.all(p.drills.map((d) => api('GET', `/api/drills/${d.drill_id}`)));
  const key = `practice-${id}`;
  let idx = Math.min(Number(localStorage.getItem(key)) || 0, p.drills.length - 1);
  document.body.classList.add('practice');

  // Keep the screen on while practicing
  let wakeLock = null;
  const lock = async () => { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } };
  const onVis = () => { if (document.visibilityState === 'visible') lock(); };
  lock();
  document.addEventListener('visibilitychange', onVis);

  // Countdown timer + rest between sets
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
    } catch { /* no audio */ }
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
    $('#tplay').textContent = timer.running ? '❚❚ Pause' : (timer.left === timer.total ? '▶ Start' : '▶ Resume');
  }
  function paintRest() {
    const el = $('#rest'); if (!el) return;
    el.classList.toggle('hidden', !rest.on);
    $('#restclock').textContent = fmtClock(rest.left);
  }
  function paintSets(sets) {
    const el = $('#sets'); if (!el) return;
    el.innerHTML = [...Array(sets)].map((_, i) => `<button type="button" class="set ${i < done ? 'done' : ''}" data-set="${i + 1}">${i + 1}</button>`).join('');
    $('#setlabel').textContent = done >= sets ? 'All sets done!' : `Set ${done + 1} of ${sets}`;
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
        <a href="#/plan/${p.id}" class="pr-close" aria-label="Exit">✕</a>
        <div class="pr-progress"><div id="bar"></div></div>
        <span class="pr-count">${idx + 1}/${p.drills.length}</span>
      </div>
      <h1 class="pr-title">${esc(d.title)}</h1>
      ${timer.total ? `<div class="pr-timer card">
        <div id="clock" class="clock">${fmtClock(timer.left)}</div>
        <div class="row center-row"><button type="button" id="tplay" class="big"></button><button type="button" id="treset" class="secondary" aria-label="Reset">↺</button>
          <button type="button" id="tplus" class="secondary">+1 min</button></div>
      </div>` : ''}
      ${e.sets ? `<div class="pr-sets card"><div class="row spread"><strong id="setlabel"></strong><span class="muted small">${dosage({ ...e, minutes: null, sets: null }) || ''}</span></div>
        <div id="sets" class="sets"></div>
        <div id="rest" class="rest hidden">Rest <strong id="restclock"></strong> <button type="button" class="secondary" id="skip">Skip</button></div></div>` : ''}
      <div class="drill-detail">${drillDetailHtml(det, { minutes: e.minutes, sets: e.sets, reps: e.reps, notes: d.notes })}</div>
      <div class="pr-nav">
        <button type="button" class="secondary" id="prev" ${idx === 0 ? 'disabled' : ''}>‹ Back</button>
        <button type="button" id="next">${idx === p.drills.length - 1 ? 'Finish ✓' : 'Next ›'}</button>
      </div>`;
    $('#bar').style.width = `${((idx + 1) / p.drills.length) * 100}%`;
    window.scrollTo(0, 0);
    if (timer.total) {
      paintTimer();
      $('#tplay').addEventListener('click', () => {
        if (timer.running) { timer.running = false; } else {
          if (timer.left === 0) timer.left = timer.total;
          timer.endAt = Date.now() + timer.left * 1000; timer.running = true;
          audio ||= new AudioContext(); // sound must be enabled from a user tap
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
      if (idx < p.drills.length - 1) { idx++; render(); } else { localStorage.removeItem(key); toast('Practice complete!'); go(`#/plan/${p.id}`); }
    });
  }
  render();
}
