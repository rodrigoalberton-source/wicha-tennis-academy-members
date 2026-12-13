# Wicha Tennis · Área de miembros

App web (optimizada para celular) para que el coach cargue todos sus drills, arme las clases por **cancha, horario y categoría**, y que coaches y alumnos entren con **usuario y contraseña** para seguir la práctica desde el teléfono.

> Para desarrolladores / Claude: ver **[CLAUDE.md](CLAUDE.md)**.

## Qué hace
| | Coach principal | Coach | Alumno |
|---|:-:|:-:|:-:|
| Ver agenda del día por canchas (6 canchas) | ✅ | ✅ | — |
| Crear clases (cancha, horario, coach, categoría, drills) | ✅ | ✅ (las suyas) | — |
| Cargar / editar drills con fotos y videos | ✅ | ✅ | — |
| Importar muchos drills desde Excel / Google Sheets | ✅ | — | — |
| Usuarios, categorías, canchas, horarios del club, backup | ✅ | — | — |
| Ver sus prácticas y drills | ✅ | ✅ | ✅ (sus categorías) |
| **Modo práctica**: un drill por pantalla, cronómetro, series y descanso | ✅ | ✅ | ✅ |

- Avisa si una cancha o un coach queda **superpuesto** en el mismo horario.
- Cada drill tiene: objetivo, nivel, duración, **series, repeticiones, descanso**, jugadores, materiales, ubicación en la cancha, **paso a paso, claves técnicas, errores comunes, variantes, fotos y videos** (YouTube, Instagram, Vimeo, TikTok, Drive).
- Se instala en el celular como una app ("Agregar a pantalla de inicio").

## Probarlo en una compu
Requiere [Node.js](https://nodejs.org) 22.13 o más nuevo.
```bash
npm install
npm run seed      # opcional: datos de ejemplo
npm start         # abrir http://localhost:3000
```
En el primer arranque se crea el usuario `coach` y su contraseña aparece en la consola
(o definila: `ADMIN_PASSWORD=algoSeguro npm start`). Con `npm run seed` también se crean
coaches de prueba (`ana`, `bruno`, `carla`, `diego`, `elena`) y `alumno`, todos con contraseña `demo123`.

**Primeros pasos del coach:** Club → revisar horarios y canchas → Categorías → Usuarios (crear los 6 coaches y los alumnos) → Drills (cargar o importar) → Hoy → **+** para crear clases.

## Publicarlo (para que entren desde el celular)
Necesita un hosting de Node con **disco persistente** (ahí viven la base y las fotos).

### Opción A — Render (recomendada, ~USD 7–8/mes)
1. Subir este proyecto a un repositorio de GitHub.
2. En [render.com](https://render.com): **New → Blueprint** → elegir el repo. Usa `render.yaml` (crea el servicio y un disco de 1 GB).
3. En *Environment*, definir `ADMIN_PASSWORD` antes del primer deploy.
4. Abrir la URL que da Render y entrar con `coach`.

### Opción B — Railway / Fly.io / VPS
Hay un `Dockerfile`. Montar un volumen en `/data` (la imagen ya usa `DATA_DIR=/data`).

### Conectarlo a wichatennis.com
1. En Render (Settings → Custom Domains) agregar `miembros.wichatennis.com`.
2. En el DNS del dominio crear el registro **CNAME** `miembros` → la dirección que indica Render.
3. En el sitio actual agregar un botón o ítem de menú **"Members Login"** que lleve a `https://miembros.wichatennis.com`:
   - **WordPress**: Apariencia → Menús → Enlaces personalizados.
   - **Wix**: Menú del sitio → Agregar → Link → Dirección web.
   - **Squarespace**: Páginas → + → Link.
   - **GoDaddy**: editar el menú → agregar link externo.

(También se puede incrustar en una página con `<iframe>`, definiendo `FRAME_ANCESTORS=https://wichatennis.com`, pero en celulares funciona mejor el link directo.)

## Variables de entorno
| Variable | Para qué |
|---|---|
| `PORT` | Puerto (por defecto 3000) |
| `DATA_DIR` | Carpeta de la base y las fotos (por defecto `./data`). **Debe ser un disco persistente.** |
| `ADMIN_USER`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Coach principal inicial (solo si la base está vacía) |
| `APP_NAME` | Nombre inicial de la app (después se cambia en Club) |
| `COURTS` | Cantidad inicial de canchas (por defecto 6) |
| `NODE_ENV=production` | Cookies seguras (requiere HTTPS) |
| `FRAME_ANCESTORS` | Dominios que pueden mostrarla en un iframe |

## Backups
Club → **Backup** descarga los datos en JSON. Para un backup completo (con fotos), copiar la carpeta `DATA_DIR`.

## Seguir desarrollándolo con Claude
1. Tener el proyecto en GitHub (o descomprimir el .zip).
2. Abrir la carpeta con **Claude Code** (claude.ai/code, la app de escritorio o la terminal).
3. Claude lee `CLAUDE.md` y ya conoce el proyecto. Pedile cambios en lenguaje normal, ej.: *"agregá asistencia de alumnos a cada clase"*.
4. Pedile que corra `npm test` después de cada cambio.
