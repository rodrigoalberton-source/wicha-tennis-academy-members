// API tests: `npm test`. Each run uses a fresh temporary database.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenis-test-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_USER = 'coach';
process.env.ADMIN_PASSWORD = 'coach123';
process.removeAllListeners('warning');

const app = require('../src/app');
const { bootstrap } = require('../src/db');

let server;
let base;
before(async () => {
  bootstrap();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

// Minimal client that keeps the session cookie
function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return {
    get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: (u) => call('DELETE', u, {}),
    login: (username, password) => call('POST', '/api/login', { username, password }),
  };
}

const coach = client();
const sub = client();
const sub2 = client();
const student = client();
const ids = {};

test('login and users', async () => {
  assert.equal((await coach.login('coach', 'mal')).status, 401);
  assert.equal((await coach.login('coach', 'coach123')).status, 200);
  ids.juv = (await coach.post('/api/categories', { name: 'Juniors' })).body.id;
  ids.comp = (await coach.post('/api/categories', { name: 'High Performance' })).body.id;
  ids.sub = (await coach.post('/api/users', { username: 'ana', name: 'Ana', role: 'subcoach', password: 'secreta1' })).body.id;
  ids.sub2 = (await coach.post('/api/users', { username: 'bruno', name: 'Bruno', role: 'subcoach', password: 'secreta1' })).body.id;
  ids.student = (await coach.post('/api/users', { username: 'alu', name: 'Alu', role: 'student', password: 'secreta1', categories: [ids.juv] })).body.id;
  // accounts for players are always members (academy players don't have accounts) and aren't in groups
  assert.equal((await coach.post('/api/users', { username: 'ana', name: 'X', role: 'student', password: 'secreta1' })).status, 409);
  assert.equal((await sub.login('ana', 'secreta1')).status, 200);
  assert.equal((await sub2.login('bruno', 'secreta1')).status, 200);
  await student.login('alu', 'secreta1');
  const me = (await student.get('/api/me')).body.user;
  assert.equal(me.player_type, 'member');
  assert.deepEqual(me.categories, []);
});

test('admin permissions', async () => {
  assert.equal((await student.get('/api/users')).status, 403);
  assert.equal((await sub.get('/api/users')).status, 403);
  assert.equal((await sub.put('/api/settings', { club_name: 'x' })).status, 403);
  assert.equal((await coach.put('/api/settings', { day_start: '17:00', day_end: '24:00' })).status, 200);
  const s = await student.get('/api/settings');
  assert.equal(s.body.courts.length, 6);
  ids.court1 = s.body.courts[0].id;
  ids.court2 = s.body.courts[1].id;
});

test('people: contacts, reset password, must change, my profile', async () => {
  // contact details and validation
  const c = await coach.post('/api/users', { username: 'carla', name: 'Carla Diaz', role: 'subcoach', password: 'secreta1', phone: '(305) 555-0199', email: 'Carla@Example.com', notes: 'Mon/Wed' });
  assert.equal(c.status, 200);
  assert.equal(c.body.email, 'carla@example.com');
  assert.equal(c.body.must_change_password, 1);
  assert.equal((await coach.post('/api/users', { username: 'bad', name: 'Bad', role: 'subcoach', password: 'secreta1', email: 'nope' })).status, 400);
  assert.equal((await coach.put(`/api/users/${c.body.id}`, { phone: 'call me' })).status, 400);
  // rename username, keep it unique
  assert.equal((await coach.put(`/api/users/${c.body.id}`, { username: 'ana' })).status, 409);
  assert.equal((await coach.put(`/api/users/${c.body.id}`, { username: 'carla.d' })).body.username, 'carla.d');
  // first sign-in reports must_change; changing the password clears it
  const carla = client();
  const l = await carla.login('carla.d', 'secreta1');
  assert.equal(l.body.user.must_change, true);
  assert.equal((await carla.post('/api/me/password', { current: 'secreta1', next: 'secreta1' })).status, 400);
  assert.equal((await carla.post('/api/me/password', { current: 'secreta1', next: 'mypass99' })).status, 200);
  assert.equal((await carla.get('/api/me')).body.user.must_change, false);
  // only the head coach can reset; reset signs the user out and gives a temp password
  assert.equal((await sub.post(`/api/users/${c.body.id}/reset-password`)).status, 403);
  assert.equal((await coach.post(`/api/users/1/reset-password`)).status, 400);
  const r = await coach.post(`/api/users/${c.body.id}/reset-password`);
  assert.equal(r.status, 200);
  assert.match(r.body.password, /^[a-z]+-\d{4}-[a-z]{2}$/);
  assert.equal(r.body.user.must_change_password, 1);
  assert.equal((await carla.get('/api/me')).status, 401);
  assert.equal((await carla.login('carla.d', 'mypass99')).status, 401);
  assert.equal((await carla.login('carla.d', r.body.password)).body.user.must_change, true);
  // players and coaches can edit their own contact details, not other fields
  const me = await carla.put('/api/me', { name: 'Carla D.', phone: '305-555-0100', email: 'carla@club.com', role: 'coach' });
  assert.equal(me.status, 200);
  const list = (await coach.get('/api/users')).body;
  const row = list.find((u) => u.id === c.body.id);
  assert.equal(row.role, 'subcoach');
  assert.equal(row.phone, '305-555-0100');
  assert.ok(row.last_login_at);
  assert.equal(row.password_hash, undefined);
  // notes are head coach only
  assert.equal((await sub.get('/api/users')).status, 403);
});

test('drills: create, all fields and visibility', async () => {
  assert.equal((await sub.post('/api/drills', { title: 'x' })).status, 403); // only the head coach writes drills
  const r = await coach.post('/api/drills', {
    title: 'Crosscourt rally', level: 'intermediate', sets: 3, reps: '20 shots', rest_sec: 60, duration_min: 12,
    steps: 'Step 1\nStep 2', keys: 'Key', videos: 'https://www.instagram.com/reel/ABC123/', categories: [ids.juv],
  });
  assert.equal(r.status, 200);
  ids.drillJuv = r.body.id;
  ids.drillComp = (await coach.post('/api/drills', { title: '3-shot point', categories: [ids.comp] })).body.id;
  const d = (await sub.get(`/api/drills/${ids.drillJuv}`)).body;
  assert.equal(d.sets, 3);
  assert.equal(d.reps, '20 shots');
  // members never see academy drills
  assert.equal((await student.get(`/api/drills/${ids.drillJuv}`)).status, 404);
  assert.deepEqual((await student.get('/api/drills')).body, []);
  assert.equal((await student.post('/api/drills', { title: 'x' })).status, 403);
  assert.equal((await sub.del(`/api/drills/${ids.drillComp}`)).status, 403);
  assert.equal((await coach.post('/api/drills', { title: 'x', videos: 'no-es-un-link' })).status, 400);
});

test('photos: only valid images', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  assert.equal((await sub.post('/api/uploads', { data: `data:image/png;base64,${png}` })).status, 403);
  const up = await coach.post('/api/uploads', { data: `data:image/png;base64,${png}` });
  assert.equal(up.status, 200);
  assert.equal((await coach.post('/api/uploads', { data: `data:image/png;base64,${Buffer.from('hello').toString('base64')}` })).status, 400);
  const d = (await sub.get(`/api/drills/${ids.drillJuv}`)).body;
  assert.equal((await sub.put(`/api/drills/${ids.drillJuv}`, d)).status, 403);
  assert.equal((await coach.put(`/api/drills/${ids.drillJuv}`, { ...d, images: [{ filename: up.body.filename, caption: 'Diagram' }] })).status, 200);
  assert.equal((await sub2.get(`/api/drills/${ids.drillJuv}`)).body.images[0].caption, 'Diagram');
  const res = await fetch(`${base}/media/${up.body.filename}`);
  assert.equal(res.status, 401); // photos are not visible without a session
});

