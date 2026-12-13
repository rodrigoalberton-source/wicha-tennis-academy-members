// Usuarios, categorías, canchas y configuración del club.
const express = require('express');
const { db, tx, hashPassword, getSettings, setSetting } = require('../db');
const { HttpError, wrap, str, ids, isTime, ROLES } = require('../util');
const { requireAuth, requireRole, userCategoryIds } = require('../auth');

const router = express.Router();
const coachOnly = requireRole('coach');

// ---------- Configuración del club ----------
router.get('/settings', requireAuth, wrap(() => ({
  ...getSettings(),
  courts: db.prepare('SELECT * FROM courts ORDER BY position, id').all(),
})));

router.put('/settings', coachOnly, wrap((req) => {
  const b = req.body;
  if (b.day_start !== undefined && !isTime(b.day_start)) throw new HttpError(400, 'Hora de inicio inválida (HH:MM)');
  if (b.day_end !== undefined && !isTime(b.day_end)) throw new HttpError(400, 'Hora de fin inválida (HH:MM)');
  if (b.day_start && b.day_end && b.day_start >= b.day_end) throw new HttpError(400, 'La hora de fin tiene que ser después del inicio');
  tx(() => {
    if (b.app_name !== undefined) setSetting('app_name', str(b.app_name, 60) || 'Tenis');
    if (b.club_name !== undefined) setSetting('club_name', str(b.club_name, 80));
    if (b.day_start) setSetting('day_start', b.day_start);
    if (b.day_end) setSetting('day_end', b.day_end);
    if (b.slot_minutes) setSetting('slot_minutes', [15, 30, 45, 60, 90, 120].includes(Number(b.slot_minutes)) ? Number(b.slot_minutes) : 60);
  });
  return { ok: true };
}));

// ---------- Canchas ----------
router.post('/courts', coachOnly, wrap((req) => {
  const name = str(req.body.name, 40);
  if (!name) throw new HttpError(400, 'Poné un nombre para la cancha');
  const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 AS p FROM courts').get().p;
  return { id: Number(db.prepare('INSERT INTO courts (name, position) VALUES (?,?)').run(name, pos).lastInsertRowid) };
}));
router.put('/courts/:id', coachOnly, wrap((req) => {
  const name = str(req.body.name, 40);
  if (!name) throw new HttpError(400, 'Poné un nombre para la cancha');
  db.prepare('UPDATE courts SET name = ?, active = ? WHERE id = ?').run(name, req.body.active === false ? 0 : 1, Number(req.params.id));
  return { ok: true };
}));
router.delete('/courts/:id', coachOnly, wrap((req) => {
  db.prepare('DELETE FROM courts WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// ---------- Categorías ----------
router.get('/categories', requireAuth, wrap(() =>
  db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM user_categories uc JOIN users u ON u.id = uc.user_id
      WHERE uc.category_id = c.id AND u.role = 'student') AS students
    FROM categories c ORDER BY c.name`).all()));

router.post('/categories', coachOnly, wrap((req) => {
  const name = str(req.body.name, 80);
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  if (db.prepare('SELECT 1 FROM categories WHERE name = ?').get(name)) throw new HttpError(409, 'Ya existe una categoría con ese nombre');
  return { id: Number(db.prepare('INSERT INTO categories (name, description) VALUES (?,?)').run(name, str(req.body.description, 500)).lastInsertRowid) };
}));
router.put('/categories/:id', coachOnly, wrap((req) => {
  const name = str(req.body.name, 80);
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  const id = Number(req.params.id);
  if (db.prepare('SELECT 1 FROM categories WHERE name = ? AND id != ?').get(name, id)) throw new HttpError(409, 'Ya existe una categoría con ese nombre');
  db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?').run(name, str(req.body.description, 500), id);
  return { ok: true };
}));
router.delete('/categories/:id', coachOnly, wrap((req) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// ---------- Usuarios ----------
// Lista corta de coaches/sub-coaches para asignar clases (visible para el staff)
router.get('/coaches', requireRole('coach', 'subcoach'), wrap(() =>
  db.prepare("SELECT id, name, role FROM users WHERE role IN ('coach','subcoach') AND active = 1 ORDER BY name").all()));

function readUser(id) {
  const u = db.prepare('SELECT id, username, name, role, active, created_at FROM users WHERE id = ?').get(id);
  if (u) u.categories = userCategoryIds(id);
  return u;
}
function saveUserCategories(userId, categories) {
  db.prepare('DELETE FROM user_categories WHERE user_id = ?').run(userId);
  const ins = db.prepare('INSERT OR IGNORE INTO user_categories (user_id, category_id) SELECT ?, id FROM categories WHERE id = ?');
  for (const c of ids(categories)) ins.run(userId, c);
}

router.get('/users', coachOnly, wrap(() => db.prepare('SELECT id FROM users ORDER BY role, name').all().map((r) => readUser(r.id))));

router.post('/users', coachOnly, wrap((req) => {
  const username = str(req.body.username, 60).toLowerCase();
  const name = str(req.body.name, 100);
  const { role } = req.body;
  const password = String(req.body.password || '');
  if (!/^[a-z0-9._-]{3,60}$/.test(username)) throw new HttpError(400, 'Usuario: mínimo 3 caracteres, solo letras, números, punto o guion');
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  if (!ROLES.includes(role)) throw new HttpError(400, 'Rol inválido');
  if (password.length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres');
  return tx(() => {
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'Ese usuario ya existe');
    const id = Number(db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)')
      .run(username, name, hashPassword(password), role).lastInsertRowid);
    saveUserCategories(id, req.body.categories);
    return readUser(id);
  });
}));

router.put('/users/:id', coachOnly, wrap((req) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) throw new HttpError(404, 'Usuario no encontrado');
  const name = str(req.body.name, 100) || u.name;
  const role = ROLES.includes(req.body.role) ? req.body.role : u.role;
  const active = req.body.active === undefined ? u.active : (req.body.active ? 1 : 0);
  if (id === req.user.id && (role !== 'coach' || !active)) throw new HttpError(400, 'No podés quitarte el rol de coach ni desactivarte');
  return tx(() => {
    db.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?').run(name, role, active, id);
    if (req.body.password) {
      if (String(req.body.password).length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres');
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(req.body.password)), id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    if (req.body.categories) saveUserCategories(id, req.body.categories);
    return readUser(id);
  });
}));

router.delete('/users/:id', coachOnly, wrap((req) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'No podés borrar tu propio usuario');
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return { ok: true };
}));

module.exports = router;
