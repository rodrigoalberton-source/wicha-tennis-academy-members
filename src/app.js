// Builds the Express app (without listening on a port: server.js and the tests do that).
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const { db, getSettings, UPLOAD_DIR } = require('./db');
const { HttpError, wrap } = require('./util');
const auth = require('./auth');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers. Videos can be embedded from these sites:
const FRAME_SRC = ['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://player.vimeo.com',
  'https://www.instagram.com', 'https://www.tiktok.com', 'https://drive.google.com'];
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin'); // other sites only see our origin; YouTube embeds need it
  res.set('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: blob:", "style-src 'self'", "script-src 'self'",
    `frame-src ${FRAME_SRC.join(' ')}`,
    // FRAME_ANCESTORS: domains allowed to show this app inside an <iframe> (e.g. https://www.wichatennisacademy.com)
    `frame-ancestors 'self' ${process.env.FRAME_ANCESTORS || ''}`.trim(),
  ].join('; '));
  next();
});

// no-cache = phones re-check every file (cheap 304 thanks to the ETag), so a new deploy shows up right away.
// Fonts and logos never change, so those can be cached.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  extensions: ['html'],
  setHeaders: (res, file) => res.set('Cache-Control', /[\\/](fonts|brand)[\\/]/.test(file) ? 'public, max-age=604800' : 'no-cache'),
}));

// ---------- API ----------
const api = express.Router();
api.use(express.json({ limit: '10mb' })); // photos arrive as base64
api.use(auth.loadUser, auth.requireJsonWrites);

// Public: club name for the sign-in screen
api.get('/public-settings', wrap(() => {
  const s = getSettings();
  return { app_name: s.app_name, club_name: s.club_name };
}));

api.use(auth.router);
api.use(require('./routes/admin'));
api.use(require('./routes/drills').router);
api.use(require('./routes/plans'));

// Full JSON backup (head coach only). Excludes passwords and photos.
api.get('/export', auth.requireRole('coach'), wrap((req, res) => {
  const tables = ['settings', 'categories', 'courts', 'drills', 'drill_categories', 'drill_images', 'plans', 'plan_drills', 'plan_players', 'user_categories', 'membership_plans'];
  const out = { exported_at: new Date().toISOString() };
  for (const t of tables) out[t] = db.prepare(`SELECT * FROM ${t}`).all();
  out.users = db.prepare('SELECT id, username, name, role, active, phone, email, notes, last_login_at, created_at, player_type, membership_plan_id, membership_start, membership_end FROM users').all();
  res.set('Content-Disposition', `attachment; filename="backup-${new Date().toISOString().slice(0, 10)}.json"`);
  return out;
}));

api.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', api);

// Drill photos: signed-in users only
app.get('/media/:file', auth.loadUser, (req, res) => {
  if (!req.user) return res.status(401).end();
  const f = req.params.file;
  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(f)) return res.status(404).end();
  const p = path.join(UPLOAD_DIR, f);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.sendFile(p);
});

// Central error handler
app.use((err, req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large' });
  if (!(err instanceof HttpError)) console.error(err);
  res.status(err.status || 500).json({ error: err instanceof HttpError ? err.message : 'Server error' });
});

// Any other route: the single-page app
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

module.exports = app;