test('classes: courts, times and overlaps', async () => {
  const base = { date: '2030-01-07', category_id: ids.juv, drills: [{ drill_id: ids.drillJuv, minutes: 10, sets: 2 }] };
  assert.equal((await sub.post('/api/plans', { ...base, court_id: ids.court1, coach_id: ids.sub })).status, 403); // only the head coach plans
  const a = await coach.post('/api/plans', { ...base, start_time: '17:00', end_time: '18:00', court_id: ids.court1, coach_id: ids.sub });
  assert.equal(a.status, 200);
  ids.planA = a.body.id;
  // same court, overlapping time → saved, with a heads-up
  const c1 = await coach.post('/api/plans', { ...base, start_time: '17:30', end_time: '18:30', court_id: ids.court1, coach_id: ids.sub2 });
  assert.equal(c1.status, 200);
  assert.match(c1.body.warning, /already booked/);
  await coach.del(`/api/plans/${c1.body.id}`);
  // same coach on another court at the same time → saved, with a heads-up
  const c2 = await coach.post('/api/plans', { ...base, start_time: '17:00', end_time: '18:00', court_id: ids.court2, coach_id: ids.sub });
  assert.match(c2.body.warning, /already has a class/);
  await coach.del(`/api/plans/${c2.body.id}`);
  // back-to-back (18:00) → no warning
  const bb = await coach.post('/api/plans', { ...base, start_time: '18:00', end_time: '19:00', court_id: ids.court1, coach_id: ids.sub2 });
  assert.equal(bb.body.warning, null);
  // a wrong or missing end time becomes one slot long
  const wrong = await coach.post('/api/plans', { ...base, start_time: '20:00', end_time: '19:00' });
  assert.equal(wrong.body.end_time, '21:00');
  await coach.del(`/api/plans/${wrong.body.id}`);
  // saving with almost nothing filled in works (the head coach completes it later)
  const bare = await coach.post('/api/plans', { coach_id: ids.sub2, drills: [{ drill_id: ids.drillJuv }] });
  assert.equal(bare.status, 200);
  assert.equal(bare.body.category_id, null);
  assert.ok(bare.body.date);
  await coach.del(`/api/plans/${bare.body.id}`);
});

