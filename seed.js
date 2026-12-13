// Carga datos de ejemplo (categorías, drills, usuarios demo y planes de esta semana).
// Uso: npm run seed   (solo si la base está vacía de drills)
const { db, hashPassword, tx, ensureAdmin } = require('./db');

const admin = ensureAdmin();
if (db.prepare('SELECT COUNT(*) AS n FROM drills').get().n > 0) {
  console.log('Ya hay drills cargados; no se cargó nada.');
  process.exit(0);
}

const cats = [
  ['Mini tenis', 'Hasta 8 años'], ['Juveniles', '9 a 14 años'],
  ['Competencia', 'Jugadores de torneo'], ['Adultos', 'Recreativo e intermedio'],
];
const drills = [
  ['Ocho cruzado de derecha', 'Consistencia y profundidad en la derecha cruzada', 'intermedio', 10, '2', 'Canasto de pelotas',
    'Los dos jugadores pelotean derecha cruzada pasando la pelota por arriba de la red con margen.\n\nVariante: contar 20 seguidas sin error; si se erra, vuelve a 0.', [2, 3, 4]],
  ['Saque a zonas', 'Precisión de saque en T, cuerpo y abierto', 'todos', 15, '1–4', 'Conos o aros, canasto',
    'Colocar 3 conos en cada cuadro de saque. Series de 10 saques apuntando a cada zona. Anotar aciertos.', [2, 3, 4]],
  ['Split-step con semáforo', 'Timing del split-step y primera reacción', 'principiante', 8, 'Grupo', 'Sin materiales',
    'El coach dice "amarillo" = split-step, "verde" = salir a la derecha, "rojo" = izquierda. Aumentar la velocidad.', [1, 2]],
  ['Volea – pared humana', 'Manos rápidas en la red', 'intermedio', 10, '2', 'Pelotas',
    'Un jugador en la red, otro en la línea de saque. Voleas continuas sin pique. Rotar cada 2 minutos.', [2, 3]],
  ['Punto de 3 golpes', 'Construir el punto: saque + 1 + ataque', 'competencia', 20, '2', 'Pelotas',
    'Se juega el punto pero solo vale si el sacador ataca en el tercer golpe. Puntos dobles si gana en la red.', [3]],
  ['Juego del caracol', 'Coordinación y control con raqueta', 'principiante', 10, 'Grupo', 'Pelotas de espuma, conos',
    'Los chicos llevan la pelota sobre la raqueta por un circuito de conos sin que se caiga.', [1]],
];

tx(() => {
  const catIds = cats.map(([n, d]) => Number(db.prepare('INSERT INTO categories (name, description) VALUES (?,?)').run(n, d).lastInsertRowid));
  const ins = db.prepare('INSERT INTO drills (title, objective, level, duration_min, players, materials, description) VALUES (?,?,?,?,?,?,?)');
  const drillIds = drills.map(([t, o, l, m, p, mat, desc, dc]) => {
    const id = Number(ins.run(t, o, l, m, p, mat, desc).lastInsertRowid);
    dc.forEach((ci) => db.prepare('INSERT INTO drill_categories VALUES (?,?)').run(id, catIds[ci - 1]));
    return id;
  });

  const user = (u, n, role, cs) => {
    const id = Number(db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)').run(u, n, hashPassword('demo123'), role).lastInsertRowid);
    cs.forEach((ci) => db.prepare('INSERT INTO user_categories VALUES (?,?)').run(id, catIds[ci - 1]));
  };
  user('subcoach', 'Sub Coach Demo', 'subcoach', []);
  user('alumno', 'Alumno Demo', 'student', [2]);

  const today = new Date();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const plan = (offset, cat, title, notes, list) => {
    const d = new Date(today); d.setDate(d.getDate() + offset);
    const id = Number(db.prepare('INSERT INTO plans (date, title, notes, category_id) VALUES (?,?,?,?)').run(iso(d), title, notes, catIds[cat - 1]).lastInsertRowid);
    list.forEach(([di, min, n], i) => db.prepare('INSERT INTO plan_drills (plan_id, drill_id, position, minutes, notes) VALUES (?,?,?,?,?)').run(id, drillIds[di - 1], i, min, n));
  };
  plan(0, 2, 'Derecha + saque', 'Traer agua y gorra. Foco: profundidad.', [[3, 8, ''], [1, 15, '20 seguidas para pasar'], [2, 15, 'Solo zona T']]);
  plan(2, 2, 'Red y voleas', '', [[3, 5, ''], [4, 15, 'Rotar cada 2 min']]);
  plan(1, 3, 'Patrones de saque', '', [[2, 15, ''], [5, 25, 'Al mejor de 10 puntos']]);
});

console.log('Datos de ejemplo cargados.');
console.log('Usuarios demo (contraseña demo123): subcoach, alumno');
if (admin) console.log(`Coach: ${admin.username} / ${admin.password}`);
