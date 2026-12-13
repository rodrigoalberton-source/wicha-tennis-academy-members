// Sample data for testing: groups, complete drills, 6 coaches, 1 player and classes for today/tomorrow.
// Usage: npm run seed   (does nothing if drills already exist)
process.removeAllListeners('warning');
const { db, tx, hashPassword, bootstrap } = require('./src/db');

const admin = bootstrap();
if (db.prepare('SELECT COUNT(*) AS n FROM drills').get().n > 0) {
  console.log('Drills already exist; nothing was loaded.');
  process.exit(0);
}

const GROUPS = [['Junior Development', 'Ages 8–12'], ['Juniors', 'Ages 12–16'], ['High Performance', 'Tournament, college and pro track'], ['Adults', 'Adult training']];

const DRILLS = [
  { title: 'Crosscourt forehand rally', objective: 'Consistency and depth on the crosscourt forehand', level: 'intermediate', duration_min: 12,
    sets: 3, reps: '20 shots in a row', rest_sec: 60, players: '2', materials: 'Ball basket', groups: [2, 3, 4], types: 'academy,private',
    setup: 'Both players on the baseline, crosscourt (forehand to forehand).',
    steps: 'Rally forehand crosscourt\nClear the net by about 3 feet\nCount consecutive shots without a miss\nOn a miss, the count goes back to 0',
    keys: 'Split-step as the opponent makes contact\nEarly preparation\nFinish the swing above the shoulder',
    errors: 'Hitting flat into the net\nStanding still after the shot', variations: 'Add a target near the baseline (cone)\nAlternate one crosscourt and one down the line' },
  { title: 'Serve to targets', objective: 'Serve accuracy: T, body and wide', level: 'all', duration_min: 15, sets: 3, reps: '10 serves per target', rest_sec: 45,
    players: '1–4', materials: 'Cones or rings, ball basket', groups: [2, 3, 4], types: 'academy,private', setup: '3 cones in each service box: T, body and wide.',
    steps: 'Sets of 10 serves to the T\nSets of 10 to the body\nSets of 10 out wide\nRecord the hits for each set',
    keys: 'Toss to the same spot every time\nPronate at contact', errors: 'Tossing behind the head' },
  { title: 'Traffic-light split-step', objective: 'Split-step timing and first-step reaction', level: 'beginner', duration_min: 8, sets: 4, reps: '45 s', rest_sec: 30,
    players: 'Group', materials: 'None', groups: [1, 2], types: 'academy,fitness', focus: 'footwork,agility', places: 'court', setup: 'Players in a line on the baseline, coach at the net.',
    steps: 'Coach calls "yellow": split-step\n"Green": move right\n"Red": move left\nSpeed up every set',
    keys: 'Land on the balls of your feet\nKnees bent' },
  { title: 'Volley wall', objective: 'Quick hands at the net', level: 'intermediate', duration_min: 10, sets: 4, reps: '2 min', rest_sec: 30,
    players: '2', materials: 'Balls', groups: [2, 3], types: 'academy,private', setup: 'One player at the net, the other on the service line.',
    steps: 'Continuous volleys, no bounce\nSwitch every 2 minutes', keys: 'Racket out in front\nShort punch, no swing' },
  { title: '3-shot point', objective: 'Build the point: serve + 1 + attack', level: 'competition', duration_min: 20, reps: 'First to 10 points',
    players: '2', materials: 'Balls', groups: [3], types: 'academy,private', steps: 'Play the full point\nOnly counts if the server attacks on the third shot\nDouble points for winning at the net' },
  { title: 'Snail race', objective: 'Coordination and racket control', level: 'beginner', duration_min: 10, sets: 3, reps: '1 lap of the course',
    players: 'Group', materials: 'Foam balls, cones', groups: [1], types: 'academy', steps: 'Carry the ball on the racket through a cone course\nIf it falls, go back to the previous cone' },
  { title: '5-10-5 pro agility shuttle', objective: 'Change of direction and acceleration', level: 'all', duration_min: 10, sets: 6, reps: '1 shuttle', rest_sec: 60,
    players: '1+', materials: '3 cones', groups: [2, 3], types: 'fitness', focus: 'agility,speed', places: 'court,outdoor,gym',
    setup: '3 cones in a line, 5 yards apart.', steps: 'Start at the middle cone\nSprint 5 yards right, touch the line\nSprint 10 yards left, touch the line\nSprint 5 yards back through the middle',
    keys: 'Stay low on the turns\nPlant with the outside foot', errors: 'Rounding the turns\nStanding up between cones' },
  { title: 'Medicine ball rotational throw', objective: 'Rotational power for forehand and backhand', level: 'intermediate', duration_min: 12, sets: 3, reps: '8 per side', rest_sec: 60,
    players: '1–2', materials: '2–4 kg medicine ball, wall', groups: [3], types: 'fitness', focus: 'power,core', places: 'gym,outdoor',
    steps: 'Stand sideways to the wall, ball at the hip\nLoad the back leg\nRotate hips first, then shoulders, and throw\nCatch and repeat; switch sides',
    keys: 'Power comes from the legs and hips\nKeep the arms long', errors: 'Throwing with the arms only' },
  { title: 'Lateral band walks', objective: 'Hip strength and stable lateral movement', level: 'all', duration_min: 8, sets: 3, reps: '15 steps each way', rest_sec: 30,
    players: '1+', materials: 'Mini band', groups: [1, 2, 3, 4], types: 'fitness', focus: 'strength,footwork', places: 'gym,home,court',
    steps: 'Band above the knees\nHalf squat, feet hip-width\nStep sideways keeping tension on the band', keys: 'Knees out\nChest up' },
  { title: 'Post-match mobility flow', objective: 'Recover faster after training', level: 'all', duration_min: 10, reps: '45 s per position',
    players: '1+', materials: 'Mat', groups: [2, 3, 4], types: 'fitness', focus: 'mobility,recovery', places: 'home,gym',
    steps: "World's greatest stretch\nHip 90/90\nThoracic rotations\nCalf and hamstring stretch" },
];

