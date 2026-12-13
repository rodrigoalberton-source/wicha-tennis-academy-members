// Datos de ejemplo para probar: categorías, drills completos, 6 coaches, 1 alumno y clases de hoy/mañana.
// Uso: npm run seed   (no hace nada si ya hay drills cargados)
process.removeAllListeners('warning');
const { db, tx, hashPassword, bootstrap } = require('./src/db');

const admin = bootstrap();
if (db.prepare('SELECT COUNT(*) AS n FROM drills').get().n > 0) {
  console.log('Ya hay drills cargados; no se cargó nada.');
  process.exit(0);
}

const CATS = [['Mini tenis', 'Hasta 8 años'], ['Juveniles', '9 a 14 años'], ['Competencia', 'Jugadores de torneo'], ['Adultos', 'Recreativo e intermedio']];

const DRILLS = [
  { title: 'Ocho cruzado de derecha', objective: 'Consistencia y profundidad en la derecha cruzada', level: 'intermedio', duration_min: 12,
    sets: 3, reps: '20 golpes seguidos', rest_sec: 60, players: '2', materials: 'Canasto de pelotas', cats: [2, 3, 4],
    setup: 'Ambos jugadores en la línea de base, en diagonal (derecha contra derecha).',
    steps: 'Pelotear derecha cruzada\nPasar la pelota 1 m por arriba de la red\nContar golpes seguidos sin error\nSi se erra, la cuenta vuelve a 0',
    keys: 'Split-step cuando el rival impacta\nPreparación temprana\nTerminar el swing por arriba del hombro',
    errors: 'Pegar plano y a la red\nQuedarse parado después de pegar', variations: 'Agregar un objetivo en el fondo (cono)\nAlternar una cruzada y una paralela' },
  { title: 'Saque a zonas', objective: 'Precisión de saque: T, cuerpo y abierto', level: 'todos', duration_min: 15, sets: 3, reps: '10 saques por zona', rest_sec: 45,
    players: '1–4', materials: 'Conos o aros, canasto', cats: [2, 3, 4], setup: '3 conos en cada cuadro de saque: T, cuerpo y abierto.',
    steps: 'Series de 10 saques a la T\nSeries de 10 al cuerpo\nSeries de 10 abiertos\nAnotar los aciertos de cada serie',
    keys: 'Lanzamiento siempre al mismo lugar\nPronación al impactar', errors: 'Lanzar la pelota detrás de la cabeza' },
  { title: 'Split-step con semáforo', objective: 'Timing del split-step y primera reacción', level: 'principiante', duration_min: 8, sets: 4, reps: '45 s', rest_sec: 30,
    players: 'Grupo', materials: 'Sin materiales', cats: [1, 2], setup: 'Alumnos en fila sobre la línea de base, coach en la red.',
    steps: 'El coach dice "amarillo": split-step\n"Verde": salir a la derecha\n"Rojo": salir a la izquierda\nAumentar la velocidad cada serie',
    keys: 'Caer sobre la punta de los pies\nRodillas flexionadas' },
  { title: 'Volea – pared humana', objective: 'Manos rápidas en la red', level: 'intermedio', duration_min: 10, sets: 4, reps: '2 min', rest_sec: 30,
    players: '2', materials: 'Pelotas', cats: [2, 3], setup: 'Un jugador en la red y otro en la línea de saque.',
    steps: 'Voleas continuas sin pique\nRotar cada 2 minutos', keys: 'Raqueta adelante del cuerpo\nGolpe corto, sin swing' },
  { title: 'Punto de 3 golpes', objective: 'Construir el punto: saque + 1 + ataque', level: 'competencia', duration_min: 20, reps: 'Al mejor de 10 puntos',
    players: '2', materials: 'Pelotas', cats: [3], steps: 'Se juega el punto completo\nSolo vale si el sacador ataca en el tercer golpe\nPunto doble si gana en la red' },
  { title: 'Juego del caracol', objective: 'Coordinación y control con raqueta', level: 'principiante', duration_min: 10, sets: 3, reps: '1 vuelta al circuito',
    players: 'Grupo', materials: 'Pelotas de espuma, conos', cats: [1], steps: 'Llevar la pelota sobre la raqueta por un circuito de conos\nSi se cae, volver al cono anterior' },
];