test('classes: who can see and who can edit', async () => {
  // the assigned coach sees the class; other coaches don't
  const p = (await sub.get(`/api/plans/${ids.planA}`)).body;
  assert.equal(p.court_name, 'Court 1');
  assert.equal(p.drills[0].sets, 2);
  assert.equal(p.can_edit, false);
  assert.equal((await sub2.get(`/api/plans/${ids.planA}`)).status, 404);
  assert.ok((await sub2.get('/api/plans?from=2030-01-01&to=2030-01-31')).body.every((x) => x.coach_id === ids.sub2));
  assert.ok((await sub.get('/api/plans?from=2030-01-01&to=2030-01-31')).body.some((x) => x.id === ids.planA));
  // coaches can still read the whole drill library
  assert.equal((await sub2.get(`/api/drills/${ids.drillComp}`)).status, 200);
  // members never see academy classes
  assert.equal((await student.get(`/api/plans/${ids.planA}`)).status, 404);
  assert.deepEqual((await student.get('/api/plans?from=2030-01-01&to=2030-01-31')).body, []);
  // coaches can't edit or delete, not even their own classes
  assert.equal((await sub.put(`/api/plans/${ids.planA}`, { date: '2030-01-08', category_id: ids.juv })).status, 403);
  assert.equal((await sub.del(`/api/plans/${ids.planA}`)).status, 403);
  assert.equal((await sub2.put(`/api/plans/${ids.planA}`, { date: '2030-01-08', category_id: ids.juv })).status, 403);
  assert.equal((await sub2.del(`/api/plans/${ids.planA}`)).status, 403);
  // "my classes" filter
  assert.ok((await sub.get('/api/plans?coach=me')).body.every((x) => x.coach_id === ids.sub));
  // duplicating to another date keeps court and time
  assert.equal((await sub.post(`/api/plans/${ids.planA}/duplicate`, { date: '2030-01-14' })).status, 403);
  const dup = await coach.post(`/api/plans/${ids.planA}/duplicate`, { date: '2030-01-14' });
  assert.equal(dup.body.court_id, ids.court1);
  assert.equal(dup.body.start_time, '17:00');
});

