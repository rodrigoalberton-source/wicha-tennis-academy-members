// Plans / classes: which drills, which day, time, court, coach and group.
const express = require('express');
const { db, tx, getSettings } = require('../db');
const { HttpError, wrap, str, intOrNull, ids, isDate, isTime, isStaff, TYPES, todayISO } = require('../util');
const { requireAuth, requireStaff, requireRole } = require('../auth');
const { planVisibility } = require('../access');

const router = express.Router();

// "17:30" -> "5:30 PM" (for messages)
const t12 = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h % 24 < 12 ? 'AM' : 'PM'}`; };

const TYPE_LABEL = { academy: 'Academy', private: 'Private lesson', fitness: 'Fitness' };
const PLAYER_NAMES = `(SELECT GROUP_CONCAT(u.name, ', ') FROM plan_players pp JOIN users u ON u.id = pp.user_id WHERE pp.plan_id = p.id)`;
// Who the class is for, for messages: the group, else the players, else the type.
const whoOf = (p) => p.category_name || p.player_names || TYPE_LABEL[p.type];

const PLAN_SELECT = `SELECT p.*, c.name AS category_name, ct.name AS court_name, co.name AS coach_name, cr.name AS created_by_name,
    ${PLAYER_NAMES} AS player_names
  FROM plans p LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN courts ct ON ct.id = p.court_id
  LEFT JOIN users co ON co.id = p.coach_id
  LEFT JOIN users cr ON cr.id = p.created_by`;

function readPlan(id) {
  const p = db.prepare(`${PLAN_SELECT} WHERE p.id = ?`).get(id);
  if (!p) return null;
  p.drills = db.prepare(`SELECT pd.drill_id, pd.minutes, pd.sets, pd.reps, pd.notes,
      d.title, d.objective, d.level, d.duration_min, d.sets AS drill_sets, d.reps AS drill_reps, d.rest_sec
    FROM plan_drills pd JOIN drills d ON d.id = pd.drill_id WHERE pd.plan_id = ? ORDER BY pd.position`).all(id);
  p.players = db.prepare(`SELECT u.id, u.name FROM plan_players pp JOIN users u ON u.id = pp.user_id
    WHERE pp.plan_id = ? ORDER BY u.name`).all(id);
  return p;
}

// Only the head coach plans: coaches see the classes assigned to them and can leave feedback.
const headOnly = requireRole('coach');
const COMMENT_SELECT = `SELECT pc.id, pc.plan_id, pc.drill_id, pc.user_id, pc.kind, pc.body, pc.seen, pc.created_at,
    u.name AS user_name, d.title AS drill_title
  FROM plan_comments pc JOIN users u ON u.id = pc.user_id LEFT JOIN drills d ON d.id = pc.drill_id`;
const UNSEEN = `(SELECT COUNT(*) FROM plan_comments pc WHERE pc.plan_id = p.id AND pc.seen = 0 AND pc.user_id != ?)`;

router.get('/plans', requireAuth, wrap((req) => {
  const q = req.query;
  const where = [];
  const params = [];
  if (isDate(q.from)) { where.push('p.date >= ?'); params.push(q.from); }
  if (isDate(q.to)) { where.push('p.date <= ?'); params.push(q.to); }
  if (q.category) { where.push('p.category_id = ?'); params.push(Number(q.category)); }
  if (q.court) { where.push('p.court_id = ?'); params.push(Number(q.court)); }
  if (TYPES.includes(q.type)) { where.push('p.type = ?'); params.push(q.type); }
  if (q.coach) { where.push('p.coach_id = ?'); params.push(q.coach === 'me' ? req.user.id : Number(q.coach)); }
  if (req.user.role !== 'coach') {
    const v = planVisibility(req.user); // see src/access.js
    where.push(v.sql);
    params.push(...v.params);
  }
  const staff = isStaff(req.user);
  return db.prepare(`SELECT ${staff ? `(SELECT COUNT(*) FROM plan_comments pc WHERE pc.plan_id = p.id) AS comment_count, ${UNSEEN} AS unseen_count,` : ''} p.id, p.type, p.date, p.start_time, p.end_time, p.title, p.category_id, p.court_id, p.coach_id, p.created_by,
      p.location, c.name AS category_name, ct.name AS court_name, co.name AS coach_name, ${PLAYER_NAMES} AS player_names,
      (SELECT COUNT(*) FROM plan_drills WHERE plan_id = p.id) AS drill_count,
      (SELECT COALESCE(SUM(COALESCE(pd.minutes, d.duration_min, 0)),0) FROM plan_drills pd JOIN drills d ON d.id = pd.drill_id WHERE pd.plan_id = p.id) AS total_min
    FROM plans p LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN courts ct ON ct.id = p.court_id LEFT JOIN users co ON co.id = p.coach_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY p.date, COALESCE(p.start_time, '99'), ct.position, c.name, p.id`).all(...(staff ? [req.user.id] : []), ...params);
}));

router.get('/plans/:id', requireAuth, wrap((req) => {
  const p = readPlan(Number(req.params.id));
  if (!p || !canSee(req.user, p.id)) throw new HttpError(404, 'Class not found');
  p.can_edit = req.user.role === 'coach';
  if (isStaff(req.user)) {
    p.comments = db.prepare(`${COMMENT_SELECT} WHERE pc.plan_id = ? ORDER BY pc.id`).all(p.id);
    // the head coach opening the class marks the coaches' feedback as read
    if (req.user.role === 'coach') db.prepare('UPDATE plan_comments SET seen = 1 WHERE plan_id = ? AND user_id != ?').run(p.id, req.user.id);
  }
  return p;
}));

function canSee(user, planId) {
  const v = planVisibility(user);
  return !!db.prepare(`SELECT 1 FROM plans p WHERE p.id = ? AND ${v.sql}`).get(planId, ...v.params);
}

// ---------- Feedback from coaches ----------
router.post('/plans/:id/comments', requireStaff, wrap((req) => {
  const id = Number(req.params.id);
  if (!canSee(req.user, id)) throw new HttpError(404, 'Class not found');
  const kind = req.body.kind === 'skipped' ? 'skipped' : 'note';
  const body = str(req.body.body, 2000);
  const drill = req.body.drill_id ? Number(req.body.drill_id) : null;
  if (drill && !db.prepare('SELECT 1 FROM plan_drills WHERE plan_id = ? AND drill_id = ?').get(id, drill)) throw new HttpError(400, 'That drill isn’t in this class');
  if (kind === 'skipped' && !drill) throw new HttpError(400, 'Pick the drill that couldn’t be done');
  if (!body && kind === 'note') throw new HttpError(400, 'Write a comment');
  const cid = Number(db.prepare('INSERT INTO plan_comments (plan_id, drill_id, user_id, kind, body, seen) VALUES (?,?,?,?,?,?)')
    .run(id, drill, req.user.id, kind, body, req.user.role === 'coach' ? 1 : 0).lastInsertRowid);
  return db.prepare(`${COMMENT_SELECT} WHERE pc.id = ?`).get(cid);
}));
router.delete('/comments/:id', requireStaff, wrap((req) => {
  const c = db.prepare('SELECT * FROM plan_comments WHERE id = ?').get(Number(req.params.id));
  if (!c) return { ok: true };
  if (c.user_id !== req.user.id && req.user.role !== 'coach') throw new HttpError(403, 'You can only delete your own comments');
  db.prepare('DELETE FROM plan_comments WHERE id = ?').run(c.id);
  return { ok: true };
}));
// Head coach: latest feedback from the coaches, unread first.
router.get('/feedback', headOnly, wrap((req) => ({
  unseen: db.prepare('SELECT COUNT(*) AS n FROM plan_comments WHERE seen = 0 AND user_id != ?').get(req.user.id).n,
  items: db.prepare(`${COMMENT_SELECT.replace('FROM plan_comments pc', ', p.date, p.start_time, p.title, p.type, co.name AS coach_name, cat.name AS category_name FROM plan_comments pc')}
      JOIN plans p ON p.id = pc.plan_id LEFT JOIN users co ON co.id = p.coach_id LEFT JOIN categories cat ON cat.id = p.category_id
    WHERE pc.user_id != ? ORDER BY pc.seen, pc.id DESC LIMIT 100`).all(req.user.id),
})));

// Checks whether the court or the coach is already busy at that time. Returns a warning (it never blocks saving).
function checkConflicts(id, { date, start_time, end_time, court_id, coach_id }) {
  if (!start_time || !end_time) return null;
  const out = [];
  const overlap = `p.date = ? AND p.start_time < ? AND p.end_time > ? AND p.id != ?`;
  const args = [date, end_time, start_time, id || 0];
  if (court_id) {
    const c = db.prepare(`${PLAN_SELECT} WHERE p.court_id = ? AND ${overlap}`).get(court_id, ...args);
    if (c) out.push(`${c.court_name} is already booked from ${t12(c.start_time)} to ${t12(c.end_time)} (${whoOf(c)}${c.coach_name ? ', ' + c.coach_name : ''}).`);
  }
  if (coach_id) {
    const c = db.prepare(`${PLAN_SELECT} WHERE p.coach_id = ? AND ${overlap}`).get(coach_id, ...args);
    if (c) out.push(`${c.coach_name} already has a class from ${t12(c.start_time)} to ${t12(c.end_time)}${c.court_name ? ' on ' + c.court_name : ''}.`);
  }
  return out.length ? out.join(' ') : null;
}

function savePlan(req, id) {
  const b = req.body;
  if (id) {
    const existing = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Class not found');
  }
  const v = {
    type: TYPES.includes(b.type) ? b.type : 'academy',
    date: b.date,
    start_time: b.start_time || null,
    end_time: b.end_time || null,
    court_id: b.court_id ? Number(b.court_id) : null,
    coach_id: b.coach_id ? Number(b.coach_id) : null,
    category_id: b.category_id ? Number(b.category_id) : null,
    location: str(b.location, 80),
    title: str(b.title, 150),
    notes: str(b.notes),
  };
  const players = ids(b.players).slice(0, 40);
  // A class can be saved with just a date (even that defaults to today): the head coach fills in the rest later.
  if (!v.date) v.date = todayISO();
  if (!isDate(v.date)) throw new HttpError(400, 'Please pick a valid date');
  if (v.start_time && !isTime(v.start_time)) v.start_time = null;
  if (v.end_time && !isTime(v.end_time)) v.end_time = null;
  if (!v.start_time) v.end_time = null; // an end time alone means nothing
  if (v.start_time && (!v.end_time || v.end_time <= v.start_time)) { // no (or a wrong) end time: one slot long
    const [h, m] = v.start_time.split(':').map(Number);
    const e = Math.min(24 * 60, h * 60 + m + (getSettings().slot_minutes || 60));
    v.end_time = `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`;
  }
  if (v.category_id && !db.prepare('SELECT 1 FROM categories WHERE id = ?').get(v.category_id)) v.category_id = null;
  const okPlayer = db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'student'");
  if (players.some((pid) => !okPlayer.get(pid))) throw new HttpError(400, 'One of the members doesn’t exist');
  if (v.court_id && !db.prepare('SELECT 1 FROM courts WHERE id = ?').get(v.court_id)) v.court_id = null;
  if (v.coach_id && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role IN ('coach','subcoach')").get(v.coach_id)) throw new HttpError(400, 'Invalid coach');
  const drills = Array.isArray(b.drills) ? b.drills.slice(0, 60) : [];

  return tx(() => {
    const warning = checkConflicts(id, v);
    if (id) {
      db.prepare(`UPDATE plans SET type=?, date=?, start_time=?, end_time=?, court_id=?, coach_id=?, category_id=?, location=?, title=?, notes=? WHERE id=?`)
        .run(v.type, v.date, v.start_time, v.end_time, v.court_id, v.coach_id, v.category_id, v.location, v.title, v.notes, id);
      db.prepare('DELETE FROM plan_drills WHERE plan_id = ?').run(id);
      db.prepare('DELETE FROM plan_players WHERE plan_id = ?').run(id);
    } else {
      id = Number(db.prepare(`INSERT INTO plans (type, date, start_time, end_time, court_id, coach_id, category_id, location, title, notes, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(v.type, v.date, v.start_time, v.end_time, v.court_id, v.coach_id, v.category_id, v.location, v.title, v.notes, req.user.id).lastInsertRowid);
    }
    const insP = db.prepare('INSERT INTO plan_players (plan_id, user_id) VALUES (?,?)');
    for (const pid of players) insP.run(id, pid);
    const ins = db.prepare('INSERT INTO plan_drills (plan_id, drill_id, position, minutes, sets, reps, notes) VALUES (?,?,?,?,?,?,?)');
    drills.forEach((d, i) => {
      const drillId = Number(d.drill_id);
      if (!db.prepare('SELECT 1 FROM drills WHERE id = ?').get(drillId)) throw new HttpError(400, 'One of the drills no longer exists');
      ins.run(id, drillId, i, intOrNull(d.minutes, 600), intOrNull(d.sets, 100), str(d.reps, 60), str(d.notes, 1000));
    });
    return { ...readPlan(id), warning };
  });
}

