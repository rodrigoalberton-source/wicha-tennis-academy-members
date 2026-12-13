// Tests de la API: `npm test`. Usan una base temporal nueva en cada corrida.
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

// Cliente mínimo que guarda la cookie de sesión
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

test('login y usuarios', async () => {
  assert.equal((await coach.login('coach', 'mal')).status, 401);
  assert.equal((await coach.login('coach', 'coach123')).status, 200);
  ids.juv = (await coach.post('/api/categories', { name: 'Juveniles' })).body.id;
  ids.comp = (await coach.post('/api/categories', { name: 'Competencia' })).body.id;
  ids.sub = (await coach.post('/api/users', { username: 'ana', name: 'Ana', role: 'subcoach', password: 'secreta1' })).body.id;
  ids.sub2 = (await coach.post('/api/users', { username: 'bruno', name: 'Bruno', role: 'subcoach', password: 'secreta1' })).body.id;
  ids.student = (await coach.post('/api/users', { username: 'alu', name: 'Alu', role: 'student', password: 'secreta1', categories: [ids.juv] })).body.id;
  assert.equal((await coach.post('/api/users', { username: 'ana', name: 'X', role: 'student', password: 'secreta1' })).status, 409);
  assert.equal((await sub.login('ana', 'secreta1')).status, 200);
  assert.equal((await sub2.login('bruno', 'secreta1')).status, 200);
  const r = await student.login('alu', 'secreta1');
  assert.deepEqual(r.body.user.categories, [ids.juv]);
});

test('permisos de administración', async () => {
  assert.equal((await student.get('/api/users')).status, 403);
  assert.equal((await sub.get('/api/users')).status, 403);
  assert.equal((await sub.put('/api/settings', { club_name: 'x' })).status, 403);
  assert.equal((await coach.put('/api/settings', { day_start: '17:00', day_end: '24:00' })).status, 200);
  const s = await student.get('/api/settings');
  assert.equal(s.body.courts.length, 6);
  ids.court1 = s.body.courts[0].id;
  ids.court2 = s.body.courts[1].id;
});

test('drills: crear, campos completos y visibilidad', async () => {
  const r = await sub.post('/api/drills', {
    title: 'Ocho cruzado', level: 'intermedio', sets: 3, reps: '20 golpes', rest_sec: 60, duration_min: 12,
    steps: 'Paso 1\nPaso 2', keys: 'Clave', videos: 'https://www.instagram.com/reel/ABC123/', categories: [ids.juv],
  });
  assert.equal(r.status, 200);
  ids.drillJuv = r.body.id;
  ids.drillComp = (await coach.post('/api/drills', { title: 'Punto de 3 golpes', categories: [ids.comp] })).body.id;
  const d = (await student.get(`/api/drills/${ids.drillJuv}`)).body;
  assert.equal(d.sets, 3);
  assert.equal(d.reps, '20 golpes');
  assert.equal((await student.get(`/api/drills/${ids.drillComp}`)).status, 404);
  assert.deepEqual((await student.get('/api/drills')).body.map((x) => x.title), ['Ocho cruzado']);
  assert.equal((await student.post('/api/drills', { title: 'x' })).status, 403);
  assert.equal((await sub.del(`/api/drills/${ids.drillComp}`)).status, 403);
  assert.equal((await coach.post('/api/drills', { title: 'x', videos: 'no-es-un-link' })).status, 400);
});

test('fotos: solo imágenes válidas', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const up = await sub.post('/api/uploads', { data: `data:image/png;base64,${png}` });
  assert.equal(up.status, 200);
  assert.equal((await sub.post('/api/uploads', { data: `data:image/png;base64,${Buffer.from('hola').toString('base64')}` })).status, 400);
  const d = (await sub.get(`/api/drills/${ids.drillJuv}`)).body;
  assert.equal((await sub.put(`/api/drills/${ids.drillJuv}`, { ...d, images: [{ filename: up.body.filename, caption: 'Diagrama' }] })).status, 200);
  assert.equal((await student.get(`/api/drills/${ids.drillJuv}`)).body.images[0].caption, 'Diagrama');
  const res = await fetch(`${base}/media/${up.body.filename}`);
  assert.equal(res.status, 401); // sin sesión no se ven las fotos
});

