// Users, groups (categories), courts and club settings.
const express = require('express');
const crypto = require('node:crypto');
const { db, tx, hashPassword, getSettings, setSetting } = require('../db');
const { HttpError, wrap, str, ids, intOrNull, isDate, isTime, ROLES, TYPES, PLAYER_TYPES, pickList, todayISO } = require('../util');
const { memberAccess } = require('../access');
const { requireAuth, requireRole, userCategoryIds } = require('../auth');

const router = express.Router();
const coachOnly = requireRole('coach');

// ---------- Club settings ----------
router.get('/settings', requireAuth, wrap(() => ({
  ...getSettings(),
  courts: db.prepare('SELECT * FROM courts ORDER BY position, id').all(),
})));

router.put('/settings', coachOnly, wrap((req) => {
  const b = req.body;
  if (b.day_start !== undefined && !isTime(b.day_start)) throw new HttpError(400, 'Invalid start time (HH:MM)');
  if (b.day_end !== undefined && !isTime(b.day_end)) throw new HttpError(400, 'Invalid end time (HH:MM)');
  if (b.day_start && b.day_end && b.day_start >= b.day_end) throw new HttpError(400, 'End time must be after start time');
  tx(() => {
    if (b.app_name !== undefined) setSetting('app_name', str(b.app_name, 60) || 'Tennis');
    if (b.club_name !== undefined) setSetting('club_name', str(b.club_name, 80));
    if (b.day_start) setSetting('day_start', b.day_start);
    if (b.day_end) setSetting('day_end', b.day_end);
    if (b.slot_minutes) setSetting('slot_minutes', [15, 30, 45, 60, 90, 120].includes(Number(b.slot_minutes)) ? Number(b.slot_minutes) : 60);
  });
  return { ok: true };
}));

