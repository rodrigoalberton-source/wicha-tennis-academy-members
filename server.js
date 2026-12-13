const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { db, hashPassword, verifyPassword, tx, ensureAdmin } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const SESSION_DAYS = 30;
const COOKIE = 'td_session';
const SECURE_COOKIE = process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));

// Cabeceras de seguridad básicas
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  // Si querés poder meter la app dentro de un <iframe> en su web, poné el dominio en FRAME_ANCESTORS
  res.set('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: https:; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com; " +
    `style-src 'self'; script-src 'self'; frame-ancestors 'self' ${process.env.FRAME_ANCESTORS || ''}`.trim());
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// ---------- Helpers ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const wrap = (fn) => (req, res, next) => {
  try { const r = fn(req, res, next); if (r !== undefined) res.json(r); } catch (e) { next(e); }
};
const str = (v, max = 5000) => (v == null ? '' : String(v).trim().slice(0, max));
const intOrNull = (v) => {
  if (v === '' || v == null) return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const ids = (arr) => (Array.isArray(arr) ? [...new Set(arr.map(Number).filter(Number.isInteger))] : []);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const ROLES = ['coach', 'subcoach', 'student'];
const LEVELS = ['todos', 'principiante', 'intermedio', 'avanzado', 'competencia'];

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter(([k]) => k)
    .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

// ---------- Sesiones ----------
function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, userId, expires);
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: SECURE_COOKIE, maxAge: SESSION_DAYS * 864e5, path: '/',
  });
  return token;
}

