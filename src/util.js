// Shared helpers for the routes.
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Wraps a handler: if it returns a value, it is sent as JSON; errors go to the central error handler.
const wrap = (fn) => (req, res, next) => {
  try { const r = fn(req, res, next); if (r !== undefined) res.json(r); } catch (e) { next(e); }
};

const str = (v, max = 5000) => (v == null ? '' : String(v).trim().slice(0, max));
const intOrNull = (v, max = 100000) => {
  if (v === '' || v == null) return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};
const ids = (arr) => (Array.isArray(arr) ? [...new Set(arr.map(Number).filter(Number.isInteger))] : []);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(s);

const ROLES = ['coach', 'subcoach', 'student']; // coach = head coach, subcoach = staff coach
const STAFF = ['coach', 'subcoach'];
const LEVELS = ['all', 'beginner', 'intermediate', 'advanced', 'competition'];
const TYPES = ['academy', 'private', 'fitness'];
const FOCUS = ['speed', 'agility', 'power', 'strength', 'endurance', 'footwork', 'core', 'mobility', 'recovery', 'technique', 'tactics'];
const PLACES = ['court', 'gym', 'outdoor', 'home'];
// Keeps only allowed values from an array or comma list, returns "a,b".
const pickList = (v, allowed) => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim().toLowerCase()))]
  .filter((x) => allowed.includes(x)).join(',');
const PLAYER_TYPES = ['academy', 'member'];
// Today in the club's time zone (Miami), YYYY-MM-DD. Membership expiry is checked against this.
const TZ = process.env.CLUB_TZ || 'America/New_York';
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isStaff = (u) => !!u && STAFF.includes(u.role);

module.exports = { HttpError, wrap, str, intOrNull, ids, isDate, isTime, ROLES, STAFF, LEVELS, TYPES, FOCUS, PLACES, PLAYER_TYPES, pickList, todayISO, isStaff };
