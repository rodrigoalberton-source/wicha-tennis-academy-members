// What a member can see. Staff (head coach, coaches) see everything.
//
// Academy players don't have accounts. Every other account (role 'student' in the code, "Member" in the app) is a member:
// someone who trains outside the academy with a paid membership. Members only see private lessons and fitness, and only
// while their membership is active: the classes they're named in, the drills in those classes, and the fitness library.
const { db } = require('./db');
const { todayISO } = require('./util');

function memberAccess(userId) {
  const u = db.prepare(`SELECT u.role, u.membership_start, u.membership_end, mp.name AS plan_name, mp.includes, mp.price
    FROM users u LEFT JOIN membership_plans mp ON mp.id = u.membership_plan_id WHERE u.id = ?`).get(userId);
  if (!u || u.role !== 'student') return { member: false };
  const t = todayISO();
  const started = !u.membership_start || u.membership_start <= t;
  const notExpired = !u.membership_end || u.membership_end >= t;
  return {
    member: true,
    active: started && notExpired,
    status: !notExpired ? 'expired' : (!started ? 'not_started' : 'active'),
    types: String(u.includes ?? 'private,fitness').split(',').filter((x) => x === 'private' || x === 'fitness'),
    plan: u.plan_name || null,
    price: u.price || '',
    start: u.membership_start,
    end: u.membership_end,
  };
}

const typeList = (types) => types.map((t) => `'${t}'`).join(',') || "''";

// SQL condition on `plans p` + params. The head coach sees everything (callers skip the filter);
// a coach sees the classes the head coach assigned to them.
function planVisibility(user) {
  if (user.role === 'coach') return { sql: '1', params: [] };
  if (user.role === 'subcoach') return { sql: 'p.coach_id = ?', params: [user.id] };
  const m = memberAccess(user.id);
  if (!m.member || !m.active) return { sql: '0', params: [] };
  return {
    sql: `(p.type IN (${typeList(m.types)}) AND p.id IN (SELECT plan_id FROM plan_players WHERE user_id = ?))`,
    params: [user.id],
  };
}

// SQL condition on `drills d` + params. Staff can read the whole library (only the head coach edits it).
function drillVisibility(user) {
  if (user.role === 'coach' || user.role === 'subcoach') return { sql: '1', params: [] };
  const m = memberAccess(user.id);
  if (!m.member || !m.active) return { sql: '0', params: [] };
  const pv = planVisibility(user);
  const library = m.types.includes('fitness') ? ` OR (',' || d.types || ',') LIKE '%,fitness,%'` : '';
  return {
    sql: `(d.id IN (SELECT pd.drill_id FROM plan_drills pd JOIN plans p ON p.id = pd.plan_id WHERE ${pv.sql})${library})`,
    params: pv.params,
  };
}

module.exports = { memberAccess, planVisibility, drillVisibility };
