// Drill library: CRUD, photos and bulk import from a spreadsheet.
const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db, tx, UPLOAD_DIR } = require('../db');
const { HttpError, wrap, str, intOrNull, ids, LEVELS, TYPES, FOCUS, PLACES, pickList, isStaff } = require('../util');
const { requireAuth, requireRole, requireStaff } = require('../auth');

const router = express.Router();
const FILE_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

// Drill text fields: [name, max length]
const TEXT_FIELDS = [['objective', 500], ['reps', 60], ['players', 100], ['materials', 500], ['setup', 3000],
  ['steps', 6000], ['keys', 3000], ['variations', 3000], ['errors', 3000], ['videos', 2000]];

const categoryIds = (drillId) => db.prepare('SELECT category_id FROM drill_categories WHERE drill_id = ?').all(drillId).map((r) => r.category_id);
const images = (drillId) => db.prepare('SELECT id, filename, caption FROM drill_images WHERE drill_id = ? ORDER BY position, id').all(drillId);

// A player can see a drill if it's in one of their groups, or in a class they can see
// (a class for one of their groups, or a private/fitness class they're named in).
const PLAYER_DRILLS = `SELECT dc.drill_id FROM drill_categories dc JOIN user_categories uc ON uc.category_id = dc.category_id WHERE uc.user_id = ?
  UNION SELECT pd.drill_id FROM plan_drills pd JOIN plans p ON p.id = pd.plan_id
    WHERE p.category_id IN (SELECT category_id FROM user_categories WHERE user_id = ?)
       OR p.id IN (SELECT plan_id FROM plan_players WHERE user_id = ?)`;
const studentCanSeeDrill = (userId, drillId) => !!db.prepare(`SELECT 1 FROM (${PLAYER_DRILLS}) WHERE drill_id = ?`).get(userId, userId, userId, drillId);

router.get('/drills', requireAuth, wrap((req) => {
  const where = [];
  const params = [];
  if (!isStaff(req.user)) {
    where.push(`d.id IN (${PLAYER_DRILLS})`);
    params.push(req.user.id, req.user.id, req.user.id);
  }
  // ?type=fitness, ?focus=core, ?place=gym (stored as comma lists)
  for (const [q, col, allowed] of [['type', 'types', TYPES], ['focus', 'focus', FOCUS], ['place', 'places', PLACES]]) {
    if (allowed.includes(req.query[q])) { where.push(`(',' || d.${col} || ',') LIKE ?`); params.push(`%,${req.query[q]},%`); }
  }
  const rows = db.prepare(`SELECT d.id, d.title, d.objective, d.level, d.duration_min, d.sets, d.reps, d.players, d.types, d.focus, d.places,
      (d.videos != '') AS has_video,
      (SELECT filename FROM drill_images WHERE drill_id = d.id ORDER BY position, id LIMIT 1) AS thumb
    FROM drills d ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.title COLLATE NOCASE`).all(...params);
  for (const r of rows) r.categories = categoryIds(r.id);
  return rows;
}));

router.get('/drills/:id', requireAuth, wrap((req) => {
  const id = Number(req.params.id);
  const d = db.prepare('SELECT * FROM drills WHERE id = ?').get(id);
  if (!d || (!isStaff(req.user) && !studentCanSeeDrill(req.user.id, id))) throw new HttpError(404, 'Drill not found');
  d.categories = categoryIds(id);
  d.images = images(id);
  return d;
}));

function drillValues(body) {
  const title = str(body.title, 150);
  if (!title) throw new HttpError(400, 'Drill name is required');
  const videos = str(body.videos, 2000).split(/\s+/).filter(Boolean);
  if (videos.some((v) => !/^https?:\/\/\S+$/i.test(v))) throw new HttpError(400, 'Each video link must start with http:// or https://');
  const v = { title, level: LEVELS.includes(body.level) ? body.level : 'all',
    duration_min: intOrNull(body.duration_min, 600), sets: intOrNull(body.sets, 100), rest_sec: intOrNull(body.rest_sec, 3600) };
  for (const [f, max] of TEXT_FIELDS) v[f] = str(body[f], max);
  v.videos = videos.join('\n');
  v.types = pickList(body.types, TYPES) || 'academy';
  v.focus = pickList(body.focus, FOCUS);
  v.places = pickList(body.places, PLACES);
  return v;
}
const COLS = ['title', 'level', 'duration_min', 'sets', 'rest_sec', 'types', 'focus', 'places', ...TEXT_FIELDS.map(([f]) => f)];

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
    if (!FILE_RE.test(f) || !fs.existsSync(path.join(UPLOAD_DIR, f))) throw new HttpError(400, 'A photo didn’t upload correctly. Please try again.');
    ins.run(drillId, f, str(img.caption, 300), i);
  });
  // Delete photo files no drill uses anymore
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
  if (!r.changes) throw new HttpError(404, 'Drill not found');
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

// ---------- Photo upload ----------
// The browser resizes the photo first (see public/js/images.js) and sends it as a data URL in JSON.
const MAGIC = [['jpg', [0xff, 0xd8, 0xff]], ['png', [0x89, 0x50, 0x4e, 0x47]], ['webp', [0x52, 0x49, 0x46, 0x46]]];
router.post('/uploads', requireStaff, wrap((req) => {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.data || ''));
  if (!m) throw new HttpError(400, 'Unsupported image format (use JPG, PNG or WebP)');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 6 * 1024 * 1024) throw new HttpError(413, 'Image is too large (max 6 MB)');
  const kind = MAGIC.find(([, sig]) => sig.every((b, i) => buf[i] === b));
  if (!kind) throw new HttpError(400, 'That file doesn’t look like a valid image');
  const filename = `${crypto.randomBytes(16).toString('hex')}.${kind[0]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buf);
  return { filename };
}));

// ---------- Bulk import (spreadsheet rows, already parsed in the browser) ----------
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
        for (const k of ['types', 'focus', 'places']) if (row[k]) row[k] = String(row[k]).replace(/[;|/]/g, ',');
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
        result.errors.push(`Row ${i + 2}: ${e.message}`);
      }
    });
  });
  return result;
}));

module.exports = { router, studentCanSeeDrill };
