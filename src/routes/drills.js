// Biblioteca de drills: CRUD, fotos e importación masiva desde planilla.
const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db, tx, UPLOAD_DIR } = require('../db');
const { HttpError, wrap, str, intOrNull, ids, LEVELS, isStaff } = require('../util');
const { requireAuth, requireRole, requireStaff } = require('../auth');

const router = express.Router();
const FILE_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

// Campos de texto del drill: [nombre, largo máximo]
const TEXT_FIELDS = [['objective', 500], ['reps', 60], ['players', 100], ['materials', 500], ['setup', 3000],
  ['steps', 6000], ['keys', 3000], ['variations', 3000], ['errors', 3000], ['videos', 2000]];

const categoryIds = (drillId) => db.prepare('SELECT category_id FROM drill_categories WHERE drill_id = ?').all(drillId).map((r) => r.category_id);
const images = (drillId) => db.prepare('SELECT id, filename, caption FROM drill_images WHERE drill_id = ? ORDER BY position, id').all(drillId);

// Un alumno ve un drill si está en una de sus categorías o en un plan de sus categorías.
function studentCanSeeDrill(userId, drillId) {
  return !!db.prepare(`SELECT 1 FROM drill_categories dc JOIN user_categories uc ON uc.category_id = dc.category_id
      WHERE dc.drill_id = ? AND uc.user_id = ?
    UNION SELECT 1 FROM plan_drills pd JOIN plans p ON p.id = pd.plan_id
      JOIN user_categories uc ON uc.category_id = p.category_id WHERE pd.drill_id = ? AND uc.user_id = ?`)
    .get(drillId, userId, drillId, userId);
}

router.get('/drills', requireAuth, wrap((req) => {
  const where = [];
  const params = [];
  if (!isStaff(req.user)) {
    where.push('d.id IN (SELECT dc.drill_id FROM drill_categories dc JOIN user_categories uc ON uc.category_id = dc.category_id WHERE uc.user_id = ?)');
    params.push(req.user.id);
  }
  const rows = db.prepare(`SELECT d.id, d.title, d.objective, d.level, d.duration_min, d.sets, d.reps, d.players,
      (d.videos != '') AS has_video,
      (SELECT filename FROM drill_images WHERE drill_id = d.id ORDER BY position, id LIMIT 1) AS thumb
    FROM drills d ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.title COLLATE NOCASE`).all(...params);
  for (const r of rows) r.categories = categoryIds(r.id);
  return rows;
}));

router.get('/drills/:id', requireAuth, wrap((req) => {
  const id = Number(req.params.id);
  const d = db.prepare('SELECT * FROM drills WHERE id = ?').get(id);
  if (!d || (!isStaff(req.user) && !studentCanSeeDrill(req.user.id, id))) throw new HttpError(404, 'Drill no encontrado');
  d.categories = categoryIds(id);
  d.images = images(id);
  return d;
}));

function drillValues(body) {
  const title = str(body.title, 150);
  if (!title) throw new HttpError(400, 'El nombre del drill es obligatorio');
  const videos = str(body.videos, 2000).split(/\s+/).filter(Boolean);
  if (videos.some((v) => !/^https?:\/\/\S+$/i.test(v))) throw new HttpError(400, 'Cada link de video debe empezar con http:// o https://');
  const v = { title, level: LEVELS.includes(body.level) ? body.level : 'todos',
    duration_min: intOrNull(body.duration_min, 600), sets: intOrNull(body.sets, 100), rest_sec: intOrNull(body.rest_sec, 3600) };
  for (const [f, max] of TEXT_FIELDS) v[f] = str(body[f], max);
  v.videos = videos.join('\n');
  return v;
}
const COLS = ['title', 'level', 'duration_min', 'sets', 'rest_sec', ...TEXT_FIELDS.map(([f]) => f)];

function saveCategories(drillId, categories) {
  db.prepare('DELETE FROM drill_categories WHERE drill_id = ?').run(drillId);
  const ins = db.prepare('INSERT OR IGNORE INTO drill_categories (drill_id, category_id) SELECT ?, id FROM categories WHERE id = ?');
  for (const c of ids(categories)) ins.run(drillId, c);
}