test('training types: academy, private lessons, fitness', async () => {
  // nothing is required besides the date: group/players can be added later
  for (const type of ['academy', 'private', 'fitness']) {
    const r = await coach.post('/api/plans', { type, date: '2030-02-01' });
    assert.equal(r.status, 200);
    await coach.del(`/api/plans/${r.body.id}`);
  }
  assert.equal((await coach.post('/api/plans', { type: 'private', date: '2030-02-01', players: [ids.sub] })).status, 400); // a coach isn't a player
  // a second player, in no group
  const p2 = (await coach.post('/api/users', { username: 'solo', name: 'Solo Player', role: 'student', password: 'secreta1', mustChange: false })).body.id;
  const solo = client(); await solo.login('solo', 'secreta1');
  const drill = (await coach.post('/api/drills', { title: 'Shadow footwork', types: ['private', 'fitness', 'bogus'], focus: 'footwork,agility', places: ['court', 'home'] })).body.id;
  const priv = await coach.post('/api/plans', { type: 'private', date: '2030-02-02', start_time: '07:00', end_time: '08:00', court_id: ids.court2, coach_id: ids.sub, players: [p2], drills: [{ drill_id: drill }] });
  assert.equal(priv.status, 200);
  assert.equal(priv.body.type, 'private');
  assert.equal(priv.body.category_id, null);
  assert.deepEqual(priv.body.players.map((x) => x.name), ['Solo Player']);
  // the named player sees the class and its drill; other players don't
  assert.equal((await solo.get(`/api/plans/${priv.body.id}`)).status, 200);
  assert.ok((await solo.get('/api/plans?from=2030-02-01&to=2030-02-28')).body.some((x) => x.id === priv.body.id));
  assert.equal((await solo.get(`/api/drills/${drill}`)).status, 200);
  assert.equal((await student.get(`/api/plans/${priv.body.id}`)).status, 404);
  assert.equal((await student.get(`/api/drills/${drill}`)).status, 200); // tagged fitness: in every member's fitness library
  // conflicts name the players when there's no group
  const clash = await coach.post('/api/plans', { type: 'academy', date: '2030-02-02', start_time: '07:30', end_time: '08:30', court_id: ids.court2, category_id: ids.juv });
  assert.equal(clash.status, 200);
  assert.match(clash.body.warning, /Solo Player/);
  await coach.del(`/api/plans/${clash.body.id}`);
  // fitness session without a court, for a group
  const fit = await coach.post('/api/plans', { type: 'fitness', date: '2030-02-02', start_time: '07:00', end_time: '08:00', location: 'Gym', category_id: ids.juv });
  assert.equal(fit.status, 200);
  assert.equal(fit.body.location, 'Gym');
  // filters
  assert.ok((await coach.get('/api/plans?type=private')).body.every((x) => x.type === 'private'));
  const d = (await coach.get(`/api/drills/${drill}`)).body;
  assert.equal(d.types, 'private,fitness');
  assert.equal(d.focus, 'footwork,agility');
  assert.ok((await coach.get('/api/drills?type=fitness&place=home')).body.some((x) => x.id === drill));
  assert.ok(!(await coach.get('/api/drills?type=academy')).body.some((x) => x.id === drill));
  assert.ok((await coach.get('/api/students')).body.some((x) => x.id === p2));
  assert.equal((await sub.get('/api/students')).status, 403);
  assert.equal((await solo.get('/api/students')).status, 403);
  // duplicating a private lesson keeps its players
  const dup = await coach.post(`/api/plans/${priv.body.id}/duplicate`, { date: '2030-02-09' });
  assert.deepEqual(dup.body.players.map((x) => x.id), [p2]);
});

