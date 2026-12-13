// Memberships (head coach): plans for members from outside the academy, and who expires when.
// Members only see private lessons and fitness (see src/access.js). Payments are not handled here (yet).
import { $, app, esc, api, go, toast, isCoach, isMember, memberStatus, memberTag, typeTags, TYPES, plural, parseISO, fmtShort } from '../core.js';

const INCLUDES = Object.entries(TYPES).filter(([k]) => k !== 'academy');
const includesChecks = (sel) => INCLUDES.map(([k, t]) =>
  `<label class="inline"><input type="checkbox" name="includes" value="${k}" ${sel.includes(k) ? 'checked' : ''}> ${t.icon} ${t.label}</label>`).join('');
const planBody = (f) => ({
  name: f.name.value, price: f.price.value, months: f.months.value, description: f.description.value,
  includes: [...f.querySelectorAll('input[name="includes"]:checked')].map((i) => i.value),
  active: f.active ? f.active.checked : true,
});

export async function viewMemberships(q = {}) {
  if (!isCoach()) return go('#/');
  const [plans, users] = await Promise.all([api('GET', '/api/membership-plans'), api('GET', '/api/users')]);
  const members = users.filter((u) => isMember(u));
  const by = { expired: [], soon: [], active: [], upcoming: [] };
  for (const u of members) by[memberStatus(u).key].push(u);
  const filter = by[q.show] ? q.show : '';
  const shown = (filter ? by[filter] : members).sort((a, b) => String(a.membership_end || '9999').localeCompare(String(b.membership_end || '9999')));
  const stat = (k, label) => `<a href="#/memberships${filter === k ? '' : `?show=${k}`}" class="card stat ${filter === k ? 'on' : ''} s-${k}"><strong>${by[k].length}</strong><span class="small">${label}</span></a>`;

  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <div class="row spread"><h1>Memberships</h1><a class="btn" href="#/user/new?role=student&type=member">+ Member</a></div>
    <p class="muted small">For people who train <strong>outside the academy</strong>: with their own login they only see their private lessons and fitness,
      while their membership is active. When it expires they can still sign in, but see a notice to renew.</p>
    <div class="stats">${stat('active', 'Active')}${stat('soon', 'Expire ≤ 7 days')}${stat('expired', 'Expired')}</div>
    <div class="stack" id="mlist">${shown.map((u) => `
      <a class="card person" href="#/user/${u.id}">
        <span class="person-main"><strong>${esc(u.name)}</strong> ${memberTag(u)}<br>
        <span class="muted small">${esc(u.membership_plan || 'No plan')}${u.membership_end ? ` · until ${esc(fmtShort(parseISO(u.membership_end)))}` : ''}</span></span>
        <span class="chev">›</span></a>`).join('') || `<p class="muted">${members.length ? 'No members here.' : 'No members yet. Tap “+ Member” to add one.'}</p>`}</div>

    <h2>Plans</h2>
    <div class="stack" id="plans">${plans.map((p) => `
      <form class="card fields plan-form" data-id="${p.id}">
        <div class="full row spread"><strong>${esc(p.name)}</strong><span class="muted small">${plural(p.members, 'member')}${p.active ? '' : ' · <span class="tag off">hidden</span>'}</span></div>
        <div><label>Name</label><input name="name" value="${esc(p.name)}" required></div>
        <div><label>Price <span class="muted small">(shown only)</span></label><input name="price" value="${esc(p.price)}" placeholder="$150 / month"></div>
        <div><label>Length (months)</label><input name="months" type="number" min="1" max="120" value="${esc(p.months ?? '')}" placeholder="1"></div>
        <div class="full"><label>Includes</label><div class="checks">${includesChecks(p.includes.split(','))}</div></div>
        <div class="full"><label>Description</label><input name="description" value="${esc(p.description)}" placeholder="e.g. 4 private lessons + gym access"></div>
        <div class="full checks"><label class="inline"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Offered (shows in the member form)</label></div>
        <div class="row full"><button type="submit" class="secondary">Save</button><button type="button" class="danger" data-del="${p.id}">Delete</button></div>
      </form>`).join('') || '<p class="muted">No plans yet.</p>'}</div>
    <form id="np" class="card fields">
      <h2 class="full">New plan</h2>
      <div><label>Name</label><input name="name" required placeholder="e.g. Private + Fitness monthly"></div>
      <div><label>Price <span class="muted small">(shown only)</span></label><input name="price" placeholder="$150 / month"></div>
      <div><label>Length (months)</label><input name="months" type="number" min="1" max="120" value="1"></div>
      <div class="full"><label>Includes</label><div class="checks">${includesChecks(['private', 'fitness'])}</div></div>
      <div class="full"><label>Description</label><input name="description" placeholder="e.g. 4 private lessons + gym access"></div>
      <div class="row full"><button type="submit">Add plan</button></div>
    </form>
    <p class="muted small">Payments aren’t handled in the app yet: when a member pays, open their profile and tap <strong>Renew</strong>.</p>`;

  $('#np').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/membership-plans', planBody(e.target)); toast('Plan created'); viewMemberships(q); } catch (err) { toast(err.message, true); }
  });
  $('#plans').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('PUT', `/api/membership-plans/${e.target.dataset.id}`, planBody(e.target)); toast('Saved'); viewMemberships(q); } catch (err) { toast(err.message, true); }
  });
  $('#plans').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!confirm('Delete this plan? Its members keep their dates but will have no plan. To stop offering it, uncheck “Offered” instead.')) return;
    try { await api('DELETE', `/api/membership-plans/${b.dataset.del}`); toast('Plan deleted'); viewMemberships(q); } catch (err) { toast(err.message, true); }
  });
}
