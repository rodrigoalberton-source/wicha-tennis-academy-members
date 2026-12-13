// Arma la aplicación Express (sin escuchar en un puerto: eso lo hace server.js, y los tests).
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const { db, getSettings, UPLOAD_DIR } = require('./db');
const { HttpError, wrap } = require('./util');
const auth = require('./auth');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Cabeceras de seguridad. Los videos se pueden incrustar desde estos sitios:
const FRAME_SRC = ['https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://player.vimeo.com',
  'https://www.instagram.com', 'https://www.tiktok.com', 'https://drive.google.com'];
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  res.set('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: blob:", "style-src 'self'", "script-src 'self'",
    `frame-src ${FRAME_SRC.join(' ')}`,
    // FRAME_ANCESTORS: dominios que pueden mostrar esta app dentro de un <iframe> (ej. https://wichatennis.com)
    `frame-ancestors 'self' ${process.env.FRAME_ANCESTORS || ''}`.trim(),
  ].join('; '));
  next();
});

app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: '1h' }));

// ---------- API ----------
const api = express.Router();
api.use(express.json({ limit: '10mb' })); // fotos llegan en base64
api.use(auth.loadUser, auth.requireJsonWrites);

// Público: nombre del club para la pantalla de login
api.get('/public-settings', wrap(() => {
  const s = getSettings();
  return { app_name: s.app_name, club_name: s.club_name };
}));

api.use(auth.router);
api.use(require('./routes/admin'));
api.use(require('./routes/drills').router);
api.use(require('./routes/plans'));

// Backup completo en JSON (solo coach principal). No incluye contraseñas ni fotos.
api.get('/export', auth.requireRole('coach'), wrap((req, res) => {
  const tables = ['settings', 'categories', 'courts', 'drills', 'drill_categories', 'drill_images', 'plans', 'plan_drills', 'user_categories'];
  const out = { exported_at: new Date().toISOString() };
  for (const t of tables) out[t] = db.prepare(`SELECT * FROM ${t}`).all();
  out.users = db.prepare('SELECT id, username, name, role, active, created_at FROM users').all();
  res.set('Content-Disposition', `attachment; filename="backup-${new Date().toISOString().slice(0, 10)}.json"`);
  return out;
}));

api.use((req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use('/api', api);

// Fotos de drills: solo para usuarios logueados
app.get('/media/:file', auth.loadUser, (req, res) => {
  if (!req.user) return res.status(401).end();
  const f = req.params.file;
  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(f)) return res.status(404).end();
  const p = path.join(UPLOAD_DIR, f);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.sendFile(p);
});

// Manejador central de errores
app.use((err, req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo es demasiado grande' });
  if (!(err instanceof HttpError)) console.error(err);
  res.status(err.status || 500).json({ error: err instanceof HttpError ? err.message : 'Error del servidor' });
});

// Cualquier otra ruta: la app de una sola página
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

module.exports = app;