tx(() => {
  const groupIds = GROUPS.map(([n, d]) => Number(db.prepare('INSERT INTO categories (name, description) VALUES (?,?)').run(n, d).lastInsertRowid));
  const cols = ['title', 'objective', 'level', 'duration_min', 'sets', 'reps', 'rest_sec', 'players', 'materials', 'setup', 'steps', 'keys', 'errors', 'variations', 'types', 'focus', 'places'];
  const drillIds = DRILLS.map((d) => {
    const id = Number(db.prepare(`INSERT INTO drills (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
      .run(...cols.map((c) => d[c] ?? (['duration_min', 'sets', 'rest_sec'].includes(c) ? null : ''))).lastInsertRowid);
    d.groups.forEach((gi) => db.prepare('INSERT INTO drill_categories VALUES (?,?)').run(id, groupIds[gi - 1]));
    return id;
  });

  const user = (username, name, role, groups = []) => {
    const n = db.prepare('SELECT COUNT(*) AS n FROM users').get().n; // fake 555 numbers, reserved for fiction
    const id = Number(db.prepare('INSERT INTO users (username, name, password_hash, role, phone, email) VALUES (?,?,?,?,?,?)')
      .run(username, name, hashPassword('demo123'), role, `(305) 555-01${String(10 + n).padStart(2, '0')}`, `${username}@example.com`).lastInsertRowid);
    groups.forEach((gi) => db.prepare('INSERT INTO user_categories VALUES (?,?)').run(id, groupIds[gi - 1]));
    return id;
  };
  const headCoach = db.prepare("SELECT id FROM users WHERE role = 'coach' ORDER BY id LIMIT 1").get().id;
  const coaches = [headCoach, ...['Ana', 'Bruno', 'Carla', 'Diego', 'Elena'].map((n) => user(n.toLowerCase(), `${n} (demo)`, 'subcoach'))];
  // Members: people from outside the academy (academy players don't have accounts)
  const player = user('player', 'Demo Player', 'student');
  const sofia = user('sofia', 'Sofia (demo)', 'student');
  // Memberships: players from outside the academy (private lessons + fitness only)
  const mplan = (name, includes, price, months, description) => Number(db.prepare('INSERT INTO membership_plans (name, includes, price, months, description) VALUES (?,?,?,?,?)')
    .run(name, includes, price, months, description).lastInsertRowid);
  const pfPlan = mplan('Private + Fitness', 'private,fitness', '$400 / month', 1, '4 private lessons + fitness sessions');
  mplan('Fitness only', 'fitness', '$150 / month', 1, 'Fitness sessions and the fitness library');
  mplan('Private lessons – 3 months', 'private', '$1,100', 3, '12 private lessons');
  const dayISO = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  db.prepare("UPDATE users SET player_type = 'member', membership_plan_id = ?, membership_start = ?, membership_end = ? WHERE id IN (?, ?)").run(pfPlan, dayISO(-3), dayISO(27), player, sofia);
  const member = user('member', 'Mark Member (demo)', 'student');
  db.prepare("UPDATE users SET player_type = 'member', membership_plan_id = ?, membership_start = ?, membership_end = ? WHERE id = ?").run(pfPlan, dayISO(-25), dayISO(5), member);
  const lapsed = user('lapsed', 'Laura Expired (demo)', 'student');
  db.prepare("UPDATE users SET player_type = 'member', membership_plan_id = ?, membership_start = ?, membership_end = ? WHERE id = ?").run(pfPlan, dayISO(-40), dayISO(-10), lapsed);

  const courts = db.prepare('SELECT id FROM courts ORDER BY position').all().map((c) => c.id);
  const iso = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const plan = (day, start, end, court, coach, group, title, notes, list, extra = {}) => {
    const id = Number(db.prepare('INSERT INTO plans (type, date, start_time, end_time, court_id, coach_id, category_id, location, title, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(extra.type || 'academy', iso(day), start, end, court ? courts[court - 1] : null, coaches[coach - 1], group ? groupIds[group - 1] : null,
        extra.location || '', title, notes, headCoach).lastInsertRowid);
    (extra.players || []).forEach((u) => db.prepare('INSERT INTO plan_players VALUES (?,?)').run(id, u));
    list.forEach(([di, min, n], i) => db.prepare('INSERT INTO plan_drills (plan_id, drill_id, position, minutes, notes) VALUES (?,?,?,?,?)').run(id, drillIds[di - 1], i, min, n || ''));
  };
  plan(0, '17:00', '18:00', 1, 2, 1, 'Junior Development – coordination', '', [[3, 8], [6, 10]]);
  plan(0, '17:00', '18:30', 2, 3, 2, 'Forehand + serve', 'Bring water and a hat. Focus: depth.', [[3, 8], [1, 15, '20 in a row to move on'], [2, 15, 'T target only']]);
  plan(0, '18:00', '19:00', 1, 4, 2, 'Net play & volleys', '', [[3, 5], [4, 15, 'Switch every 2 min']]);
  plan(0, '18:30', '20:30', 3, 1, 3, 'Serve patterns', 'Tournament on Saturday: work on first serve.', [[2, 15], [5, 25, 'First to 10 points']]);
  plan(0, '19:00', '20:00', 5, 5, 4, 'Adults intermediate', '', [[1, 15], [4, 10]]);
  plan(0, '20:00', '21:00', 6, 6, 4, 'Adults – serve', '', [[2, 20]]);
  plan(1, '17:00', '18:00', 2, 3, 2, 'Juniors – consistency', '', [[1, 20], [4, 10]]);
  // private lessons and fitness
  plan(0, '17:00', '18:00', 4, 6, null, '', 'Work on the second serve.', [[2, 25], [1, 20]], { type: 'private', players: [player] });
  plan(0, '20:00', '21:00', 4, 2, null, 'Sofia – match prep', '', [[5, 30], [2, 20]], { type: 'private', players: [sofia] });
  plan(0, '17:00', '18:00', null, 5, 3, 'High Performance – speed & power', 'Gym first, then court 6 if free.', [[7, 10], [8, 12], [9, 8], [10, 10]], { type: 'fitness', location: 'Gym' });
  plan(0, '19:00', '20:00', 2, 4, null, 'Mark – private lesson', 'Member (outside the academy).', [[1, 25], [4, 20]], { type: 'private', players: [member] });
  plan(1, '07:00', '07:45', null, 5, null, 'Mark – conditioning', '', [[7, 10], [8, 12], [10, 10]], { type: 'fitness', location: 'Gym', players: [member] });
  plan(0, '18:00', '18:45', null, 5, null, 'Members – conditioning', '', [[7, 10], [9, 8], [10, 10]], { type: 'fitness', location: 'Gym', players: [player, sofia] });
  plan(1, '18:00', '18:45', null, 5, 2, 'Juniors – agility', '', [[3, 8], [7, 10], [9, 8]], { type: 'fitness', location: 'Court side' });
  // a coach's feedback on a class (shows up in Club → Feedback)
  db.prepare(`INSERT INTO plan_comments (plan_id, drill_id, user_id, kind, body)
    SELECT p.id, (SELECT drill_id FROM plan_drills WHERE plan_id = p.id ORDER BY position DESC LIMIT 1), p.coach_id, 'skipped', 'Ran out of time: the court opened 15 min late.'
    FROM plans p WHERE p.title = 'Net play & volleys'`).run();
});

console.log('Sample data loaded.');
console.log('Demo users (password demo123): ana, bruno, carla, diego, elena (coaches), members player, sofia, member (expires in 5 days) and lapsed (expired)');
if (admin) console.log(`Head coach: ${admin.username} / ${admin.password}`);