test('clases: canchas, horarios y superposiciones', async () => {
  const base = { date: '2030-01-07', category_id: ids.juv, drills: [{ drill_id: ids.drillJuv, minutes: 10, sets: 2 }] };
  const a = await sub.post('/api/plans', { ...base, start_time: '17:00', end_time: '18:00', court_id: ids.court1, coach_id: ids.sub });
  assert.equal(a.status, 200);
  ids.planA = a.body.id;
  // misma cancha, horario superpuesto → conflicto
  const c1 = await coach.post('/api/plans', { ...base, start_time: '17:30', end_time: '18:30', court_id: ids.court1, coach_id: ids.sub2 });
  assert.equal(c1.status, 409);
  assert.match(c1.body.error, /ocupada/);
  // mismo coach en otra cancha al mismo tiempo → conflicto
  assert.equal((await coach.post('/api/plans', { ...base, start_time: '17:00', end_time: '18:00', court_id: ids.court2, coach_id: ids.sub })).status, 409);
  // pegado (18:00) → OK
  assert.equal((await coach.post('/api/plans', { ...base, start_time: '18:00', end_time: '19:00', court_id: ids.court1, coach_id: ids.sub2 })).status, 200);
  assert.equal((await coach.post('/api/plans', { ...base, start_time: '19:00', end_time: '18:00' })).status, 400);
});

test('clases: quién ve y quién edita', async () => {
  const p = (await student.get(`/api/plans/${ids.planA}`)).body;
  assert.equal(p.court_name, 'Cancha 1');
  assert.equal(p.drills[0].sets, 2);
  const comp = await coach.post('/api/plans', { date: '2030-01-07', category_id: ids.comp, drills: [] });
  assert.equal((await student.get(`/api/plans/${comp.body.id}`)).status, 404);
  assert.ok((await student.get('/api/plans?from=2030-01-01&to=2030-01-31')).body.every((x) => x.category_id === ids.juv));
  // otro sub-coach no puede editar una clase ajena
  assert.equal((await sub2.put(`/api/plans/${ids.planA}`, { date: '2030-01-08', category_id: ids.juv })).status, 403);
  assert.equal((await sub2.del(`/api/plans/${ids.planA}`)).status, 403);
  // filtro "mis clases"
  assert.ok((await sub.get('/api/plans?coach=me')).body.every((x) => x.coach_id === ids.sub));
  // duplicar a otra fecha mantiene cancha y horario
  const dup = await sub.post(`/api/plans/${ids.planA}/duplicate`, { date: '2030-01-14' });
  assert.equal(dup.body.court_id, ids.court1);
  assert.equal(dup.body.start_time, '17:00');
});

test('importación desde planilla', async () => {
  const r = await coach.post('/api/drills/import', { drills: [
    { title: 'Nuevo 1', level: 'Avanzado', sets: '3', reps: '10', categories: 'Adultos, Juveniles', steps: 'a\nb' },
    { title: 'Ocho cruzado' },
    { title: '' },
  ] });
  assert.equal(r.body.created, 1);
  assert.equal(r.body.skipped, 1);
  assert.equal(r.body.errors.length, 1);
  assert.ok((await coach.get('/api/categories')).body.some((c) => c.name === 'Adultos'));
  assert.equal((await sub.post('/api/drills/import', { drills: [] })).status, 403);
});

test('seguridad básica', async () => {
  const res = await fetch(`${base}/api/drills`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'title=x' });
  assert.equal(res.status, 415);
  assert.equal((await fetch(`${base}/api/plans`)).status, 401);
  const t = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'alu', password: 'secreta1', wantToken: true }) });
  const { token } = await t.json();
  assert.equal((await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
  // desactivar usuario corta su sesión
  await coach.put(`/api/users/${ids.student}`, { active: false });
  assert.equal((await student.get('/api/me')).status, 401);
});
