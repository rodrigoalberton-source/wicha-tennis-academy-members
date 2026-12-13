// Planes / clases: qué drills, qué día, horario, cancha, coach y categoría.
const express = require('express');
const { db, tx } = require('../db');
const { HttpError, wrap, str, intOrNull, isDate, isTime, isStaff } = require('../util');
const { requireAuth, requireStaff, userCategoryIds } = require('../auth');

const router = express.Router();

const PLAN_SELECT = `SELECT p.*, c.name AS category_name, ct.name AS court_name, co.name AS coach_name, cr.name AS created_by_name
  FROM plans p JOIN categories c ON c.id = p.category_id
  LEFT JOIN courts ct ON ct.id = p.court_id
  LEFT JOIN users co ON co.id = p.coach_id
  LEFT JOIN users cr ON cr.id = p.created_by`;

function readPlan(id) {
  const p = db.prepare(`${PLAN_SELECT} WHERE p.id = ?`).get(id);
  if (!p) return null;
  p.drills = db.prepare(`SELECT pd.drill_id, pd.minutes, pd.sets, pd.reps, pd.notes,
      d.title, d.objective, d.level, d.duration_min, d.sets AS drill_sets, d.reps AS drill_reps, d.rest_sec
    FROM plan_drills pd JOIN drills d ON d.id = pd.drill_id WHERE pd.plan_id = ? ORDER BY pd.position`).all(id);
  return p;
}

// Coach principal edita todo; un sub-coach, las clases que creó o que tiene asignadas.
const canEdit = (user, plan) => user.role === 'coach' || plan.created_by === user.id || plan.coach_id === user.id;

router.get('/plans', requireAuth, wrap((req) => {
  const q = req.query;
  const where = [];
  const params = [];
  if (isDate(q.from)) { where.push('p.date >= ?'); params.push(q.from); }
  if (isDate(q.to)) { where.push('p.date <= ?'); params.push(q.to); }
  if (q.category) { where.push('p.category_id = ?'); params.push(Number(q.category)); }
  if (q.court) { where.push('p.court_id = ?'); params.push(Number(q.court)); }
  if (q.coach) { where.push('p.coach_id = ?'); params.push(q.coach === 'me' ? req.user.id : Number(q.coach)); }
  if (!isStaff(req.user)) {
    where.push('p.category_id IN (SELECT category_id FROM user_categories WHERE user_id = ?)');
    params.push(req.user.id);
  }
  return db.prepare(`SELECT p.id, p.date, p.start_time, p.end_time, p.title, p.category_id, p.court_id, p.coach_id, p.created_by,
      c.name AS category_name, ct.name AS court_name, co.name AS coach_name,
      (SELECT COUNT(*) FROM plan_drills WHERE plan_id = p.id) AS drill_count,
      (SELECT COALESCE(SUM(COALESCE(pd.minutes, d.duration_min, 0)),0) FROM plan_drills pd JOIN drills d ON d.id = pd.drill_id WHERE pd.plan_id = p.id) AS total_min
    FROM plans p JOIN categories c ON c.id = p.category_id
    LEFT JOIN courts ct ON ct.id = p.court_id LEFT JOIN users co ON co.id = p.coach_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY p.date, COALESCE(p.start_time, '99'), ct.position, c.name`).all(...params);
}));

router.get('/plans/:id', requireAuth, wrap((req) => {
  const p = readPlan(Number(req.params.id));
  if (!p || (!isStaff(req.user) && !userCategoryIds(req.user.id).includes(p.category_id))) throw new HttpError(404, 'Plan no encontrado');
  p.can_edit = isStaff(req.user) && canEdit(req.user, p);
  return p;
}));

// Verifica que la cancha y el coach no estén ocupados en ese horario.
function checkConflicts(id, { date, start_time, end_time, court_id, coach_id }) {
  if (!start_time || !end_time) return;
  const overlap = `p.date = ? AND p.start_time < ? AND p.end_time > ? AND p.id != ?`;
  const args = [date, end_time, start_time, id || 0];
  if (court_id) {
    const c = db.prepare(`${PLAN_SELECT} WHERE p.court_id = ? AND ${overlap}`).get(court_id, ...args);
    if (c) throw new HttpError(409, `${c.court_name} ya está ocupada de ${c.start_time} a ${c.end_time} (${c.category_name}${c.coach_name ? ', ' + c.coach_name : ''}).`);
  }
  if (coach_id) {
    const c = db.prepare(`${PLAN_SELECT} WHERE p.coach_id = ? AND ${overlap}`).get(coach_id, ...args);
    if (c) throw new HttpError(409, `${c.coach_name} ya tiene clase de ${c.start_time} a ${c.end_time}${c.court_name ? ' en ' + c.court_name : ''}.`);
  }
}

