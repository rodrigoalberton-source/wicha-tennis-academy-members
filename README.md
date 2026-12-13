# Tenis Drills · Área de miembros

App web para que el coach cargue sus drills, arme planes de práctica por **día** y **categoría**, y los alumnos y sub-coaches entren con **usuario y contraseña**.

## Roles
| Rol | Qué puede hacer |
|---|---|
| **Coach** | Todo: usuarios, categorías, drills, planes |
| **Sub-coach** | Cargar/editar drills, crear/editar/duplicar planes |
| **Alumno** | Ver los planes y drills de sus categorías |

No hay registro público: el coach crea cada usuario y le pasa su usuario y contraseña.

## Probarlo en tu compu
Requiere Node.js 22.13 o más nuevo.
```bash
npm install
npm run seed      # opcional: datos de ejemplo (alumno/demo123, subcoach/demo123)
npm start         # http://localhost:3000
```
En el primer arranque se crea el usuario `coach` y la contraseña aparece en la consola.
También podés definirla: `ADMIN_USER=coach ADMIN_PASSWORD=algoSeguro npm start`.

## Variables de entorno
| Variable | Para qué |
|---|---|
| `PORT` | Puerto (por defecto 3000) |
| `DB_PATH` | Dónde guardar la base SQLite (por defecto `data/app.db`) — **tiene que estar en un disco persistente** |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Usuario coach inicial (solo si la base está vacía) |
| `NODE_ENV=production` | Cookies seguras (requiere HTTPS) |
| `FRAME_ANCESTORS` | Si se quiere mostrar dentro de un iframe, ej. `https://www.susitio.com` |

## Publicarlo y conectarlo a la web del coach
1. Subir el proyecto a un hosting de Node con disco persistente (Render, Railway, Fly.io o un VPS). Montar el disco y apuntar `DB_PATH` ahí.
2. Crear un subdominio, ej. `miembros.susitio.com`, apuntando a ese hosting (registro CNAME en el DNS).
3. En la web actual (WordPress, Wix, Squarespace, etc.) agregar un botón/menú **"Members login"** que lleve a `https://miembros.susitio.com`.
   - Alternativa: mostrarlo dentro de una página con un `<iframe>` (configurar `FRAME_ANCESTORS`). Recomendamos el link directo: funciona mejor en celulares.

## Backups
Toda la información está en un solo archivo (`DB_PATH`). Copiarlo periódicamente alcanza como backup.

## Camino a la app (paso 2)
- **Hoy**: en el celular, abrir la web y "Agregar a pantalla de inicio" → se instala como app (PWA).
- **Después**: una app nativa (por ejemplo con React Native/Expo) puede usar la **misma API** (`/api/...`). El login acepta `"wantToken": true` y devuelve un token para enviar como `Authorization: Bearer <token>`.

## API (resumen)
`POST /api/login` · `POST /api/logout` · `GET /api/me` · `POST /api/me/password`
`GET|POST /api/categories` · `PUT|DELETE /api/categories/:id`
`GET|POST /api/users` · `PUT|DELETE /api/users/:id`
`GET|POST /api/drills` · `GET|PUT|DELETE /api/drills/:id`
`GET|POST /api/plans` · `GET|PUT|DELETE /api/plans/:id` · `POST /api/plans/:id/duplicate`