test('memberships: members only see private lessons and fitness while active', async () => {
  // plans: coach only to write, staff can read
  assert.equal((await sub.post('/api/membership-plans', { name: 'X' })).status, 403);
  assert.equal((await coach.post('/api/membership-plans', { name: 'Bad', includes: ['academy'] })).status, 400);
  const plan = await coach.post('/api/membership-plans', { name: 'Fitness only', includes: ['fitness'], price: '$99 / month', months: 1 });
  assert.equal(plan.status, 200);
  assert.equal(plan.body.includes, 'fitness');
  const full = (await coach.post('/api/membership-plans', { name: 'Private + Fitness', includes: 'private,fitness', months: 3 })).body;
  assert.equal((await coach.post('/api/membership-plans', { name: 'private + fitness', includes: 'fitness' })).status, 409);
  assert.equal((await sub.get('/api/membership-plans')).status, 200);

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const m = await coach.post('/api/users', { username: 'member1', name: 'Mia Member', role: 'student', password: 'secreta1', mustChange: false,
    player_type: 'academy', membership_plan_id: full.id, membership_start: '2020-01-01', membership_end: '2099-12-31', categories: [ids.juv] });
  assert.equal(m.status, 200);
  assert.equal(m.body.player_type, 'member'); // 'academy' is ignored: player accounts are always members
  assert.deepEqual(m.body.categories, []);
  assert.equal(m.body.membership_plan, 'Private + Fitness');
  assert.equal(m.body.membership.status, 'active');
  assert.equal((await coach.post('/api/users', { username: 'm2', name: 'M2', role: 'student', password: 'secreta1', player_type: 'member', membership_start: '2030-01-02', membership_end: '2030-01-01' })).status, 400);
  const mem = client(); await mem.login('member1', 'secreta1');
  const me = (await mem.get('/api/me')).body.user;
  assert.equal(me.membership.active, true);
  assert.deepEqual(me.membership.types, ['private', 'fitness']);

  // classes: an academy class (hidden), a private lesson with them, a fitness class with them, a fitness class without them
  const aDrill = (await coach.post('/api/drills', { title: 'Academy only drill', categories: [ids.juv] })).body.id;
  const fDrill = (await coach.post('/api/drills', { title: 'Plank series', types: ['fitness'] })).body.id;
  const acad = (await coach.post('/api/plans', { type: 'academy', date: '2031-03-01', start_time: '10:00', end_time: '11:00', category_id: ids.juv, drills: [{ drill_id: aDrill }] })).body;
  const priv = (await coach.post('/api/plans', { type: 'private', date: '2031-03-01', start_time: '12:00', end_time: '13:00', players: [m.body.id] })).body;
  const fit = (await coach.post('/api/plans', { type: 'fitness', date: '2031-03-01', start_time: '14:00', end_time: '15:00', location: 'Gym', players: [m.body.id] })).body;
  const fitOther = (await coach.post('/api/plans', { type: 'fitness', date: '2031-03-01', start_time: '16:00', end_time: '17:00', location: 'Gym', category_id: ids.juv })).body;
  assert.ok(fitOther.id);
  const seen = (await mem.get('/api/plans?from=2031-03-01&to=2031-03-01')).body.map((x) => x.id).sort();
  assert.deepEqual(seen, [priv.id, fit.id].sort());
  assert.equal((await mem.get(`/api/plans/${acad.id}`)).status, 404);
  assert.equal((await mem.get(`/api/drills/${aDrill}`)).status, 404);
  assert.equal((await mem.get(`/api/drills/${fDrill}`)).status, 200); // fitness library
  assert.ok(!(await mem.get('/api/drills')).body.some((d) => d.id === aDrill));
  // even if they're added to an academy class by hand, it stays hidden
  await coach.put(`/api/plans/${acad.id}`, { ...acad, players: [m.body.id] });
  assert.equal((await mem.get(`/api/plans/${acad.id}`)).status, 404);

  // a fitness-only plan hides private lessons
  await coach.put(`/api/users/${m.body.id}`, { membership_plan_id: plan.body.id });
  assert.equal((await mem.get(`/api/plans/${priv.id}`)).status, 404);
  assert.equal((await mem.get(`/api/plans/${fit.id}`)).status, 200);

  // expired: can sign in, sees nothing
  await coach.put(`/api/users/${m.body.id}`, { membership_plan_id: full.id, membership_end: '2021-01-01' });
  assert.equal((await mem.get('/api/me')).body.user.membership.status, 'expired');
  assert.equal((await mem.get('/api/plans?from=2031-03-01&to=2031-03-01')).body.length, 0);
  assert.equal((await mem.get(`/api/drills/${fDrill}`)).status, 404);
  assert.equal((await mem.get('/api/drills')).body.length, 0);

  // renew: expired → starts today, plan months long
  const r = await coach.post(`/api/users/${m.body.id}/renew`, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.membership_start, today);
  assert.equal(r.body.membership.status, 'active');
  assert.equal((await mem.get(`/api/plans/${priv.id}`)).status, 200);
  assert.equal((await sub.post(`/api/users/${m.body.id}/renew`, {})).status, 403);

  // a member can't be switched to an academy player
  const back = await coach.put(`/api/users/${m.body.id}`, { player_type: 'academy', categories: [ids.juv] });
  assert.equal(back.body.player_type, 'member');
  assert.deepEqual(back.body.categories, []);
  assert.equal((await mem.get(`/api/plans/${acad.id}`)).status, 404);
  // deleting a plan keeps the members
  assert.equal((await coach.del(`/api/membership-plans/${plan.body.id}`)).status, 200);
});

