// SQLite database (node:sqlite, built into Node >= 22.13: no native dependencies).
// The schema is managed with numbered MIGRATIONS: to change the database, append a new
// function to the end of `migrations` (never edit one that already ran in production).
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'app.db');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

const migrations = [
  // v1: initial schema
  () => db.exec(`
    CREATE TABLE users (
      id            INTEGER PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name          TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('coach','subcoach','student')),
      active        INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE sessions (
      token      TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

    CREATE TABLE categories (
      id          INTEGER PRIMARY KEY,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE user_categories (
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, category_id)
    );

    CREATE TABLE courts (
      id       INTEGER PRIMARY KEY,
      name     TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      active   INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE drills (
      id           INTEGER PRIMARY KEY,
      title        TEXT NOT NULL,
      objective    TEXT NOT NULL DEFAULT '',
      level        TEXT NOT NULL DEFAULT 'all',
      duration_min INTEGER,            -- suggested total duration
      sets         INTEGER,            -- sets
      reps         TEXT NOT NULL DEFAULT '',   -- reps per set (free text: "10", "20 shots", "45 s")
      rest_sec     INTEGER,            -- rest between sets, in seconds
      players      TEXT NOT NULL DEFAULT '',
      materials    TEXT NOT NULL DEFAULT '',
      setup        TEXT NOT NULL DEFAULT '',   -- setup / court positioning
      steps        TEXT NOT NULL DEFAULT '',   -- one step per line
      keys         TEXT NOT NULL DEFAULT '',   -- coaching keys, one per line
      variations   TEXT NOT NULL DEFAULT '',   -- progressions / variations, one per line
      errors       TEXT NOT NULL DEFAULT '',   -- common mistakes, one per line
      videos       TEXT NOT NULL DEFAULT '',   -- video links, one per line
      created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE drill_categories (
      drill_id    INTEGER NOT NULL REFERENCES drills(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      PRIMARY KEY (drill_id, category_id)
    );
    CREATE TABLE drill_images (
      id       INTEGER PRIMARY KEY,
      drill_id INTEGER NOT NULL REFERENCES drills(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      caption  TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0
    );

    -- A "plan" is a class/session: day, time, court, coach, group (category) and list of drills.
    CREATE TABLE plans (
      id          INTEGER PRIMARY KEY,
      date        TEXT NOT NULL,             -- YYYY-MM-DD
      start_time  TEXT,                      -- HH:MM (optional)
      end_time    TEXT,                      -- HH:MM (optional)
      court_id    INTEGER REFERENCES courts(id) ON DELETE SET NULL,
      coach_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      title       TEXT NOT NULL DEFAULT '',
      notes       TEXT NOT NULL DEFAULT '',
      created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX plans_date ON plans(date);
    CREATE TABLE plan_drills (
      id       INTEGER PRIMARY KEY,
      plan_id  INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
      drill_id INTEGER NOT NULL REFERENCES drills(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      minutes  INTEGER,           -- if empty, the drill's duration_min is used
      sets     INTEGER,           -- same for the drill's sets
      reps     TEXT NOT NULL DEFAULT '',
      notes    TEXT NOT NULL DEFAULT ''
    );
  `),
];

function migrate() {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = current; v < migrations.length; v++) {
    tx(() => {
      migrations[v]();
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

// ---------- Passwords (scrypt) ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(password, stored) {
  const [algo, saltHex, hashHex] = String(stored).split('$');
  if (algo !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

function tx(fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- Club settings ----------
const DEFAULT_SETTINGS = {
  app_name: process.env.APP_NAME || 'Wicha Tennis Academy',
  club_name: 'Coral Oaks Tennis Club',
  day_start: '17:00',
  day_end: '24:00',
  slot_minutes: '60',
};
function getSettings() {
  const s = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) s[r.key] = r.value;
  s.slot_minutes = Number(s.slot_minutes) || 60;
  return s;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

// First boot: default courts and the head coach user.
// One-time head coach password reset, applied once per id on startup (the 'admin_reset' setting remembers it).
// Used when the first-boot password was lost. Safe to delete once applied; to reset again, change the id and hash.
const ADMIN_RESET = { id: 'r1', hash: 'scrypt$6d2f3c644c171999032c5415392f1213$0c3e6d0f46ad3007c46a4531cfd3fea9c41d771beedb7e50f7402845c0deae10991d3630c9467d084d3a3ed2e180ccdb9c9ae1f47ac51ae20b0da465661954de' };
function applyAdminReset() {
  if (!ADMIN_RESET || getSettings().admin_reset === ADMIN_RESET.id) return;
  const coach = db.prepare("SELECT id FROM users WHERE role = 'coach' ORDER BY id LIMIT 1").get();
  if (!coach) return;
  tx(() => {
    db.prepare('UPDATE users SET password_hash = ?, active = 1 WHERE id = ?').run(ADMIN_RESET.hash, coach.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(coach.id);
    setSetting('admin_reset', ADMIN_RESET.id);
  });
  console.log('Head coach password was reset (ADMIN_RESET ' + ADMIN_RESET.id + ').');
}

function bootstrap() {
  if (db.prepare('SELECT COUNT(*) AS n FROM courts').get().n === 0) {
    const n = Number(process.env.COURTS) || 6;
    const ins = db.prepare('INSERT INTO courts (name, position) VALUES (?,?)');
    for (let i = 1; i <= n; i++) ins.run(`Court ${i}`, i);
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) { applyAdminReset(); return null; }
  const username = process.env.ADMIN_USER || 'coach';
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
  db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)')
    .run(username, process.env.ADMIN_NAME || 'Head Coach', hashPassword(password), 'coach');
  return { username, password };
}

migrate();

module.exports = { db, tx, hashPassword, verifyPassword, getSettings, setSetting, bootstrap, UPLOAD_DIR, DB_PATH };
