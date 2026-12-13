// Sessions, login and permission checks.
const crypto = require('node:crypto');
const express = require('express');
const { db, hashPassword, verifyPassword } = require('./db');
const { HttpError, wrap, str, STAFF } = require('./util');

const COOKIE = 'td_session';
const SESSION_DAYS = 60;
const SECURE_COOKIE = process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production';

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter(([k]) => k)
    .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

function userCategoryIds(userId) {
  return db.prepare('SELECT category_id FROM user_categories WHERE user_id = ?').all(userId).map((r) => r.category_id);
}

// Reads the session from the cookie (web) or "Authorization: Bearer <token>" (future native app).
function loadUser(req, res, next) {
  const auth = req.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : parseCookies(req.headers.cookie)[COOKIE];
  req.user = null;
  if (token) {
    const row = db.prepare(`SELECT u.id, u.username, u.name, u.role, u.active, u.must_change_password, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
    if (row && row.expires_at > Date.now() && row.active) {
      req.user = { id: row.id, username: row.username, name: row.name, role: row.role, must_change: !!row.must_change_password };
      req.token = token;
    }
  }
  next();
}

// CSRF: every write to /api must be JSON (a form on another site can't send that with cookies).
function requireJsonWrites(req, res, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Expected JSON' });
  }
  next();
}

const requireAuth = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'Please sign in')));
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(new HttpError(401, 'Please sign in'));
  if (!roles.includes(req.user.role)) return next(new HttpError(403, 'You don’t have permission to do this'));
  next();
};
const requireStaff = requireRole(...STAFF);

const router = express.Router();
const loginAttempts = new Map(); // ip -> { count, until }

router.post('/login', wrap((req, res) => {
  const a = loginAttempts.get(req.ip);
  if (a && a.count >= 8 && a.until > Date.now()) throw new HttpError(429, 'Too many attempts. Please try again in a few minutes.');
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(str(req.body.username, 100));
  if (!user || !user.active || !verifyPassword(String(req.body.password || ''), user.password_hash)) {
    const cur = a && a.until > Date.now() ? a : { count: 0 };
    loginAttempts.set(req.ip, { count: cur.count + 1, until: Date.now() + 10 * 60e3 });
    throw new HttpError(401, 'Wrong username or password');
  }
  loginAttempts.delete(req.ip);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, user.id, Date.now() + SESSION_DAYS * 864e5);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: SECURE_COOKIE, maxAge: SESSION_DAYS * 864e5, path: '/' });
  const body = { user: { id: user.id, username: user.username, name: user.name, role: user.role,
    must_change: !!user.must_change_password, categories: userCategoryIds(user.id) } };
  if (req.body.wantToken) body.token = token; // for the native app
  return body;
}));

router.post('/logout', wrap((req, res) => {
  if (req.token) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  res.clearCookie(COOKIE, { path: '/' });
  return { ok: true };
}));

router.get('/me', requireAuth, wrap((req) => {
  const c = db.prepare('SELECT phone, email, player_type FROM users WHERE id = ?').get(req.user.id);
  const user = { ...req.user, ...c, categories: userCategoryIds(req.user.id) };
  if (req.user.role === 'student' && c.player_type === 'member') user.membership = require('./access').memberAccess(req.user.id);
  return { user };
}));

router.post('/me/password', requireAuth, wrap((req) => {
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(req.body.current || ''), row.password_hash)) throw new HttpError(400, 'Your current password is incorrect');
  const newPw = String(req.body.next || '');
  if (newPw.length < 6) throw new HttpError(400, 'The new password must be at least 6 characters');
  if (newPw === String(req.body.current)) throw new HttpError(400, 'Choose a password different from the current one');
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(hashPassword(newPw), req.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, req.token);
  return { ok: true };
}));

module.exports = { router, loadUser, requireJsonWrites, requireAuth, requireRole, requireStaff, userCategoryIds };
