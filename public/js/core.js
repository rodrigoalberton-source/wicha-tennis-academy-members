// Núcleo compartido: estado, llamadas a la API, helpers de HTML, fechas y videos.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const app = document.getElementById('app');

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const lines = (t) => String(t || '').split('\n').map((s) => s.trim()).filter(Boolean);

export const LEVELS = { todos: 'Todos los niveles', principiante: 'Principiante', intermedio: 'Intermedio', avanzado: 'Avanzado', competencia: 'Competencia' };
export const ROLES = { coach: 'Coach principal', subcoach: 'Coach', student: 'Alumno' };

export const state = { me: null, categories: [], settings: null, coaches: [] };
export const isStaff = () => !!state.me && ['coach', 'subcoach'].includes(state.me.role);
export const isCoach = () => !!state.me && state.me.role === 'coach';

// Función de limpieza de la vista actual (timers, wake lock…). El router la llama al cambiar de pantalla.
let cleanupFn = null;
export const onLeave = (fn) => { cleanupFn = fn; };
export const runCleanup = () => { if (cleanupFn) { try { cleanupFn(); } catch { /* nada */ } cleanupFn = null; } };

export function go(hash) {
  if (location.hash !== hash) location.hash = hash;
  else window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me) { state.me = null; go('#/login'); }
  if (!res.ok) throw new Error(data.error || 'Error inesperado. Revisá tu conexión.');
  return data;
}

export function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), err ? 5000 : 2500);
}

// ---------- Fechas (siempre en hora local del dispositivo) ----------
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
export const today = () => iso(new Date());
export const fmtDay = (s) => parseISO(s).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtDayShort = (s) => parseISO(s).toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtShort = (d) => d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
export const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const fromMin = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const fmtTime = (t) => (t === '24:00' ? '00:00' : t || '');
export const timeRange = (p) => (p.start_time ? `${fmtTime(p.start_time)}–${fmtTime(p.end_time)}` : '');
export const fmtClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

// ---------- Categorías / canchas / coaches ----------
export const catName = (id) => (state.categories.find((c) => c.id === id) || {}).name || '';
export const catTags = (ids) => (ids || []).map((id) => `<span class="tag">${esc(catName(id))}</span>`).join('');
export const options = (list, sel, empty, label = (x) => x.name) =>
  (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
  list.map((x) => `<option value="${x.id}" ${String(x.id) === String(sel ?? '') ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
export const catOptions = (sel, empty) => options(state.categories, sel, empty);
export const catChecks = (name, selected = []) => (state.categories.length
  ? `<div class="checks">${state.categories.map((c) => `<label><input type="checkbox" name="${name}" value="${c.id}" ${selected.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>`
  : `<p class="muted small">Todavía no hay categorías. ${isCoach() ? '<a href="#/categorias">Crear categorías</a>' : ''}</p>`);
export const checked = (form, name) => $$(`input[name="${name}"]:checked`, form).map((i) => Number(i.value));
export const activeCourts = () => (state.settings?.courts || []).filter((c) => c.active);

// ---------- Videos: YouTube, Vimeo, Instagram, TikTok, Google Drive ----------
export function videoEmbed(url) {
  let m;
  if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/))) {
    return { src: `https://www.youtube-nocookie.com/embed/${m[1]}`, vertical: url.includes('/shorts/'), label: 'YouTube' };
  }
  if ((m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/))) return { src: `https://player.vimeo.com/video/${m[1]}`, label: 'Vimeo' };
  if ((m = url.match(/instagram\.com\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]+)/))) {
    return { src: `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/embed/`, vertical: true, label: 'Instagram' };
  }
  if ((m = url.match(/tiktok\.com\/.*\/video\/(\d+)/))) return { src: `https://www.tiktok.com/embed/v2/${m[1]}`, vertical: true, label: 'TikTok' };
  if ((m = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/))) return { src: `https://drive.google.com/file/d/${m[1]}/preview`, label: 'Drive' };
  return null;
}

// Lista de videos: botón que carga el reproductor solo al tocarlo (ahorra datos en el celular).
export function videosHtml(videos) {
  const list = lines(videos);
  if (!list.length) return '';
  return `<div class="videos">${list.map((url, i) => {
    const e = videoEmbed(url);
    return e
      ? `<div class="video-slot" data-src="${esc(e.src)}" data-vertical="${e.vertical ? 1 : ''}"><button type="button" class="secondary video-load">▶ Ver video ${list.length > 1 ? i + 1 : ''} (${e.label})</button></div>`
      : `<a class="btn secondary" href="${esc(url)}" target="_blank" rel="noopener">▶ Abrir video ${list.length > 1 ? i + 1 : ''}</a>`;
  }).join('')}</div>`;
}
// Se registra una sola vez (main.js) sobre document.
export function bindVideos() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.video-load');
    if (!b) return;
    const slot = b.closest('.video-slot');
    slot.className = 'video' + (slot.dataset.vertical ? ' vertical' : '');
    slot.innerHTML = `<iframe src="${esc(slot.dataset.src)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen loading="lazy" title="Video"></iframe>`;
  });
}

// Dosificación de un drill: "3 series × 10 · 45 s descanso · 12 min"
export function dosage({ sets, reps, rest_sec, minutes }) {
  const parts = [];
  if (sets && reps) parts.push(`${sets} series × ${esc(reps)}`);
  else if (sets) parts.push(`${sets} series`);
  else if (reps) parts.push(esc(reps));
  if (rest_sec) parts.push(`${rest_sec >= 60 && rest_sec % 60 === 0 ? rest_sec / 60 + ' min' : rest_sec + ' s'} descanso`);
  if (minutes) parts.push(`${minutes} min`);
  return parts.join(' · ');
}

export const mediaUrl = (f) => `/media/${encodeURIComponent(f)}`;
