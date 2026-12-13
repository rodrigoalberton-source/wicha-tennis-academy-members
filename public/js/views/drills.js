// Drill library: list, detail, form (with photos) and spreadsheet import.
import {
  $, app, esc, lines, api, go, toast, state, isStaff, isCoach, isMember, LEVELS, catTags, catOptions, catChecks, checked,
  videosHtml, dosage, mediaUrl, plural, TYPES, FOCUS, PLACES, splitList, typeTags, listTags, valueChecks, checkedValues,
} from '../core.js';
import { uploadImage } from '../images.js';
import { parseCSV, rowsToDrills, TEMPLATE_CSV } from '../csv.js';

// Drill detail block: used by the drill page and by practice mode.
// `o` = class-specific values that override the drill's (minutes, sets, reps, today's notes).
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
    ${o.notes ? `<div class="note"><strong>Today:</strong> ${esc(o.notes)}</div>` : ''}
    ${d.images?.length ? `<div class="carousel">${d.images.map((im) => `<figure><img src="${mediaUrl(im.filename)}" alt="${esc(im.caption)}" loading="lazy">${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ''}</figure>`).join('')}</div>
      ${d.images.length > 1 ? '<p class="muted small center">Swipe for more photos →</p>' : ''}` : ''}
    ${videosHtml(d.videos)}
    ${d.players || d.materials || d.setup ? `<div class="card info">
      ${d.players ? `<p><strong>Players:</strong> ${esc(d.players)}</p>` : ''}
      ${d.materials ? `<p><strong>Equipment:</strong> ${esc(d.materials)}</p>` : ''}
      ${d.setup ? `<p class="pre"><strong>Setup:</strong> ${esc(d.setup)}</p>` : ''}</div>` : ''}
    ${steps.length ? `<h3>Step by step</h3><ol class="steps-list">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    ${list('Coaching keys', d.keys, 'keys')}
    ${list('Common mistakes', d.errors, 'errors')}
    ${list('Variations & progressions', d.variations)}`;
}