tx(() => {
  const catIds = CATS.map(([n, d]) => Number(db.prepare('INSERT INTO categories (name, description) VALUES (?,?)').run(n, d).lastInsertRowid));
  const cols = ['title', 'objective', 'level', 'duration_min', 'sets', 'reps', 'rest_sec', 'players', 'materials', 'setup', 'steps', 'keys', 'errors', 'variations'];
  const drillIds = DRILLS.map((d) => {
    const id = Number(db.prepare(`INSERT INTO drills (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
      .run(...cols.map((c) => d[c] ?? (['duration_min', 'sets', 'rest_sec'].includes(c) ? null : ''))).lastInsertRowid);
    d.cats.forEach((ci) => db.prepare('INSERT INTO drill_categories VALUES (?,?)').run(id, catIds[ci - 1]));
    return id;
  });

  const user = (username, name, role, cats = []) => {
    const id = Number(db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)').run(username, name, hashPassword('demo123'), role).lastInsertRowid);
    cats.forEach((ci) => db.prepare('INSERT INTO user_categories VALUES (?,?)').run(id, catIds[ci - 1]));
    return id;
  };
  const headCoach = db.prepare("SELECT id FROM users WHERE role = 'coach' ORDER BY id LIMIT 1").get().id;
  const coaches = [headCoach, ...['Ana', 'Bruno', 'Carla', 'Diego', 'Elena'].map((n) => user(n.toLowerCase(), `${n} (demo)`, 'subcoach'))];
  user('alumno', 'Alumno Demo', 'student', [2]);

  const courts = db.prepare('SELECT id FROM courts ORDER BY position').all().map((c) => c.id);
  const iso = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const plan = (day, start, end, court, coach, cat, title, notes, list) => {
    const id = Number(db.prepare('INSERT INTO plans (date, start_time, end_time, court_id, coach_id, category_id, title, notes, created_by) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(iso(day), start, end, courts[court - 1], coaches[coach - 1], catIds[cat - 1], title, notes, headCoach).lastInsertRowid);
    list.forEach(([di, min, n], i) => db.prepare('INSERT INTO plan_drills (plan_id, drill_id, position, minutes, notes) VALUES (?,?,?,?,?)').run(id, drillIds[di - 1], i, min, n || ''));
  };
  plan(0, '17:00', '18:00', 1, 2, 1, 'Mini tenis – coordinación', '', [[3, 8], [6, 10]]);
  plan(0, '17:00', '18:30', 2, 3, 2, 'Derecha + saque', 'Traer agua y gorra. Foco: profundidad.', [[3, 8], [1, 15, '20 seguidas para pasar'], [2, 15, 'Solo zona T']]);
  plan(0, '18:00', '19:00', 1, 4, 2, 'Red y voleas', '', [[3, 5], [4, 15, 'Rotar cada 2 min']]);
  plan(0, '18:30', '20:30', 3, 1, 3, 'Patrones de saque', 'Torneo el sábado: trabajar primer saque.', [[2, 15], [5, 25, 'Al mejor de 10 puntos']]);
  plan(0, '19:00', '20:00', 5, 5, 4, 'Adultos intermedio', '', [[1, 15], [4, 10]]);
  plan(0, '20:00', '21:00', 6, 6, 4, 'Adultos – saque', '', [[2, 20]]);
  plan(1, '17:00', '18:00', 2, 3, 2, 'Juveniles – consistencia', '', [[1, 20], [4, 10]]);
});

console.log('Datos de ejemplo cargados.');
console.log('Usuarios demo (contraseña demo123): ana, bruno, carla, diego, elena (coaches) y alumno');
if (admin) console.log(`Coach principal: ${admin.username} / ${admin.password}`);
