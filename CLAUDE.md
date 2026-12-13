# CLAUDE.md — Contexto del proyecto para Claude

Este archivo lo lee Claude automáticamente al abrir el proyecto. Explica qué es, cómo está armado y cómo seguir.

## Qué es
Área de miembros para **Wicha Tennis** (sitio actual: wichatennis.com). La usan el coach principal, ~6 coaches y los alumnos,
en el club **Coral Oaks** (6 canchas). Todo en **español rioplatense** (vos, "tenés"), pensado **primero para el celular**.

- El **coach principal** carga los drills (fotos, videos, pasos, series, repeticiones, descansos…), crea usuarios, categorías y canchas.
- Los **coaches** (rol `subcoach` en el código) cargan drills y arman/editan sus clases (cancha + horario + categoría + lista de drills).
- Los **alumnos** ven las clases y drills de sus categorías y siguen la práctica en el celular ("modo práctica": un drill por pantalla, cronómetro, contador de series, descanso).

Plan a futuro: app nativa (iOS/Android) que reuse la misma API. Ya hay login por token (`wantToken: true` → `Authorization: Bearer`).

## Stack (a propósito simple, sin build)
- **Node.js ≥ 22.13** + **Express 4**. Única dependencia.
- **SQLite** con `node:sqlite` (incluido en Node, sin módulos nativos). Un archivo: `data/app.db`.
- Frontend: **HTML + CSS + JavaScript con módulos ES**, sin framework ni bundler. Rutas con hash (`#/drills`).
- Fotos: el navegador las achica (máx. 1600 px, JPEG) y las manda en base64; se guardan en `data/uploads/` y se sirven en `/media/:file` solo con sesión.
- Contraseñas con `scrypt` (crypto de Node). Sesiones en tabla `sessions`, cookie httpOnly.

## Estructura
```
server.js              arranque (puerto, usuario coach inicial)
seed.js                datos de ejemplo (npm run seed)
src/db.js              conexión, MIGRACIONES, settings, bootstrap
src/app.js             Express: seguridad (CSP), estáticos, /api, /media, errores
src/auth.js            login/logout, sesión, requireAuth/requireRole/requireStaff
src/util.js            HttpError, wrap(), validadores
src/routes/admin.js    settings del club, canchas, categorías, usuarios, /coaches
src/routes/drills.js   drills, fotos (/uploads), importación masiva
src/routes/plans.js    clases: CRUD, superposición de cancha/coach, duplicar
public/index.html      cascarón de la SPA
public/styles.css      estilos (mobile-first, barra inferior en celular)
public/js/main.js      router + menú
public/js/core.js      api(), state, helpers (esc, fechas, videos, dosage)
public/js/views/*.js   pantallas: agenda, plans (incl. modo práctica), drills (incl. import), admin, account
public/js/csv.js       parser CSV/planilla + plantilla
public/js/images.js    achicar y subir fotos
test/api.test.js       tests de API (npm test)
```

## Comandos
```bash
npm install
npm run seed     # datos demo: coach/<ver consola o ADMIN_PASSWORD>, ana..elena/demo123, alumno/demo123
npm run dev      # recarga al guardar
npm test         # SIEMPRE correr antes de commitear
```

## Reglas para cambios
1. **Base de datos**: nunca edites una migración que ya corrió en producción. Agregá una función nueva al final del array `migrations` en `src/db.js` (`ALTER TABLE …`). Se aplican solas al arrancar (`PRAGMA user_version`).
2. **Permisos**: se validan SIEMPRE en el servidor (las vistas solo ocultan botones). Si agregás una ruta, usá `requireAuth` / `requireStaff` / `requireRole('coach')` y, si devuelve datos de alumnos, filtrá por sus categorías como en `plans.js`/`drills.js`. Agregá un test.
3. **Seguridad**: la CSP prohíbe `<script>` inline, `onclick=""` y `style=""` en HTML. Usá `addEventListener` y, para estilos dinámicos, `el.style.x = …` desde JS. Siempre escapá con `esc()` al armar HTML con datos.
4. **Escrituras a /api** deben ser `Content-Type: application/json` (protección CSRF). `api()` en core.js ya lo hace.
5. **Event listeners**: `#app` nunca se reemplaza; registrá listeners sobre elementos creados por la vista, no sobre `app` ni `document` (salvo los globales de main.js). Timers/wake lock: liberarlos con `onLeave(fn)`.
6. **Textos** en español, cortos, para usar en la cancha. Botones grandes, nada que requiera mouse.
7. Videos soportados: YouTube, Instagram (reels), Vimeo, TikTok, Google Drive. Para sumar otro: `videoEmbed()` en core.js + `FRAME_SRC` en src/app.js.

## Modelo de datos (resumen)
- `users` (role: coach | subcoach | student, active) · `user_categories`
- `categories` · `courts` (name, position, active) · `settings` (app_name, club_name, day_start, day_end, slot_minutes)
- `drills` (title, objective, level, duration_min, sets, reps, rest_sec, players, materials, setup, steps, keys, errors, variations, videos — los campos de texto largos son "una línea = un ítem") · `drill_categories` · `drill_images`
- `plans` = clase (date, start_time, end_time, court_id, coach_id, category_id, title, notes, created_by) · `plan_drills` (orden, minutos/series/reps/notas que pisan los del drill)

## Ideas para próximos pasos (ordenadas por valor)
- [ ] Marcar práctica como hecha / asistencia por alumno; comentarios del alumno.
- [ ] Clases recurrentes (ej. "todos los martes 17–18 en Cancha 2 hasta fin de mes").
- [ ] Notificaciones (mail o push) cuando se asigna una clase.
- [ ] Alumnos individuales (clase particular) además de categorías.
- [ ] Biblioteca: favoritos y etiquetas libres (golpe: derecha/revés/saque…).
- [ ] Modo sin conexión (service worker) para canchas con mala señal.
- [ ] App nativa con Expo/React Native usando la misma API.
- [ ] Limpieza de fotos huérfanas (subidas pero nunca guardadas en un drill).
- [ ] Recuperar contraseña por mail (hoy la resetea el coach principal desde Usuarios).
