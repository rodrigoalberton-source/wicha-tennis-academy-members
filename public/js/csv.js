// Lectura de planillas (CSV de Excel/Google Sheets o celdas pegadas) para importar drills.

// Parser CSV (RFC 4180): comillas, comillas dobles escapadas y saltos de línea dentro de celdas.
// Detecta el separador: tab (celdas pegadas), ';' (Excel en español) o ','.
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

// Encabezados aceptados (en minúscula, sin acentos) → campo del drill
const ALIASES = {
  title: ['nombre', 'titulo', 'drill', 'ejercicio', 'title', 'name'],
  objective: ['objetivo', 'objective'],
  level: ['nivel', 'level'],
  duration_min: ['duracion_min', 'duracion', 'minutos', 'tiempo', 'duration', 'duration_min'],
  sets: ['series', 'sets'],
  reps: ['repeticiones', 'reps', 'repeticiones_por_serie'],
  rest_sec: ['descanso_seg', 'descanso', 'rest', 'rest_sec'],
  players: ['jugadores', 'players'],
  materials: ['materiales', 'material', 'materials'],
  setup: ['organizacion', 'ubicacion', 'setup'],
  steps: ['pasos', 'paso_a_paso', 'descripcion', 'explicacion', 'steps', 'description'],
  keys: ['claves', 'claves_tecnicas', 'keys'],
  errors: ['errores', 'errores_comunes', 'errors'],
  variations: ['variantes', 'progresiones', 'variations'],
  videos: ['videos', 'video', 'links', 'link'],
  categories: ['categorias', 'categoria', 'categories'],
};
const MULTILINE = ['steps', 'keys', 'errors', 'variations', 'videos', 'setup'];
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/[\s()-]+/g, '_').replace(/_+$/, '');

export function rowsToDrills(rows) {
  if (rows.length < 2) throw new Error('No encontré filas: tiene que haber una fila de títulos y al menos un drill.');
  const header = rows[0].map(norm);
  const map = header.map((h) => Object.keys(ALIASES).find((f) => ALIASES[f].includes(h)) || null);
  if (!map.includes('title')) throw new Error('Falta la columna "nombre" en la primera fila.');
  return rows.slice(1).map((r) => {
    const d = {};
    map.forEach((f, i) => {
      if (!f || r[i] == null) return;
      let v = r[i].trim();
      if (MULTILINE.includes(f)) v = v.split(/\s*\|\s*|\r?\n/).map((s) => s.trim()).filter(Boolean).join('\n');
      d[f] = v;
    });
    return d;
  }).filter((d) => d.title);
}

export const TEMPLATE_CSV = [
  'nombre;objetivo;nivel;categorias;duracion_min;series;repeticiones;descanso_seg;jugadores;materiales;organizacion;pasos;claves;errores;variantes;videos',
  'Ocho cruzado de derecha;Consistencia y profundidad en la derecha cruzada;intermedio;Juveniles; Adultos;10;3;20 golpes;60;2;Canasto;Ambos en la línea de base, cancha cruzada;'
    + 'Pelotear derecha cruzada|Pasar 1 m por arriba de la red|Contar golpes seguidos;Split-step en cada golpe|Terminar el swing arriba;Pegar plano y a la red;Agregar revés cruzado|Objetivo en el fondo;https://www.instagram.com/reel/XXXXXXXX/',
].join('\r\n').replace('Juveniles; Adultos', '"Juveniles, Adultos"');