// Autenticación: cookie (web) o header "Authorization: Bearer <token>" (futura app móvil)
app.use('/api', (req, res, next) => {
  const auth = req.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : parseCookies(req.headers.cookie)[COOKIE];
  req.user = null;
  if (token) {
    const row = db.prepare(`SELECT u.id, u.username, u.name, u.role, u.active, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
    if (row && row.expires_at > Date.now() && row.active) {
      req.user = { id: row.id, username: row.username, name: row.name, role: row.role };
      req.token = token;
    }
  }
  // Protección CSRF: las escrituras deben ser JSON (un formulario de otro sitio no puede enviarlo con cookies)
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Se esperaba JSON' });
  }
  next();
});

const requireAuth = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'Iniciá sesión')));
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(new HttpError(401, 'Iniciá sesión'));
  if (!roles.includes(req.user.role)) return next(new HttpError(403, 'No tenés permiso para esto'));
  next();
};
const STAFF = ['coach', 'subcoach'];
const isStaff = (u) => STAFF.includes(u.role);

function userCategoryIds(userId) {
  return db.prepare('SELECT category_id FROM user_categories WHERE user_id = ?').all(userId).map((r) => r.category_id);
}

// ---------- Login ----------
const loginAttempts = new Map(); // ip -> {count, until}
app.post('/api/login', wrap((req, res) => {
  const ip = req.ip;
  const a = loginAttempts.get(ip);
  if (a && a.count >= 8 && a.until > Date.now()) throw new HttpError(429, 'Demasiados intentos. Probá en unos minutos.');

  const username = str(req.body.username, 100);
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !user.active || !verifyPassword(password, user.password_hash)) {
    const cur = a && a.until > Date.now() ? a : { count: 0 };
    loginAttempts.set(ip, { count: cur.count + 1, until: Date.now() + 10 * 60e3 });
    throw new HttpError(401, 'Usuario o contraseña incorrectos');
  }
  loginAttempts.delete(ip);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const token = createSession(res, user.id);
  const body = { user: { id: user.id, username: user.username, name: user.name, role: user.role, categories: userCategoryIds(user.id) } };
  if (req.body.wantToken) body.token = token; // para la app móvil
  return body;
}));

app.post('/api/logout', wrap((req, res) => {
  if (req.token) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  res.clearCookie(COOKIE, { path: '/' });
  return { ok: true };
}));

app.get('/api/me', requireAuth, wrap((req) => ({
  user: { ...req.user, categories: userCategoryIds(req.user.id) },
})));

app.post('/api/me/password', requireAuth, wrap((req) => {
  const { current, next: nueva } = req.body;
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(current || ''), row.password_hash)) throw new HttpError(400, 'La contraseña actual no es correcta');
  if (String(nueva || '').length < 6) throw new HttpError(400, 'La nueva contraseña debe tener al menos 6 caracteres');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(nueva)), req.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, req.token);
  return { ok: true };
}));

// ---------- Categorías ----------
app.get('/api/categories', requireAuth, wrap(() =>
  db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM user_categories uc JOIN users u ON u.id = uc.user_id
      WHERE uc.category_id = c.id AND u.role = 'student') AS students
    FROM categories c ORDER BY c.name`).all()));

app.post('/api/categories', requireRole('coach'), wrap((req) => {
  const name = str(req.body.name, 80);
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  try {
    const r = db.prepare('INSERT INTO categories (name, description) VALUES (?,?)').run(name, str(req.body.description, 500));
    return { id: Number(r.lastInsertRowid) };
  } catch { throw new HttpError(409, 'Ya existe una categoría con ese nombre'); }
}));

app.put('/api/categories/:id', requireRole('coach'), wrap((req) => {
  const name = str(req.body.name, 80);
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  try {
    db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?').run(name, str(req.body.description, 500), Number(req.params.id));
  } catch { throw new HttpError(409, 'Ya existe una categoría con ese nombre'); }
  return { ok: true };
}));

app.delete('/api/categories/:id', requireRole('coach'), wrap((req) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// ---------- Usuarios (solo el coach principal) ----------
function readUser(id) {
  const u = db.prepare('SELECT id, username, name, role, active, created_at FROM users WHERE id = ?').get(id);
  if (u) u.categories = userCategoryIds(id);
  return u;
}

app.get('/api/users', requireRole('coach'), wrap(() =>
  db.prepare('SELECT id FROM users ORDER BY role, name').all().map((r) => readUser(r.id))));

function saveUserCategories(userId, categories) {
  db.prepare('DELETE FROM user_categories WHERE user_id = ?').run(userId);
  const ins = db.prepare('INSERT OR IGNORE INTO user_categories (user_id, category_id) SELECT ?, id FROM categories WHERE id = ?');
  for (const c of ids(categories)) ins.run(userId, c);
}

app.post('/api/users', requireRole('coach'), wrap((req) => {
  const username = str(req.body.username, 60).toLowerCase();
  const name = str(req.body.name, 100);
  const role = req.body.role;
  const password = String(req.body.password || '');
  if (!/^[a-z0-9._-]{3,60}$/.test(username)) throw new HttpError(400, 'Usuario: mínimo 3 caracteres, solo letras, números, punto, guion');
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  if (!ROLES.includes(role)) throw new HttpError(400, 'Rol inválido');
  if (password.length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres');
  return tx(() => {
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'Ese usuario ya existe');
    const r = db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)')
      .run(username, name, hashPassword(password), role);
    const id = Number(r.lastInsertRowid);
    saveUserCategories(id, req.body.categories);
    return readUser(id);
  });
}));

app.put('/api/users/:id', requireRole('coach'), wrap((req) => {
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

app.delete('/api/users/:id', requireRole('coach'), wrap((req) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'No podés borrar tu propio usuario');
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return { ok: true };
}));

// ---------- Drills ----------
function drillCategoryIds(drillId) {
  return db.prepare('SELECT category_id FROM drill_categories WHERE drill_id = ?').all(drillId).map((r) => r.category_id);
}

// ¿Puede este alumno ver este drill? (está en sus categorías o en un plan de sus categorías)
function studentCanSeeDrill(userId, drillId) {
  return !!db.prepare(`SELECT 1 FROM drill_categories dc JOIN user_categories uc ON uc.category_id = dc.category_id
      WHERE dc.drill_id = ? AND uc.user_id = ?
    UNION SELECT 1 FROM plan_drills pd JOIN plans p ON p.id = pd.plan_id
      JOIN user_categories uc ON uc.category_id = p.category_id WHERE pd.drill_id = ? AND uc.user_id = ?`)
    .get(drillId, userId, drillId, userId);
}

app.get('/api/drills', requireAuth, wrap((req) => {
  const where = [];
  const params = [];
  const q = str(req.query.q, 100);
  if (q) {
    where.push('(d.title LIKE ? OR d.description LIKE ? OR d.objective LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (req.query.category) {
    where.push('d.id IN (SELECT drill_id FROM drill_categories WHERE category_id = ?)');
    params.push(Number(req.query.category));
  }
  if (LEVELS.includes(req.query.level)) { where.push('d.level = ?'); params.push(req.query.level); }
  if (!isStaff(req.user)) {
    where.push('d.id IN (SELECT dc.drill_id FROM drill_categories dc JOIN user_categories uc ON uc.category_id = dc.category_id WHERE uc.user_id = ?)');
    params.push(req.user.id);
  }
  const rows = db.prepare(`SELECT d.id, d.title, d.objective, d.level, d.duration_min, d.players, d.video_url
    FROM drills d ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.title COLLATE NOCASE`).all(...params);
  for (const r of rows) r.categories = drillCategoryIds(r.id);
  return rows;
}));

app.get('/api/drills/:id', requireAuth, wrap((req) => {
  const id = Number(req.params.id);
  const d = db.prepare('SELECT * FROM drills WHERE id = ?').get(id);
  if (!d || (!isStaff(req.user) && !studentCanSeeDrill(req.user.id, id))) throw new HttpError(404, 'Drill no encontrado');
  d.categories = drillCategoryIds(id);
  return d;
}));

function drillFields(body) {
  const title = str(body.title, 150);
  if (!title) throw new HttpError(400, 'El nombre del drill es obligatorio');
  const video = str(body.video_url, 500);
  if (video && !/^https?:\/\//i.test(video)) throw new HttpError(400, 'El link del video debe empezar con http:// o https://');
  return [title, str(body.description), str(body.objective, 500),
    LEVELS.includes(body.level) ? body.level : 'todos', intOrNull(body.duration_min),
    str(body.players, 100), str(body.materials, 500), video];
}
function saveDrillCategories(drillId, categories) {
  db.prepare('DELETE FROM drill_categories WHERE drill_id = ?').run(drillId);
  const ins = db.prepare('INSERT OR IGNORE INTO drill_categories (drill_id, category_id) SELECT ?, id FROM categories WHERE id = ?');
  for (const c of ids(categories)) ins.run(drillId, c);
}

app.post('/api/drills', requireRole(...STAFF), wrap((req) => tx(() => {
  const r = db.prepare(`INSERT INTO drills (title, description, objective, level, duration_min, players, materials, video_url, created_by)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(...drillFields(req.body), req.user.id);
  const id = Number(r.lastInsertRowid);
  saveDrillCategories(id, req.body.categories);
  return { id };
})));

app.put('/api/drills/:id', requireRole(...STAFF), wrap((req) => tx(() => {
  const id = Number(req.params.id);
  const r = db.prepare(`UPDATE drills SET title=?, description=?, objective=?, level=?, duration_min=?, players=?, materials=?, video_url=?,
    updated_at = datetime('now') WHERE id = ?`).run(...drillFields(req.body), id);
  if (!r.changes) throw new HttpError(404, 'Drill no encontrado');
  saveDrillCategories(id, req.body.categories);
  return { id };
})));

app.delete('/api/drills/:id', requireRole('coach'), wrap((req) => {
  db.prepare('DELETE FROM drills WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// ---------- Planes de práctica (qué drills, qué día, qué categoría) ----------
function readPlan(id) {
  const p = db.prepare(`SELECT p.*, c.name AS category_name, u.name AS created_by_name
    FROM plans p JOIN categories c ON c.id = p.category_id LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?`).get(id);
  if (!p) return null;
  p.drills = db.prepare(`SELECT pd.drill_id, pd.minutes, pd.notes, d.title, d.objective, d.level, d.duration_min
    FROM plan_drills pd JOIN drills d ON d.id = pd.drill_id WHERE pd.plan_id = ? ORDER BY pd.position`).all(id);
  return p;
}

app.get('/api/plans', requireAuth, wrap((req) => {
  const where = [];
  const params = [];
  if (isDate(req.query.from)) { where.push('p.date >= ?'); params.push(req.query.from); }
  if (isDate(req.query.to)) { where.push('p.date <= ?'); params.push(req.query.to); }
  if (req.query.category) { where.push('p.category_id = ?'); params.push(Number(req.query.category)); }
  if (!isStaff(req.user)) {
    where.push('p.category_id IN (SELECT category_id FROM user_categories WHERE user_id = ?)');
    params.push(req.user.id);
  }
  return db.prepare(`SELECT p.id, p.date, p.title, p.category_id, c.name AS category_name,
      (SELECT COUNT(*) FROM plan_drills WHERE plan_id = p.id) AS drill_count,
      (SELECT COALESCE(SUM(COALESCE(pd.minutes, d.duration_min, 0)),0) FROM plan_drills pd JOIN drills d ON d.id = pd.drill_id WHERE pd.plan_id = p.id) AS total_min
    FROM plans p JOIN categories c ON c.id = p.category_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.date, c.name`).all(...params);
}));

app.get('/api/plans/:id', requireAuth, wrap((req) => {
  const p = readPlan(Number(req.params.id));
  if (!p || (!isStaff(req.user) && !userCategoryIds(req.user.id).includes(p.category_id))) throw new HttpError(404, 'Plan no encontrado');
  return p;
}));

function savePlan(req, id) {
  const { date } = req.body;
  const categoryId = Number(req.body.category_id);
  if (!isDate(date)) throw new HttpError(400, 'Elegí una fecha válida');
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(categoryId)) throw new HttpError(400, 'Elegí una categoría');
  const drills = Array.isArray(req.body.drills) ? req.body.drills.slice(0, 50) : [];
  return tx(() => {
    if (id) {
      const r = db.prepare('UPDATE plans SET date=?, title=?, notes=?, category_id=? WHERE id=?')
        .run(date, str(req.body.title, 150), str(req.body.notes), categoryId, id);
      if (!r.changes) throw new HttpError(404, 'Plan no encontrado');
      db.prepare('DELETE FROM plan_drills WHERE plan_id = ?').run(id);
    } else {
      id = Number(db.prepare('INSERT INTO plans (date, title, notes, category_id, created_by) VALUES (?,?,?,?,?)')
        .run(date, str(req.body.title, 150), str(req.body.notes), categoryId, req.user.id).lastInsertRowid);
    }
    const ins = db.prepare('INSERT INTO plan_drills (plan_id, drill_id, position, minutes, notes) VALUES (?,?,?,?,?)');
    drills.forEach((d, i) => {
      const drillId = Number(d.drill_id);
      if (!db.prepare('SELECT 1 FROM drills WHERE id = ?').get(drillId)) throw new HttpError(400, 'Hay un drill que ya no existe');
      ins.run(id, drillId, i, intOrNull(d.minutes), str(d.notes, 1000));
    });
    return readPlan(id);
  });
}

app.post('/api/plans', requireRole(...STAFF), wrap((req) => savePlan(req, null)));
app.put('/api/plans/:id', requireRole(...STAFF), wrap((req) => savePlan(req, Number(req.params.id))));

app.post('/api/plans/:id/duplicate', requireRole(...STAFF), wrap((req) => {
  const p = readPlan(Number(req.params.id));
  if (!p) throw new HttpError(404, 'Plan no encontrado');
  req.body = {
    date: req.body.date, category_id: req.body.category_id || p.category_id, title: p.title, notes: p.notes,
    drills: p.drills.map((d) => ({ drill_id: d.drill_id, minutes: d.minutes, notes: d.notes })),
  };
  return savePlan(req, null);
}));

app.delete('/api/plans/:id', requireRole(...STAFF), wrap((req) => {
  db.prepare('DELETE FROM plans WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
}));

// ---------- Errores ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((err, req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  if (!(err instanceof HttpError)) console.error(err);
  res.status(err.status || 500).json({ error: err instanceof HttpError ? err.message : 'Error del servidor' });
});

// Cualquier otra ruta: la app de una sola página
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const admin = ensureAdmin();
app.listen(PORT, () => {
  console.log(`Tenis Drills corriendo en http://localhost:${PORT}`);
  if (admin) {
    console.log('\n=== PRIMER ARRANQUE: usuario coach creado ===');
    console.log(`  usuario:    ${admin.username}`);
    console.log(`  contraseña: ${admin.password}`);
    console.log('  (cambiala desde "Mi perfil" después de entrar)\n');
  }
});