test('coach feedback on classes', async () => {
  const plan = (await sub.get(`/api/plans/${ids.planA}`)).body;
  const drillId = plan.drills[0].drill_id;
  // a note, and a drill that couldn't be done
  assert.equal((await sub.post(`/api/plans/${ids.planA}/comments`, { body: '' })).status, 400);
  assert.equal((await sub.post(`/api/plans/${ids.planA}/comments`, { kind: 'skipped' })).status, 400); // needs the drill
  assert.equal((await sub.post(`/api/plans/${ids.planA}/comments`, { kind: 'skipped', drill_id: ids.drillComp })).status, 400); // not in the class
  const c1 = await sub.post(`/api/plans/${ids.planA}/comments`, { body: 'Court was wet, started 15 min late' });
  assert.equal(c1.status, 200);
  const c2 = await sub.post(`/api/plans/${ids.planA}/comments`, { kind: 'skipped', drill_id: drillId, body: 'Not enough balls' });
  assert.equal(c2.body.drill_title, plan.drills[0].title);
  // other coaches and members can't comment or read
  assert.equal((await sub2.post(`/api/plans/${ids.planA}/comments`, { body: 'x' })).status, 404);
  assert.equal((await student.post(`/api/plans/${ids.planA}/comments`, { body: 'x' })).status, 403);
  // the head coach sees it as unread, then reading the class marks it read
  const fb = (await coach.get('/api/feedback')).body;
  assert.equal(fb.unseen, 2);
  assert.equal(fb.items[0].plan_id, ids.planA);
  assert.equal((await coach.get('/api/plans?from=2030-01-07&to=2030-01-07')).body.find((x) => x.id === ids.planA).unseen_count, 2);
  const seen = (await coach.get(`/api/plans/${ids.planA}`)).body;
  assert.equal(seen.comments.length, 2);
  assert.equal((await coach.get('/api/feedback')).body.unseen, 0);
  assert.equal((await sub.get('/api/feedback')).status, 403);
  // the head coach can answer; coaches delete only their own
  const reply = await coach.post(`/api/plans/${ids.planA}/comments`, { body: 'OK, we repeat it Thursday' });
  assert.equal((await sub.del(`/api/comments/${reply.body.id}`)).status, 403);
  assert.equal((await sub.del(`/api/comments/${c1.body.id}`)).status, 200);
  assert.equal((await sub.get(`/api/plans/${ids.planA}`)).body.comments.length, 2);
});

test('spreadsheet import', async () => {
  const r = await coach.post('/api/drills/import', { drills: [
    { title: 'New 1', level: 'advanced', sets: '3', reps: '10', categories: 'Adults, Juniors', steps: 'a\nb' },
    { title: 'Crosscourt rally' },
    { title: '' },
  ] });
  assert.equal(r.body.created, 1);
  assert.equal(r.body.skipped, 1);
  assert.equal(r.body.errors.length, 1);
  assert.ok((await coach.get('/api/categories')).body.some((c) => c.name === 'Adults'));
  assert.equal((await sub.post('/api/drills/import', { drills: [] })).status, 403);
});

test('basic security', async () => {
  const res = await fetch(`${base}/api/drills`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'title=x' });
  assert.equal(res.status, 415);
  assert.equal((await fetch(`${base}/api/plans`)).status, 401);
  const t = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'alu', password: 'secreta1', wantToken: true }) });
  const { token } = await t.json();
  assert.equal((await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
  // deactivating a user ends their session
  await coach.put(`/api/users/${ids.student}`, { active: false });
  assert.equal((await student.get('/api/me')).status, 401);
});
