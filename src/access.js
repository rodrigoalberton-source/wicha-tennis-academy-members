// What a player can see. Staff see everything; these rules only apply to players (role 'student').
//
// - Academy players: classes for their groups + classes they're named in; drills for their groups + drills in those classes.
// - Members (outside the academy, paid membership): only private lessons and fitness, only while the membership is active.
//   Classes they're named in, plus fitness classes for their groups; drills in those classes + the fitness library.
const { db } = require('./db');
const { todayISO } = require('./util');

function memberAccess(userId) {
  const u = db.prepare(`SELECT u.player_type, u.membership_start, u.membership_end, u.membership_plan_id,
      mp.name AS plan_name, mp.includes, mp.price
    FROM users u LEFT JOIN membership_plans mp ON mp.id = u.membership_plan_id WHERE u.id = ?`).get(userId);
  if (!u || u.player_type !== 'member') return { member: false };
  const t = todayISO();
  const started = !u.membership_start || u.membership_start <= t;
  const notExpired = !u.membership_end || u.membership_end >= t;
  return {
    member: true,
    active: started && notExpired,
    status: !notExpired ? 'expired' : (!started ? 'not_started' : 'active'),
    types: String(u.includes ?? 'private,fitness').split(',').filter(Boolean),
    plan: u.plan_name || null,
    price: u.price || '',
    start: u.membership_start,
    end: u.membership_end,
  };
}

const typeList = (types) => types.map((t) => `'${t.replace(/[^a-z]/g, '')}'`).join(',') || "''";

// SQL condition on `plans p` + params, for a player.
function planVisibility(user) {
  const m = memberAccess(user.id);
  if (!m.member) {
    return {
      sql: `(p.category_id IN (SELECT category_id FROM user_categories WHERE user_id = ?)
        OR p.id IN (SELECT plan_id FROM plan_players WHERE user_id = ?))`,
      params: [user.id, user.id],
    };
  }
  if (!m.active) return { sql: '0', params: [] };
  return {
    sql: `(p.type IN (${typeList(m.types)}) AND (p.id IN (SELECT plan_id FROM plan_players WHERE user_id = ?)
      OR (p.type = 'fitness' AND p.category_id IN (SELECT category_id FROM user_categories WHERE user_id = ?))))`,
    params: [user.id, user.id],
  };
}

// SQL condition on `drills d` + params, for a player.
function drillVisibility(user) {
  const m = memberAccess(user.id);
  const pv = planVisibility(user);
  const inClasses = `d.id IN (SELECT pd.drill_id FROM plan_drills pd JOIN plans p ON p.id = pd.plan_id WHERE ${pv.sql})`;
  if (!m.member) {
    return {
      sql: `(d.id IN (SELECT dc.drill_id FROM drill_categories dc JOIN user_categories uc ON uc.category_id = dc.category_id WHERE uc.user_id = ?)
        OR ${inClasses})`,
      params: [user.id, ...pv.params],
    };
  }
  if (!m.active) return { sql: '0', params: [] };
  const library = m.types.includes('fitness') ? ` OR (',' || d.types || ',') LIKE '%,fitness,%'` : '';
  return { sql: `(${inClasses}${library})`, params: pv.params };
}

module.exports = { memberAccess, planVisibility, drillVisibility };