export async function viewDrills(q) {
  const drills = await api('GET', '/api/drills');
  const type = TYPES[q.type] ? q.type : '';
  const count = (t) => drills.filter((d) => splitList(d.types).includes(t)).length;
  app.innerHTML = `
    <div class="row spread"><h1>Drills</h1>
      ${isStaff() ? `<div class="row">${isCoach() ? '<a class="btn secondary" href="#/drills/import">Import</a>' : ''}<a class="btn" href="#/drill/new${type ? `?type=${type}` : ''}">+ New</a></div>` : ''}</div>
    <div class="seg ${isMember() ? '' : 'seg-4'}">
      <a href="#/drills" class="${type ? '' : 'on'}">All</a>
      ${Object.entries(TYPES).filter(([k]) => !(isMember() && k === 'academy')).map(([k, t]) => `<a href="#/drills?type=${k}" class="${type === k ? 'on' : ''}">${t.icon} ${t.label} <span class="n">${count(k)}</span></a>`).join('')}
    </div>
    <div class="filters">
      <input id="q" type="search" placeholder="Search…" value="${esc(q.q || '')}">
      <select id="c">${catOptions(q.group || '', 'Group')}</select>
      <select id="l"><option value="">Level</option>${Object.entries(LEVELS).filter(([k]) => k !== 'all').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      ${type === 'fitness' ? `
      <select id="fo"><option value="">Focus</option>${Object.entries(FOCUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <select id="pl"><option value="">Where</option>${Object.entries(PLACES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>` : ''}
    </div>
    <p class="muted small" id="count"></p>
    <div class="drill-list" id="list"></div>`;
  function render() {
    const text = $('#q').value.toLowerCase();
    const c = Number($('#c').value);
    const l = $('#l').value;
    const fo = $('#fo')?.value;
    const pl = $('#pl')?.value;
    const pool = type ? drills.filter((d) => splitList(d.types).includes(type)) : drills;
    const list = pool.filter((d) => (!text || d.title.toLowerCase().includes(text) || (d.objective || '').toLowerCase().includes(text))
      && (!c || d.categories.includes(c)) && (!l || d.level === l || d.level === 'all')
      && (!fo || splitList(d.focus).includes(fo)) && (!pl || splitList(d.places).includes(pl)));
    $('#count').textContent = `${list.length} of ${plural(pool.length, type ? `${TYPES[type].label.toLowerCase()} drill` : 'drill')}`;
    const icon = (d) => (splitList(d.types).includes('fitness') && !splitList(d.types).includes('academy') ? '💪' : '🎾');
    $('#list').innerHTML = list.map((d) => `
      <a class="card card-link drill-card" href="#/drill/${d.id}">
        ${d.thumb ? `<img class="thumb" src="${mediaUrl(d.thumb)}" alt="" loading="lazy">` : `<div class="thumb ph">${icon(d)}</div>`}
        <div class="drill-card-body">
          <strong>${esc(d.title)}</strong> ${d.has_video ? '<span class="vid" title="Has video">▶</span>' : ''}
          ${d.objective ? `<div class="muted small clamp">${esc(d.objective)}</div>` : ''}
          <div class="small">${dosage({ sets: d.sets, reps: d.reps, minutes: d.duration_min })}</div>
          <div>${type ? '' : typeTags(d.types)}<span class="tag level">${esc(LEVELS[d.level] || d.level)}</span>${listTags(d.focus, FOCUS, 'focus')}${catTags(d.categories)}</div>
        </div>
      </a>`).join('') || `<p class="muted">${pool.length ? 'No drills match those filters.' : 'No drills here yet.'}</p>`;
  }
  ['#q', '#c', '#l', '#fo', '#pl'].forEach((sel) => $(sel)?.addEventListener('input', render));
  render();
}

export async function viewDrill(id) {
  const d = await api('GET', `/api/drills/${id}`);
  app.innerHTML = `
    <a href="#/drills" class="back">‹ Drills</a>
    <h1>${esc(d.title)}</h1>
    <p>${typeTags(d.types)}<span class="tag level">${esc(LEVELS[d.level] || d.level)}</span>${catTags(d.categories)}</p>
    ${d.focus || d.places ? `<p class="small">${d.focus ? `<strong>Focus:</strong> ${listTags(d.focus, FOCUS, 'focus')}` : ''} ${d.places ? `<strong>Where:</strong> ${listTags(d.places, PLACES, 'place')}` : ''}</p>` : ''}
    <div class="drill-detail">${drillDetailHtml(d)}</div>
    ${isStaff() ? `<div class="row actions"><a class="btn" href="#/drill/${d.id}/edit">Edit</a>${isCoach() ? '<button class="danger" id="del">Delete</button>' : ''}</div>` : ''}`;
  $('#del')?.addEventListener('click', async () => {
    if (!confirm('Delete this drill? It will also be removed from any classes that use it.')) return;
    await api('DELETE', `/api/drills/${d.id}`); toast('Drill deleted'); go('#/drills');
  });
}

export async function viewDrillForm(id, q = {}) {
  if (!isStaff()) return go('#/drills');
  const d = id ? await api('GET', `/api/drills/${id}`) : { level: 'all', categories: [], images: [], types: TYPES[q.type] ? q.type : 'academy', focus: '', places: '' };
  const images = d.images.map((i) => ({ filename: i.filename, caption: i.caption }));
  const val = (k) => esc(d[k] ?? '');
  const ta = (name, label, hint, rows = 4) => `<div class="full"><label>${label}</label><textarea name="${name}" rows="${rows}" placeholder="${hint}">${val(name)}</textarea></div>`;

  app.innerHTML = `
    <a href="${id ? `#/drill/${id}` : '#/drills'}" class="back">‹ Cancel</a>
    <h1>${id ? 'Edit drill' : 'New drill'}</h1>
    <form id="f" class="stack">
      <fieldset class="card fields"><legend>Basics</legend>
        <div class="full"><label>Drill name *</label><input name="title" value="${val('title')}" required placeholder="e.g. Crosscourt forehand rally"></div>
        <div class="full"><label>Objective</label><input name="objective" value="${val('objective')}" placeholder="e.g. Consistency and depth on the crosscourt forehand"></div>
        <div><label>Level</label><select name="level">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${d.level === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="full"><label>Training type <span class="muted small">(where you use it, pick one or more)</span></label>${valueChecks('types', TYPES, d.types)}</div>
        <div class="full"><label>Groups</label>${catChecks('cat', d.categories)}<p class="muted small">For academy classes. Members see fitness drills and the drills in their own classes.</p></div>
      </fieldset>
      <fieldset class="card fields" id="fitfs"><legend>Fitness details</legend>
        <div class="full"><label>Focus</label>${valueChecks('focus', FOCUS, d.focus)}</div>
        <div class="full"><label>Where it can be done</label>${valueChecks('places', PLACES, d.places)}</div>
      </fieldset>
      <fieldset class="card fields"><legend>Time & reps</legend>
        <div><label>Total time (min)</label><input type="number" inputmode="numeric" min="0" name="duration_min" value="${val('duration_min')}"></div>
        <div><label>Sets</label><input type="number" inputmode="numeric" min="0" name="sets" value="${val('sets')}" placeholder="e.g. 3"></div>
        <div><label>Reps per set</label><input name="reps" value="${val('reps')}" placeholder="e.g. 10 · 20 shots · 45 s"></div>
        <div><label>Rest between sets (sec)</label><input type="number" inputmode="numeric" min="0" name="rest_sec" value="${val('rest_sec')}" placeholder="e.g. 60"></div>
      </fieldset>
      <fieldset class="card fields"><legend>Setup</legend>
        <div><label>Players</label><input name="players" value="${val('players')}" placeholder="e.g. 2–4"></div>
        <div><label>Equipment</label><input name="materials" value="${val('materials')}" placeholder="e.g. cones, ball basket"></div>
        ${ta('setup', 'Court positioning', 'e.g. Coach feeds from the T, players line up behind the baseline', 2)}
      </fieldset>
      <fieldset class="card fields"><legend>Instructions <span class="muted small">(one item per line)</span></legend>
        ${ta('steps', 'Step by step', 'One step per line', 6)}
        ${ta('keys', 'Coaching keys', 'e.g. Split-step as the opponent makes contact')}
        ${ta('errors', 'Common mistakes', 'e.g. Standing still after the shot', 3)}
        ${ta('variations', 'Variations & progressions', 'e.g. Add a target near the baseline', 3)}
      </fieldset>
      <fieldset class="card fields"><legend>Photos & videos</legend>
        <div class="full"><label>Photos (diagrams, positions…)</label>
          <div id="imgs" class="img-edit"></div>
          <label class="btn secondary file-btn">📷 Add photos<input type="file" id="file" accept="image/*" multiple hidden></label>
          <span id="upl" class="muted small"></span></div>
        ${ta('videos', 'Video links (one per line)', 'YouTube, Instagram (reels), Vimeo, TikTok or Google Drive', 3)}
      </fieldset>
      <p class="error" id="err"></p>
      <div class="row sticky-actions"><button type="submit">Save drill</button></div>
    </form>`;

  const form = $('#f');
  const syncFit = () => $('#fitfs').classList.toggle('hidden', !checkedValues(form, 'types').includes('fitness') && !d.focus && !d.places);
  form.addEventListener('change', (e) => { if (e.target.name === 'types') syncFit(); });
  syncFit();
  function renderImgs() {
    $('#imgs').innerHTML = images.map((im, i) => `
      <div class="img-item" data-i="${i}">
        <img src="${mediaUrl(im.filename)}" alt="">
        <input data-cap value="${esc(im.caption)}" placeholder="Caption (optional)">
        <div class="row"><button type="button" class="icon" data-act="left" ${i === 0 ? 'disabled' : ''} aria-label="Move earlier">←</button>
          <button type="button" class="icon" data-act="right" ${i === images.length - 1 ? 'disabled' : ''} aria-label="Move later">→</button>
          <button type="button" class="icon" data-act="rm" aria-label="Remove">✕</button></div>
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
      $('#upl').textContent = `Uploading ${n + 1} of ${files.length}…`;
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
    body.types = checkedValues(form, 'types');
    body.focus = checkedValues(form, 'focus');
    body.places = checkedValues(form, 'places');
    if (!body.types.length) { $('#err').textContent = 'Pick at least one training type'; return; }
    body.images = images;
    try {
      const r = await api(id ? 'PUT' : 'POST', id ? `/api/drills/${id}` : '/api/drills', body);
      toast('Drill saved'); go(`#/drill/${r.id}`);
    } catch (err) { $('#err').textContent = err.message; }
  });
}

// ---------- Import from Excel / Google Sheets ----------
export function viewImport() {
  if (!isCoach()) return go('#/drills');
  app.innerHTML = `
    <a href="#/drills" class="back">‹ Drills</a>
    <h1>Import drills from a spreadsheet</h1>
    <div class="card stack">
      <p>To load many drills at once:</p>
      <ol>
        <li>Download the template and open it in Excel or Google Sheets.</li>
        <li>Fill in one row per drill. Only <strong>name</strong> is required.</li>
        <li>For multi-line fields (steps, keys, mistakes, variations, videos) separate each line with <code>|</code>.</li>
        <li>In <strong>groups</strong> separate with commas, e.g. <code>Juniors, Adults</code> (missing groups are created automatically).</li>
        <li>Save as CSV, or copy the cells, and load them below.</li>
      </ol>
      <p><button type="button" class="secondary" id="tpl">⬇ Download template</button></p>
      <p class="muted small">Photos are added afterwards by editing each drill from a phone or computer.</p>
    </div>
    <div class="card stack">
      <label class="btn secondary file-btn">📄 Choose CSV file<input type="file" id="file" accept=".csv,.tsv,.txt,text/csv" hidden></label>
      <div><label>…or paste the cells copied from the spreadsheet here (including the header row)</label><textarea id="paste" rows="5"></textarea></div>
      <div class="checks"><label><input type="checkbox" id="upd"> If a drill with the same name already exists, update it</label></div>
      <div id="preview"></div>
      <p class="error" id="err"></p>
      <button id="go" disabled>Import</button>
    </div>`;
  let parsed = [];
  $('#tpl').addEventListener('click', () => {
    const blob = new Blob(['﻿' + TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'drills-template.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  function load(text) {
    $('#err').textContent = '';
    try {
      parsed = rowsToDrills(parseCSV(text));
      $('#preview').innerHTML = parsed.length ? `<p><strong>${plural(parsed.length, 'drill')}</strong> ready to import:</p>
        <div class="table-wrap"><table><thead><tr><th>Name</th><th>Level</th><th>Sets × reps</th><th>Groups</th></tr></thead>
        <tbody>${parsed.slice(0, 50).map((d) => `<tr><td>${esc(d.title)}</td><td>${esc(d.level || '')}</td><td>${esc([d.sets, d.reps].filter(Boolean).join(' × '))}</td><td>${esc(d.categories || '')}</td></tr>`).join('')}</tbody></table></div>
        ${parsed.length > 50 ? `<p class="muted small">…and ${parsed.length - 50} more</p>` : ''}` : '';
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
      $('#preview').innerHTML = `<div class="note">✅ Created: <strong>${r.created}</strong> · Updated: <strong>${r.updated}</strong> · Skipped (already existed): <strong>${r.skipped}</strong>
        ${r.errors.length ? `<br><br>Problems:<br>${r.errors.map(esc).join('<br>')}` : ''}</div><p><a href="#/drills">Go to the library</a></p>`;
    } catch (e) { $('#err').textContent = e.message; $('#go').disabled = false; }
  });
}