// ---------- Courts ----------
router.post('/courts', coachOnly, wrap((req) => {
  const name = str(req.body.name, 40);
  if (!name) throw new HttpError(400, 'Please enter a court name');
  const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 AS p FROM courts').get().p;
  return { id: Number(db.prepare('INSERT INTO courts (name, position) VALUES (?,?)').run(name, pos).lastInsertRowid) };
}));
router.put('/courts/:id', coachOnly, wrap((req) => {
  const name = str(req.body.name, 40);
  if (!name) throw new HttpError(400, 'Please enter a court name');
  db.prepare('UPDATE courts SET name = ?, active = ? WHERE id = ?').run(name, req.body.active === false ? 0 : 1, Number(req.params.id));
  return { ok: true };
}));
router.delete('/courts/:id', coachOnly, wrap((req) => {
  db.prepare('DELETE FROM courts WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// ---------- Groups (categories) ----------
router.get('/categories', requireAuth, wrap(() =>
  db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM user_categories uc JOIN users u ON u.id = uc.user_id
      WHERE uc.category_id = c.id AND u.role = 'student') AS students
    FROM categories c ORDER BY c.name`).all()));

router.post('/categories', coachOnly, wrap((req) => {
  const name = str(req.body.name, 80);
  if (!name) throw new HttpError(400, 'Name is required');
  if (db.prepare('SELECT 1 FROM categories WHERE name = ?').get(name)) throw new HttpError(409, 'A group with that name already exists');
  return { id: Number(db.prepare('INSERT INTO categories (name, description) VALUES (?,?)').run(name, str(req.body.description, 500)).lastInsertRowid) };
}));
router.put('/categories/:id', coachOnly, wrap((req) => {
  const name = str(req.body.name, 80);
  if (!name) throw new HttpError(400, 'Name is required');
  const id = Number(req.params.id);
  if (db.prepare('SELECT 1 FROM categories WHERE name = ? AND id != ?').get(name, id)) throw new HttpError(409, 'A group with that name already exists');
  db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?').run(name, str(req.body.description, 500), id);
  return { ok: true };
}));
router.delete('/categories/:id', coachOnly, wrap((req) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// ---------- Users ----------
// Short list of coaches to assign classes to (visible to staff)
router.get('/coaches', requireRole('coach', 'subcoach'), wrap(() =>
  db.prepare("SELECT id, name, role FROM users WHERE role IN ('coach','subcoach') AND active = 1 ORDER BY name").all()));

const USER_COLS = `u.id, u.username, u.name, u.role, u.active, u.phone, u.email, u.notes, u.must_change_password, u.last_login_at, u.created_at,
  u.player_type, u.membership_plan_id, u.membership_start, u.membership_end, mp.name AS membership_plan`;
function readUser(id) {
  const u = db.prepare(`SELECT ${USER_COLS} FROM users u LEFT JOIN membership_plans mp ON mp.id = u.membership_plan_id WHERE u.id = ?`).get(id);
  if (u) {
    u.categories = userCategoryIds(id);
    if (u.role === 'student' && u.player_type === 'member') u.membership = memberAccess(id);
  }
  return u;
}
// Player type + membership fields (players only). Returns the columns to store.
function memberFields(body, current = {}) {
  const role = body.role || current.role;
  if (role !== 'student') return { player_type: 'academy', membership_plan_id: null, membership_start: null, membership_end: null };
  const pick = (k) => (body[k] === undefined ? current[k] ?? null : body[k] || null);
  const v = {
    player_type: PLAYER_TYPES.includes(body.player_type) ? body.player_type : (current.player_type || 'academy'),
    membership_plan_id: pick('membership_plan_id') ? Number(pick('membership_plan_id')) : null,
    membership_start: pick('membership_start'),
    membership_end: pick('membership_end'),
  };
  if (v.player_type !== 'member') return { ...v, membership_plan_id: null, membership_start: null, membership_end: null };
  if (v.membership_plan_id && !db.prepare('SELECT 1 FROM membership_plans WHERE id = ?').get(v.membership_plan_id)) throw new HttpError(400, 'Invalid membership plan');
  for (const k of ['membership_start', 'membership_end']) if (v[k] && !isDate(v[k])) throw new HttpError(400, 'Please pick valid membership dates');
  if (v.membership_start && v.membership_end && v.membership_end < v.membership_start) throw new HttpError(400, 'The membership must end after it starts');
  return v;
}
function saveUserCategories(userId, categories) {
  db.prepare('DELETE FROM user_categories WHERE user_id = ?').run(userId);
  const ins = db.prepare('INSERT OR IGNORE INTO user_categories (user_id, category_id) SELECT ?, id FROM categories WHERE id = ?');
  for (const c of ids(categories)) ins.run(userId, c);
}
const USERNAME_RE = /^[a-z0-9._-]{3,60}$/;
const USERNAME_MSG = 'Username: at least 3 characters, only letters, numbers, dot, dash or underscore';
// Contact fields shared by the head coach's form and "My profile".
function contactFields(body, current = {}) {
  const pick = (k, max) => (body[k] === undefined ? (current[k] || '') : str(body[k], max));
  const email = pick('email', 120).toLowerCase();
  const phone = pick('phone', 40);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'That email doesn’t look right');
  if (phone && !/^[0-9+()\-.\s]{7,40}$/.test(phone)) throw new HttpError(400, 'That phone number doesn’t look right');
  return { email, phone };
}
// Readable temporary password, e.g. "court-4827-kp".
function tempPassword() {
  const words = ['ace', 'court', 'serve', 'volley', 'rally', 'smash', 'lob', 'spin', 'net', 'deuce', 'clay', 'match'];
  const r = crypto.randomBytes(6);
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  return `${words[r[0] % words.length]}-${1000 + (r.readUInt16BE(1) % 9000)}-${letters[r[3] % 23]}${letters[r[4] % 23]}`;
}

router.get('/users', coachOnly, wrap(() => db.prepare('SELECT id FROM users ORDER BY role, name').all().map((r) => readUser(r.id))));

// ---------- Membership plans ----------
function planValues(b) {
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'Plan name is required');
  const includes = pickList(b.includes, TYPES.filter((t) => t !== 'academy'));
  if (!includes) throw new HttpError(400, 'Pick what the plan includes (private lessons and/or fitness)');
  return { name, includes, price: str(b.price, 60), months: intOrNull(b.months, 120), description: str(b.description, 500), active: b.active === false ? 0 : 1 };
}
const PLAN_COLS = ['name', 'includes', 'price', 'months', 'description', 'active'];
router.get('/membership-plans', requireRole('coach', 'subcoach'), wrap(() => db.prepare(`SELECT mp.*,
    (SELECT COUNT(*) FROM users u WHERE u.membership_plan_id = mp.id AND u.player_type = 'member') AS members
  FROM membership_plans mp ORDER BY mp.active DESC, mp.name`).all()));
router.post('/membership-plans', coachOnly, wrap((req) => {
  const v = planValues(req.body);
  if (db.prepare('SELECT 1 FROM membership_plans WHERE name = ?').get(v.name)) throw new HttpError(409, 'A plan with that name already exists');
  const id = Number(db.prepare(`INSERT INTO membership_plans (${PLAN_COLS.join(',')}) VALUES (${PLAN_COLS.map(() => '?').join(',')})`)
    .run(...PLAN_COLS.map((c) => v[c])).lastInsertRowid);
  return db.prepare('SELECT * FROM membership_plans WHERE id = ?').get(id);
}));
router.put('/membership-plans/:id', coachOnly, wrap((req) => {
  const id = Number(req.params.id);
  const v = planValues(req.body);
  if (db.prepare('SELECT 1 FROM membership_plans WHERE name = ? AND id != ?').get(v.name, id)) throw new HttpError(409, 'A plan with that name already exists');
  const r = db.prepare(`UPDATE membership_plans SET ${PLAN_COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...PLAN_COLS.map((c) => v[c]), id);
  if (!r.changes) throw new HttpError(404, 'Plan not found');
  return db.prepare('SELECT * FROM membership_plans WHERE id = ?').get(id);
}));
router.delete('/membership-plans/:id', coachOnly, wrap((req) => {
  db.prepare('DELETE FROM membership_plans WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// Renew: extend the membership by the plan's months (or `months`), from its end date or from today if expired.
router.post('/users/:id/renew', coachOnly, wrap((req) => {
  const id = Number(req.params.id);
  const u = db.prepare(`SELECT u.*, mp.months AS plan_months FROM users u LEFT JOIN membership_plans mp ON mp.id = u.membership_plan_id
    WHERE u.id = ? AND u.role = 'student' AND u.player_type = 'member'`).get(id);
  if (!u) throw new HttpError(404, 'Member not found');
  const months = intOrNull(req.body.months, 120) || u.plan_months || 1;
  const t = todayISO();
  const from = u.membership_end && u.membership_end >= t ? u.membership_end : t;
  const d = new Date(`${from}T12:00:00Z`);
  if (u.membership_end && u.membership_end >= t) d.setUTCDate(d.getUTCDate() + 1); // start the day after the current end
  const start = d.toISOString().slice(0, 10);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(d.getUTCDate() - 1);
  db.prepare('UPDATE users SET membership_start = COALESCE(?, membership_start), membership_end = ? WHERE id = ?')
    .run(u.membership_end && u.membership_end >= t ? null : start, d.toISOString().slice(0, 10), id);
  return readUser(id);
}));

router.post('/users', coachOnly, wrap((req) => {
  const username = str(req.body.username, 60).toLowerCase();
  const name = str(req.body.name, 100);
  const { role } = req.body;
  const password = String(req.body.password || '');
  if (!USERNAME_RE.test(username)) throw new HttpError(400, USERNAME_MSG);
  if (!name) throw new HttpError(400, 'Name is required');
  if (!ROLES.includes(role)) throw new HttpError(400, 'Invalid role');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  const { email, phone } = contactFields(req.body);
  const m = memberFields(req.body);
  return tx(() => {
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'That username is already taken');
    const id = Number(db.prepare(`INSERT INTO users (username, name, password_hash, role, phone, email, notes, must_change_password,
        player_type, membership_plan_id, membership_start, membership_end)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(username, name, hashPassword(password), role, phone, email, str(req.body.notes, 2000),
      req.body.mustChange === false ? 0 : 1, m.player_type, m.membership_plan_id, m.membership_start, m.membership_end).lastInsertRowid);
    saveUserCategories(id, req.body.categories);
    return readUser(id);
  });
}));

router.put('/users/:id', coachOnly, wrap((req) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) throw new HttpError(404, 'User not found');
  const name = str(req.body.name, 100) || u.name;
  const role = ROLES.includes(req.body.role) ? req.body.role : u.role;
  const active = req.body.active === undefined ? u.active : (req.body.active ? 1 : 0);
  const username = req.body.username === undefined ? u.username : str(req.body.username, 60).toLowerCase();
  if (!USERNAME_RE.test(username)) throw new HttpError(400, USERNAME_MSG);
  if (id === req.user.id && (role !== 'coach' || !active)) throw new HttpError(400, 'You can’t remove your own head coach role or deactivate yourself');
  const { email, phone } = contactFields(req.body, u);
  const notes = req.body.notes === undefined ? u.notes : str(req.body.notes, 2000);
  const m = memberFields({ ...req.body, role }, u);
  return tx(() => {
    if (username !== u.username && db.prepare('SELECT 1 FROM users WHERE username = ? AND id != ?').get(username, id)) {
      throw new HttpError(409, 'That username is already taken');
    }
    db.prepare(`UPDATE users SET name = ?, username = ?, role = ?, active = ?, phone = ?, email = ?, notes = ?,
        player_type = ?, membership_plan_id = ?, membership_start = ?, membership_end = ? WHERE id = ?`)
      .run(name, username, role, active, phone, email, notes, m.player_type, m.membership_plan_id, m.membership_start, m.membership_end, id);
    if (req.body.password) {
      if (String(req.body.password).length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?')
        .run(hashPassword(String(req.body.password)), id === req.user.id || req.body.mustChange === false ? 0 : 1, id);
      if (id !== req.user.id) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    if (req.body.categories) saveUserCategories(id, req.body.categories);
    return readUser(id);
  });
}));

// Forgotten password: the head coach generates a temporary one, shown once, and the user must change it after signing in.
router.post('/users/:id/reset-password', coachOnly, wrap((req) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!u) throw new HttpError(404, 'User not found');
  if (id === req.user.id) throw new HttpError(400, 'Change your own password from Profile');
  const password = tempPassword();
  tx(() => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(hashPassword(password), id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  });
  return { password, user: readUser(id) };
}));

router.delete('/users/:id', coachOnly, wrap((req) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'You can’t delete your own account');
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return { ok: true };
}));

// "My profile": anyone can update their own name and contact details.
router.put('/me', requireAuth, wrap((req) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const name = str(req.body.name, 100) || u.name;
  const { email, phone } = contactFields(req.body, u);
  db.prepare('UPDATE users SET name = ?, phone = ?, email = ? WHERE id = ?').run(name, phone, email, u.id);
  return { user: { id: u.id, username: u.username, name, role: u.role, phone, email } };
}));

module.exports = router;
