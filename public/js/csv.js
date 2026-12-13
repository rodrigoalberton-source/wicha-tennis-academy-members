// Reads spreadsheets (CSV from Excel/Google Sheets, or pasted cells) to import drills.

// CSV parser (RFC 4180): quotes, escaped double quotes and line breaks inside cells.
// Detects the delimiter: tab (pasted cells), ';' (Excel in some locales) or ','.
export function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = ['\t', ';', ','].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// Accepted headers (lowercase, no accents) → drill field. Spanish headers also work.
const ALIASES = {
  title: ['name', 'title', 'drill', 'exercise', 'nombre', 'titulo', 'ejercicio'],
  objective: ['objective', 'goal', 'objetivo'],
  level: ['level', 'nivel'],
  duration_min: ['duration_min', 'duration', 'minutes', 'time', 'duracion_min', 'duracion', 'minutos'],
  sets: ['sets', 'series'],
  reps: ['reps', 'repetitions', 'reps_per_set', 'repeticiones'],
  rest_sec: ['rest_sec', 'rest', 'rest_seconds', 'descanso_seg', 'descanso'],
  players: ['players', 'jugadores'],
  materials: ['equipment', 'materials', 'materiales'],
  setup: ['setup', 'court_setup', 'positioning', 'organizacion'],
  steps: ['steps', 'step_by_step', 'description', 'instructions', 'pasos', 'descripcion'],
  keys: ['keys', 'coaching_keys', 'coaching_points', 'claves'],
  errors: ['mistakes', 'common_mistakes', 'errors', 'errores'],
  variations: ['variations', 'progressions', 'variantes'],
  videos: ['videos', 'video', 'links', 'link'],
  categories: ['groups', 'group', 'categories', 'category', 'categorias'],
  types: ['type', 'types', 'training_type', 'tipo', 'tipos'],
  focus: ['focus', 'foco', 'enfoque'],
  places: ['where', 'place', 'places', 'location', 'lugar', 'donde'],
};
// Words people may type in the type / focus / where columns -> stored values
const VALUE_ALIASES = {
  types: { academy: 'academy', group: 'academy', clinic: 'academy', academia: 'academy', grupal: 'academy', private: 'private', privada: 'private', 'private lesson': 'private', individual: 'private', fitness: 'fitness', gym: 'fitness', gimnasio: 'fitness', conditioning: 'fitness', fisico: 'fitness', 'preparacion fisica': 'fitness' },
  focus: { velocidad: 'speed', agilidad: 'agility', potencia: 'power', fuerza: 'strength', resistencia: 'endurance', 'juego de pies': 'footwork', movilidad: 'mobility', recuperacion: 'recovery', tecnica: 'technique', tactica: 'tactics' },
  places: { cancha: 'court', gimnasio: 'gym', 'aire libre': 'outdoor', afuera: 'outdoor', casa: 'home' },
};
const LEVEL_ALIASES = { principiante: 'beginner', intermedio: 'intermediate', avanzado: 'advanced', competencia: 'competition', todos: 'all' };
const MULTILINE = ['steps', 'keys', 'errors', 'variations', 'videos', 'setup'];
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/[\s()-]+/g, '_').replace(/_+$/, '');

export function rowsToDrills(rows) {
  if (rows.length < 2) throw new Error('No rows found: there must be a header row and at least one drill.');
  const header = rows[0].map(norm);
  const map = header.map((h) => Object.keys(ALIASES).find((f) => ALIASES[f].includes(h)) || null);
  if (!map.includes('title')) throw new Error('The "name" column is missing from the first row.');
  return rows.slice(1).map((r) => {
    const d = {};
    map.forEach((f, i) => {
      if (!f || r[i] == null) return;
      let v = r[i].trim();
      if (MULTILINE.includes(f)) v = v.split(/\s*\|\s*|\r?\n/).map((s) => s.trim()).filter(Boolean).join('\n');
      if (f === 'level') v = LEVEL_ALIASES[v.toLowerCase()] || v.toLowerCase();
      if (VALUE_ALIASES[f]) {
        v = v.split(/[,;|/]/).map((x) => x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
          .filter(Boolean).map((x) => VALUE_ALIASES[f][x] || x).join(',');
      }
      d[f] = v;
    });
    return d;
  }).filter((d) => d.title);
}

export const TEMPLATE_CSV = [
  'name,type,objective,level,groups,duration_min,sets,reps,rest_sec,players,equipment,setup,steps,keys,mistakes,variations,videos,focus,where',
  'Crosscourt forehand rally,"academy, private",Consistency and depth on the crosscourt forehand,intermediate,"Juniors, Adults",10,3,20 shots,60,2,Ball basket,"Both players on the baseline, crosscourt",'
    + 'Rally forehand crosscourt|Clear the net by about 3 feet|Count consecutive shots,Split-step on every shot|Finish the swing high,Hitting flat into the net,'
    + 'Add a target near the baseline|Alternate crosscourt and down the line,https://www.instagram.com/reel/XXXXXXXX/,,',
  'Lateral band walks,fitness,Hip strength for lateral movement,all,"Juniors, Adults",8,3,15 steps each way,30,1+,Mini band,,'
    + 'Band above the knees|Half squat|Step sideways keeping tension,Knees out|Chest up,,,,"strength, footwork","gym, home, court"',
].join('\r\n');