router.post('/plans', headOnly, wrap((req) => savePlan(req, null)));
router.put('/plans/:id', headOnly, wrap((req) => savePlan(req, Number(req.params.id))));

// Duplicate to another date (optionally another court/time/coach/group)
router.post('/plans/:id/duplicate', headOnly, wrap((req) => {
  const p = readPlan(Number(req.params.id));
  if (!p) throw new HttpError(404, 'Class not found');
  const pick = (k) => (req.body[k] !== undefined ? req.body[k] : p[k]);
  req.body = {
    type: p.type, date: req.body.date, start_time: pick('start_time'), end_time: pick('end_time'), court_id: pick('court_id'),
    coach_id: pick('coach_id'), category_id: pick('category_id'), location: p.location, title: p.title, notes: p.notes,
    players: req.body.players !== undefined ? req.body.players : p.players.map((x) => x.id),
    drills: p.drills.map((d) => ({ drill_id: d.drill_id, minutes: d.minutes, sets: d.sets, reps: d.reps, notes: d.notes })),
  };
  return savePlan(req, null);
}));

router.delete('/plans/:id', headOnly, wrap((req) => {
  const p = db.prepare('SELECT * FROM plans WHERE id = ?').get(Number(req.params.id));
  if (!p) return { ok: true };
  db.prepare('DELETE FROM plans WHERE id = ?').run(p.id);
  return { ok: true };
}));

// Players to pick for private lessons / fitness sessions.
router.get('/students', headOnly, wrap(() => db.prepare(`SELECT u.id, u.name, u.username, u.player_type,
    (SELECT GROUP_CONCAT(category_id) FROM user_categories WHERE user_id = u.id) AS cats
  FROM users u WHERE u.role = 'student' AND u.active = 1 ORDER BY u.name`).all()
  .map((u) => ({ ...u, categories: u.cats ? u.cats.split(',').map(Number) : [], cats: undefined }))));

module.exports = router;
