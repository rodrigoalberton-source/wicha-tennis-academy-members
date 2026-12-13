# CLAUDE.md — Project context for Claude

Claude reads this file automatically when it opens the project. It explains what this is, how it's built and how to continue.

## What it is
Members area for **Wicha Tennis Academy** (website: https://www.wichatennisacademy.com — Astro site on Vercel, separate repo). Head coach: Cesar Wicha.
Used by the head coach, ~6 coaches and outside members at **Coral Oaks Tennis Club**, Pinecrest, Miami (12 Har-Tru clay courts; the academy uses 6). **Everything is in English** (US), designed **mobile-first**: coaches and members use it from their phones on court.

- The **head coach** (role `coach`) does **all the planning**: loads drills (photos, videos, steps, sets, reps, rest…), prepares every class
  for every coach (court + time + group/members + list of drills), creates users, groups and courts.
- **Coaches** (role `subcoach` in the code, shown as "Coach") **don't create or edit anything** (owner's decision). They see the classes the
  head coach assigned to them (`coach_id`), can read the drill library, run practice mode, and leave **feedback** on a class
  (a comment, or "couldn't do this drill"). The head coach reads it in Club → Feedback (unread banner on Today) and can reply.
- **Members** (role `student` in the code, shown as "Member") train **outside the academy** with a paid membership. They only see their
  private lessons, fitness sessions and the fitness library, and follow along on their phone ("practice mode": one drill per screen,
  countdown timer, set counter, rest timer, screen kept awake).
- **Academy players don't have accounts** (owner's decision). Academy classes are for groups, which are just labels on the schedule.
  So there are exactly 3 kinds of account: head coach, coach, member.

Future plan: native app (iOS/Android) reusing the same API. Token login already exists (`wantToken: true` → `Authorization: Bearer`).

## Stack (intentionally simple, no build step)
- **Node.js ≥ 22.13** + **Express 4**. That's the only dependency.
- **SQLite** via `node:sqlite` (built into Node, no native modules). One file: `data/app.db`.
- Frontend: **plain HTML + CSS + JavaScript ES modules**, no framework or bundler. Hash routes (`#/drills`).
- Photos: the browser resizes them (max 1600 px, JPEG) and sends base64; stored in `data/uploads/` and served at `/media/:file` to signed-in users only.
- Passwords with `scrypt` (Node crypto). Sessions in the `sessions` table, httpOnly cookie.
- Dates/times: stored as `YYYY-MM-DD` and 24h `HH:MM`; displayed in US format (12-hour clock, weeks start on Sunday).

## Layout
```
server.js              entry point (port, initial head coach account)
seed.js                sample data (npm run seed)
src/db.js              connection, MIGRATIONS, settings, bootstrap
src/app.js             Express: security headers (CSP), static files, /api, /media, errors
src/auth.js            login/logout, session, requireAuth/requireRole/requireStaff
src/util.js            HttpError, wrap(), validators, roles and levels
src/routes/admin.js    club settings, courts, groups (categories), users, /coaches
src/routes/drills.js   drills, photo upload (/uploads), bulk import
src/routes/plans.js    classes: CRUD (only a date is required; court/coach overlaps are warnings, never blocking), duplicate
public/index.html      SPA shell
public/styles.css      styles (mobile-first, bottom tab bar on phones)
public/js/main.js      router + menu
public/js/core.js      api(), state, helpers (esc, dates, videos, dosage)
public/js/views/*.js   screens: agenda, plans (incl. practice mode), drills (incl. import), admin (club, groups), members (memberships),
                       people (head coach: coaches/members, contacts, password resets), account (login, profile)
public/js/csv.js       CSV/spreadsheet parser + template
public/js/images.js    resize and upload photos
public/brand/          academy logos and icons (from the website)
public/fonts/          self-hosted Montserrat + Cormorant Garamond
test/api.test.js       API tests (npm test)
docs/drills-template.csv  sample import file
```

## Commands
```bash
npm install
npm run seed     # demo data: coach/<see console or ADMIN_PASSWORD>, ana..elena/demo123 (coaches), player/sofia/member/lapsed demo123 (members)
npm run dev      # restarts on save
npm test         # ALWAYS run before committing
```

## Naming
In the database and API, player groups are called `categories` and a class is a `plan`. In the UI they are **Groups** and **Classes**.
Keep the internal names (renaming tables is not worth the risk); use the UI names in all user-facing text.

## Training types
Three kinds of classes and drills: **Academy** (group classes on court), **Private** (private lessons for named players) and
**Fitness** (gym / conditioning, may have no court: use `location`). A drill can belong to several types; fitness drills also have
focus (speed, agility, power…) and where (court, gym, outdoor, home). Members only see private/fitness classes they're named in
(`plan_players`), see Memberships below. Colors: academy navy, private sky, fitness green.

