// Builds the Express app (without listening on a port: server.js and the tests do that).
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { db, getSettings, UPLOAD_DIR } = require('./db');
const { HttpError, wrap } = require('./util');
const auth = require('./auth');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// ---------- Versioned assets ----------
// index.html is built once at startup: every JS/CSS file gets "?v=<content hash>" (JS through an import map, so the
// modules' own relative imports are versioned too). Versioned files are cached for a year; index.html is always
// re-checked. Result: opening the app costs one small request, and a new deploy is picked up immediately.
const PUBLIC = path.join(__dirname, '..', 'public');
const hashOf = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(PUBLIC, rel))).digest('hex').slice(0, 10);
const jsFiles = (dir) => fs.readdirSync(path.join(PUBLIC, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? jsFiles(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
const v = (rel) => `/${rel}?v=${hashOf(rel)}`;
const importMap = JSON.stringify({ imports: Object.fromEntries(jsFiles('js').map((f) => [`/${f}`, v(f)])) });
const IMPORTMAP_HASH = `'sha256-${crypto.createHash('sha256').update(importMap).digest('base64')}'`;
const INDEX_HTML = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
  .replace('<link rel="stylesheet" href="/fonts/fonts.css">', `<link rel="stylesheet" href="${v('fonts/fonts.css')}">`)
  // the import map must come before any module is requested (including the modulepreload links)
  .replace('<link rel="stylesheet" href="/styles.css">', `<link rel="stylesheet" href="${v('styles.css')}">\n  <script type="importmap">${importMap}</script>`)
  .replace(/<link rel="modulepreload" href="\/(js\/[\w/]+\.js)">/g, (_, f) => `<link rel="modulepreload" href="${v(f)}">`)
  .replace('<script type="module" src="/js/main.js"></script>', `<script type="module" src="${v('js/main.js')}"></script>`);
const sendIndex = (req, res) => res.set('Cache-Control', 'no-cache').type('html').send(INDEX_HTML);

// Security headers. Videos can be embedded from these sites:
const FRAME_SRC = ['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://player.vimeo.com',
  'https://www.instagram.com', 'https://www.tiktok.com', 'https://drive.google.com'];
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin'); // other sites only see our origin; YouTube embeds need it
  res.set('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: blob:", "style-src 'self'", `script-src 'self' ${IMPORTMAP_HASH}`,
    `frame-src ${FRAME_SRC.join(' ')}`,
    // FRAME_ANCESTORS: domains allowed to show this app inside an <iframe> (e.g. https://www.wichatennisacademy.com)
    `frame-ancestors 'self' ${process.env.FRAME_ANCESTORS || ''}`.trim(),
  ].join('; '));
  next();
});

app.get(['/', '/index.html'], sendIndex);
// "?v=" files never change (a new version has a new hash): cache for a year. Fonts and logos: a week. Anything else: re-check.
app.use(express.static(PUBLIC, {
  extensions: ['html'],
  index: false,
  setHeaders: (res, file) => {
    if (res.req.query.v) res.set('Cache-Control', 'public, max-age=31536000, immutable');
    else res.set('Cache-Control', /[\\/](fonts|brand)[\\/]/.test(file) ? 'public, max-age=604800' : 'no-cache');
  },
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
app.get('*', sendIndex);

module.exports = app;