function savePlan(req, id) {
  const b = req.body;
  if (id) {
    const existing = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Plan no encontrado');
    if (!canEdit(req.user, existing)) throw new HttpError(403, 'Solo podés editar tus clases');
  }
  const v = {
    date: b.date,
    start_time: b.start_time || null,
    end_time: b.end_time || null,
    court_id: b.court_id ? Number(b.court_id) : null,
    coach_id: b.coach_id ? Number(b.coach_id) : null,
    category_id: Number(b.category_id),
    title: str(b.title, 150),
    notes: str(b.notes),
  };
  if (!isDate(v.date)) throw new HttpError(400, 'Elegí una fecha válida');
  if ((v.start_time || v.end_time) && !(isTime(v.start_time) && isTime(v.end_time))) throw new HttpError(400, 'Completá hora de inicio y de fin');
  if (v.start_time && v.start_time >= v.end_time) throw new HttpError(400, 'La hora de fin tiene que ser después del inicio');
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(v.category_id)) throw new HttpError(400, 'Elegí una categoría');
  if (v.court_id && !db.prepare('SELECT 1 FROM courts WHERE id = ?').get(v.court_id)) throw new HttpError(400, 'Cancha inválida');
  if (v.coach_id && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role IN ('coach','subcoach')").get(v.coach_id)) throw new HttpError(400, 'Coach inválido');
  const drills = Array.isArray(b.drills) ? b.drills.slice(0, 60) : [];

  return tx(() => {
    checkConflicts(id, v);
    if (id) {
      db.prepare(`UPDATE plans SET date=?, start_time=?, end_time=?, court_id=?, coach_id=?, category_id=?, title=?, notes=? WHERE id=?`)
        .run(v.date, v.start_time, v.end_time, v.court_id, v.coach_id, v.category_id, v.title, v.notes, id);
      db.prepare('DELETE FROM plan_drills WHERE plan_id = ?').run(id);
    } else {
      id = Number(db.prepare(`INSERT INTO plans (date, start_time, end_time, court_id, coach_id, category_id, title, notes, created_by)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(v.date, v.start_time, v.end_time, v.court_id, v.coach_id, v.category_id, v.title, v.notes, req.user.id).lastInsertRowid);
    }
    const ins = db.prepare('INSERT INTO plan_drills (plan_id, drill_id, position, minutes, sets, reps, notes) VALUES (?,?,?,?,?,?,?)');
    drills.forEach((d, i) => {
      const drillId = Number(d.drill_id);
      if (!db.prepare('SELECT 1 FROM drills WHERE id = ?').get(drillId)) throw new HttpError(400, 'Hay un drill que ya no existe');
      ins.run(id, drillId, i, intOrNull(d.minutes, 600), intOrNull(d.sets, 100), str(d.reps, 60), str(d.notes, 1000));
    });
    return readPlan(id);
  });
}

router.post('/plans', requireStaff, wrap((req) => savePlan(req, null)));
router.put('/plans/:id', requireStaff, wrap((req) => savePlan(req, Number(req.params.id))));

// Duplicar a otra fecha (opcionalmente otra cancha/horario/coach/categoría)
router.post('/plans/:id/duplicate', requireStaff, wrap((req) => {
  const p = readPlan(Number(req.params.id));
  if (!p) throw new HttpError(404, 'Plan no encontrado');
  const pick = (k) => (req.body[k] !== undefined ? req.body[k] : p[k]);
  req.body = {
    date: req.body.date, start_time: pick('start_time'), end_time: pick('end_time'), court_id: pick('court_id'),
    coach_id: pick('coach_id'), category_id: pick('category_id'), title: p.title, notes: p.notes,
    drills: p.drills.map((d) => ({ drill_id: d.drill_id, minutes: d.minutes, sets: d.sets, reps: d.reps, notes: d.notes })),
  };
  return savePlan(req, null);
}));

router.delete('/plans/:id', requireStaff, wrap((req) => {
  const p = db.prepare('SELECT * FROM plans WHERE id = ?').get(Number(req.params.id));
  if (!p) return { ok: true };
  if (!canEdit(req.user, p)) throw new HttpError(403, 'Solo podés borrar tus clases');
  db.prepare('DELETE FROM plans WHERE id = ?').run(p.id);
  return { ok: true };
}));

module.exports = router;
