# Wicha Tennis Academy · Members Area

A mobile-first web app for [Wicha Tennis Academy](https://www.wichatennisacademy.com) at Coral Oaks Tennis Club, where the head coach loads all of their drills, schedules classes by **court, time and group**, and coaches and players sign in with a **username and password** to follow along on their phones.

> For developers / Claude: see **[CLAUDE.md](CLAUDE.md)**.

## Features
| | Head coach | Coach | Player |
|---|:-:|:-:|:-:|
| Today's schedule by court (6 courts) | ✅ | ✅ | — |
| Create classes (court, time, coach, group, drills) | ✅ | ✅ (their own) | — |
| Add / edit drills with photos and videos | ✅ | ✅ | — |
| Import many drills from Excel / Google Sheets | ✅ | — | — |
| Users, groups, courts, club hours, backup | ✅ | — | — |
| See their sessions and drills | ✅ | ✅ | ✅ (their groups) |
| **Practice mode**: one drill per screen, timer, sets and rest | ✅ | ✅ | ✅ |

- Warns when a court or a coach is **double-booked**.
- Every drill has: objective, level, duration, **sets, reps, rest**, players, equipment, court setup, **step by step, coaching keys, common mistakes, variations, photos and videos** (YouTube, Instagram, Vimeo, TikTok, Google Drive).
- Installs on a phone like an app ("Add to Home Screen").

## Try it on a computer
Requires [Node.js](https://nodejs.org) 22.13 or newer.
```bash
npm install
npm run seed      # optional: sample data
npm start         # open http://localhost:3000
```
On first start the `coach` account is created and its password is printed in the console
(or set it: `ADMIN_PASSWORD=somethingSafe npm start`). `npm run seed` also creates demo
coaches (`ana`, `bruno`, `carla`, `diego`, `elena`), members `player`, `sofia`, `member` (expires soon) and `lapsed` (expired), all with password `demo123`.

**Head coach first steps:** Club → check hours and courts → Groups → Users (create the 6 coaches and the players) → Drills (add or import) → Today → **+** to create classes.

## Deploy it (so everyone can use it from their phones)
It needs a Node host with a **persistent disk** (that's where the database and photos live).

### Option A — Render (recommended, ~US$7–8/month)
1. Push this project to a GitHub repository.
2. On [render.com](https://render.com): **New → Blueprint** → pick the repo. It uses `render.yaml` (creates the service and a 1 GB disk).
3. Set `ADMIN_PASSWORD` when Render asks for it.
4. Open the URL Render gives you and sign in as `coach`.
5. **Demo data:** `SEED_DEMO=1` (the default in `render.yaml`) loads sample groups, drills, classes and demo users
   (coaches `ana`…`elena` and members `player`, `sofia`, `member`, `lapsed`, password `demo123`) on first boot. **Before real use**, set
   `SEED_DEMO` to `0` in Render → Environment and delete the demo users/classes/drills from the app (or wipe the disk).

### Option B — Railway / Fly.io / a VPS
There's a `Dockerfile`. Mount a volume at `/data` (the image already uses `DATA_DIR=/data`).

### Connect it to wichatennisacademy.com
The academy website is built with **Astro** and hosted on **Vercel**. The members app runs separately (it needs a database and a disk, which Vercel doesn't provide) on its own subdomain:

1. In Render (Settings → Custom Domains) add `members.wichatennisacademy.com`.
2. Add a **CNAME** record `members` → the address Render shows, wherever the domain's DNS is managed
   (if it's on Vercel: Vercel dashboard → Domains → `wichatennisacademy.com` → DNS Records).
3. In the website's code, add a **"Members"** link to `https://members.wichatennisacademy.com` in the header navigation
   (next to "Book a Trial") and in the footer. With Claude Code in the website's repository: *"add a Members link to the header and footer pointing to https://members.wichatennisacademy.com"*. Vercel redeploys on push.

(It can also be embedded in a page with an `<iframe>` by setting `FRAME_ANCESTORS=https://www.wichatennisacademy.com`, but a direct link works better on phones.)

### Branding
Colors (navy `#0A1433`, royal `#2E469E`, sky `#02BEFE`, ivory `#F7F4EE`), fonts (Montserrat + Cormorant Garamond, self-hosted in `public/fonts/`) and logos (`public/brand/`) match the academy website.

## Environment variables
| Variable | Purpose |
|---|---|
| `PORT` | Port (default 3000) |
| `DATA_DIR` | Folder for the database and photos (default `./data`). **Must be a persistent disk.** |
| `ADMIN_USER`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Initial head coach (only when the database is empty) |
| `APP_NAME` | Initial app name (can be changed later in Club) |
| `COURTS` | Initial number of courts (default 6) |
| `NODE_ENV=production` | Secure cookies (requires HTTPS) |
| `FRAME_ANCESTORS` | Domains allowed to show it in an iframe |

## Backups
Club → **Backup** downloads the data as JSON. For a full backup (including photos), copy the `DATA_DIR` folder.

## Keep building it with Claude
1. Get the project from GitHub (or unzip the .zip).
2. Open the folder with **Claude Code** (claude.ai/code, the desktop app or the terminal).
3. Claude reads `CLAUDE.md` and already knows the project. Ask for changes in plain language, e.g. *"add player attendance to each class"*.
4. Ask it to run `npm test` after every change.