## Memberships (members = everyone who isn't staff)
- Every `student` account is a member (`player_type` is always 'member' since migration v5; members aren't in groups).
  Members see **only private lessons and fitness**: classes they're named in (`plan_players`), the drills in those classes and the
  fitness library. Rules live in **`src/access.js`** (used by plans.js and drills.js). Always go through it.
- A membership = `membership_plan_id` + `membership_start` + `membership_end` (last day included, checked in Miami time, `CLUB_TZ`).
  When it expires the member can still sign in but sees nothing, plus a banner to renew. `membership_plans.includes` limits the class
  types (private, fitness).
- Head coach: Club → **Memberships** (plans, active/expiring/expired), People → **Members** tab, member profile → **Renew**
  (`POST /api/users/:id/renew`, extends by the plan's months). Payments aren't handled yet (price is display only).

## Coach feedback
- `plan_comments` (plan, optional drill, author, kind note|skipped, body, seen). `POST /api/plans/:id/comments` (head coach or the class's coach),
  `DELETE /api/comments/:id` (author or head coach), `GET /api/feedback` (head coach). Opening a class as head coach marks its comments read.
  Class lists return `comment_count` / `unseen_count` to staff. Members never see comments.

## Accounts and passwords
- Club → **People** (head coach only): Coaches and Members tabs with search; each profile has Call / WhatsApp / Text / Email buttons,
  username, contact details, groups, last sign-in and private notes.
- Passwords are stored hashed and can never be shown. New accounts and **Reset password** create a temporary password, shown once
  with Copy / WhatsApp / Text / Email buttons. `must_change_password = 1` then forces the user to pick their own on the Profile screen
  (the router redirects every route to `#/profile` until they do).
- Everyone can edit their own name, phone and email in Profile (`PUT /api/me`).

## Rules for changes
1. **Database**: never edit a migration that has already run in production. Append a new function to the `migrations` array in `src/db.js` (`ALTER TABLE …`). They run automatically on startup (`PRAGMA user_version`).
2. **Permissions** are ALWAYS enforced on the server (views only hide buttons). For a new route use `requireAuth` / `requireStaff` / `requireRole('coach')` and, if it returns data to players, filter with `src/access.js` as `plans.js`/`drills.js` do. Add a test.
3. **Security**: the CSP forbids inline `<script>`, `onclick=""` and `style=""` in HTML. Use `addEventListener` and, for dynamic styles, `el.style.x = …` from JS. Always escape data with `esc()` when building HTML.
4. **Writes to /api** must be `Content-Type: application/json` (CSRF protection). `api()` in core.js already does this.
5. **Event listeners**: `#app` is never replaced; attach listeners to elements the view creates, not to `app` or `document` (except the global ones in main.js). Release timers/wake lock with `onLeave(fn)`.
6. **Copy** in English, short and clear, meant to be read on court. Big buttons, nothing that needs a mouse.
7. Supported videos: YouTube, Instagram (reels), Vimeo, TikTok, Google Drive. To add one: `videoEmbed()` in core.js + `FRAME_SRC` in src/app.js.
8. **Speed**: `index.html` is rebuilt at startup with `?v=<hash>` on every JS/CSS file (import map for the ES modules, its hash is in the CSP)
   and versioned files are cached for a year. New JS files under `public/js/` are picked up automatically; add a `modulepreload` line in
   `public/index.html` for them. The router fetches profile/settings/groups in parallel and caches them (groups 5 min); don't add
   sequential API calls before a screen renders.

## Data model (summary)
- `users` (role: coach | subcoach | student, player_type [always member for students], membership_plan_id/start/end, active, phone, email, notes [head coach only], must_change_password, last_login_at) · `user_categories`
- `membership_plans` (name, includes, price [text], months, description, active)
- `categories` (= groups) · `courts` (name, position, active) · `settings` (app_name, club_name, day_start, day_end, slot_minutes)
- `drills` (title, objective, level [all|beginner|intermediate|advanced|competition], duration_min, sets, reps, rest_sec, players, materials, setup, steps, keys, errors, variations, videos — long text fields are "one line = one item"; types, focus, places — comma lists, values in TYPES/FOCUS/PLACES of src/util.js and public/js/core.js) · `drill_categories` · `drill_images`
- `plan_comments` (plan_id, drill_id, user_id, kind [note|skipped], body, seen, created_at)
- `plans` = class (type [academy|private|fitness], date, start_time, end_time, court_id, coach_id, category_id [optional], location, title, notes, created_by) · `plan_players` (players named in private/fitness classes) · `plan_drills` (order, plus minutes/sets/reps/notes that override the drill's)

## Branding
Same look and feel as wichatennisacademy.com (values taken from the site's CSS, `_astro/Base.*.css`): **dark navy app** (`--ink #0a1433` background with a soft royal glow,
`--deep #070e26` tab bar), white text, `--soft`/`--muted` for secondary copy, hairline borders (`--line` = white 12%), square corners, **no emojis** (thin SVG line icons in the tab bar, colored dots for class types).
Type: Montserrat 14.5px body; Cormorant Garamond 500 for every heading, class/drill/person names, times and big numbers; `<em>` in a heading = italic sky accent.
Labels, tags, chips and buttons: 10–11.5px uppercase, .2em letter-spacing. Buttons: primary = sky with navy text (site `.btn-solid`), `.secondary` = white outline (site `.btn-ghost`).
Inputs are underline-only. Type colors on navy: academy `#8ea2ea`, private sky, fitness `#4fd1a5`. Fonts self-hosted in `public/fonts/`, logos in `public/brand/`.
Planned URL: `members.wichatennisacademy.com` (Render), linked from the website's header/footer.

## Open questions for the owner
- Club hours: currently 5:00 PM – 12:00 AM with 60-minute slots (the owner said "5 to 12"). Changeable in Club settings.
- Which 6 of Coral Oaks' 12 courts the academy uses (courts are named "Court 1–6" by default; rename them in Club settings to match the real numbers).

## Next-step ideas (by value)
- [ ] Mark a session as done / player attendance; player comments.
- [ ] Recurring classes (e.g. "every Tuesday 5–6 PM on Court 2 until the end of the month").
- [ ] Notifications (email or push) when a class is assigned.
- [ ] Online payments for memberships (today the head coach taps Renew when a member pays).
- [ ] Library: favorites and free tags (stroke: forehand/backhand/serve…).
- [ ] Offline mode (service worker) for courts with poor signal.
- [ ] Native app with Expo/React Native using the same API.
- [ ] Clean up orphaned photos (uploaded but never saved to a drill).
- [ ] Self-service password reset by email (today the head coach resets it from Club → People and sends the temporary password by WhatsApp/text/email).