function saveImages(drillId, list) {
  if (!Array.isArray(list)) return;
  const before = images(drillId).map((i) => i.filename);
  db.prepare('DELETE FROM drill_images WHERE drill_id = ?').run(drillId);
  const ins = db.prepare('INSERT INTO drill_images (drill_id, filename, caption, position) VALUES (?,?,?,?)');
  list.slice(0, 20).forEach((img, i) => {
    const f = String(img.filename || '');
    if (!FILE_RE.test(f) || !fs.existsSync(path.join(UPLOAD_DIR, f))) throw new HttpError(400, 'Hay una foto que no se subió bien. Probá de nuevo.');
    ins.run(drillId, f, str(img.caption, 300), i);
  });
  // Borra del disco las fotos que ya no usa ningún drill
  for (const f of before) {
    if (!db.prepare('SELECT 1 FROM drill_images WHERE filename = ?').get(f)) fs.rm(path.join(UPLOAD_DIR, f), { force: true }, () => {});
  }
}

router.post('/drills', requireStaff, wrap((req) => tx(() => {
  const v = drillValues(req.body);
  const id = Number(db.prepare(`INSERT INTO drills (${COLS.join(',')}, created_by) VALUES (${COLS.map(() => '?').join(',')}, ?)`)
    .run(...COLS.map((c) => v[c]), req.user.id).lastInsertRowid);
  saveCategories(id, req.body.categories);
  saveImages(id, req.body.images);
  return { id };
})));

router.put('/drills/:id', requireStaff, wrap((req) => tx(() => {
  const id = Number(req.params.id);
  const v = drillValues(req.body);
  const r = db.prepare(`UPDATE drills SET ${COLS.map((c) => `${c} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
    .run(...COLS.map((c) => v[c]), id);
  if (!r.changes) throw new HttpError(404, 'Drill no encontrado');
  saveCategories(id, req.body.categories);
  saveImages(id, req.body.images);
  return { id };
})));

router.delete('/drills/:id', requireRole('coach'), wrap((req) => tx(() => {
  const id = Number(req.params.id);
  saveImages(id, []);
  db.prepare('DELETE FROM drills WHERE id = ?').run(id);
  return { ok: true };
})));

// ---------- Subida de fotos ----------
// El navegador achica la foto antes de mandarla (ver public/js/images.js) y la manda como data URL en JSON.
const MAGIC = [['jpg', [0xff, 0xd8, 0xff]], ['png', [0x89, 0x50, 0x4e, 0x47]], ['webp', [0x52, 0x49, 0x46, 0x46]]];
router.post('/uploads', requireStaff, wrap((req) => {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.data || ''));
  if (!m) throw new HttpError(400, 'Formato de imagen no soportado (usá JPG, PNG o WebP)');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 6 * 1024 * 1024) throw new HttpError(413, 'La imagen es muy pesada (máx. 6 MB)');
  const kind = MAGIC.find(([, sig]) => sig.every((b, i) => buf[i] === b));
  if (!kind) throw new HttpError(400, 'El archivo no parece una imagen válida');
  const filename = `${crypto.randomBytes(16).toString('hex')}.${kind[0]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buf);
  return { filename };
}));

// ---------- Importación masiva (filas de una planilla, ya parseadas en el navegador) ----------
router.post('/drills/import', requireRole('coach'), wrap((req) => {
  const rows = Array.isArray(req.body.drills) ? req.body.drills.slice(0, 2000) : [];
  const update = !!req.body.updateExisting;
  const result = { created: 0, updated: 0, skipped: 0, errors: [] };
  tx(() => {
    const catId = (name) => {
      const n = str(name, 80);
      const found = db.prepare('SELECT id FROM categories WHERE name = ?').get(n);
      return found ? found.id : Number(db.prepare('INSERT INTO categories (name) VALUES (?)').run(n).lastInsertRowid);
    };
    rows.forEach((row, i) => {
      try {
        if (row.level) row.level = String(row.level).toLowerCase().trim();
        const v = drillValues(row);
        const cats = String(row.categories || '').split(/[;,|]/).map((s) => s.trim()).filter(Boolean).map(catId);
        const existing = db.prepare('SELECT id FROM drills WHERE title = ? COLLATE NOCASE').get(v.title);
        let id;
        if (existing && !update) { result.skipped++; return; }
        if (existing) {
          id = existing.id;
          db.prepare(`UPDATE drills SET ${COLS.map((c) => `${c} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...COLS.map((c) => v[c]), id);
          result.updated++;
        } else {
          id = Number(db.prepare(`INSERT INTO drills (${COLS.join(',')}, created_by) VALUES (${COLS.map(() => '?').join(',')}, ?)`)
            .run(...COLS.map((c) => v[c]), req.user.id).lastInsertRowid);
          result.created++;
        }
        if (cats.length) saveCategories(id, cats);
      } catch (e) {
        result.errors.push(`Fila ${i + 2}: ${e.message}`);
      }
    });
  });
  return result;
}));

module.exports = { router, studentCanSeeDrill };
