# ReliefLink — Disaster Relief Coordination Platform

A real-time web platform that turns community incident reports into **verified, prioritised and
trackable relief tasks**. Built as a 12-hour hackathon MVP.

> ⚠ **Not an emergency service.** This platform is for community coordination and does not replace
> official emergency services. If someone is in immediate danger, contact the appropriate local
> emergency number or authorities. Do not enter dangerous areas or attempt a rescue unless trained
> and authorized.

**Core loop:** reporter submits → coordinator verifies → coordinator assigns → responder accepts →
responder updates → coordinator sees live progress → report is resolved and audited.

| | |
|---|---|
| Frontend | React 19 + Vite, React Router, Leaflet + OpenStreetMap, Socket.IO client |
| Backend | Node.js 20+ / Express 5, Socket.IO, Zod validation |
| Database | MongoDB + Mongoose (GeoJSON `[lng, lat]`, 2dsphere indexes) |
| Auth | JWT in an httpOnly cookie, bcrypt hashes, server-side RBAC for 5 roles |
| Tests | `node:test` + supertest + socket.io-client against a real MongoDB |

---

## Quick start (local)

Requirements: **Node.js 20+**, **npm 10+**, and **MongoDB** (Docker is easiest).

```bash
# 1. Install everything (npm workspaces: server + client)
npm install

# 2. Start MongoDB (or point MONGODB_URI at MongoDB Atlas)
npm run db:up            # docker compose up -d mongo

# 3. Configure the API
cp server/.env.example server/.env   # defaults work for local dev

# 4. Load demo accounts and sample data (wipes the target database)
npm run seed

# 5. Run API (http://localhost:4000) + web app (http://localhost:5173)
npm run dev
```

Open http://localhost:5173.

### Demo accounts (local development only)

All demo accounts use the password **`Demo@1234`**. The login page has one-click buttons for them.

| Role | Email |
|---|---|
| Coordinator | `coordinator@demo.local` |
| Responder (Asha) — has a task waiting to be accepted | `responder1@demo.local` |
| Responder (Ravi) — has a task en route | `responder2@demo.local` |
| NGO (Relief Aid Network) | `ngo@demo.local` |
| Reporter | `reporter@demo.local` |
| Admin | `admin@demo.local` |

Seed data: 7 reports across categories/urgencies/statuses (2 deliberately **UNVERIFIED**, one
verified and ready to assign, one assigned task ready for the responder, one in progress, one
resolved, one needing more info), 4 resource listings (drinking water, food kits, blankets,
first-aid kits), 2 supply requests and 1 reserved allocation.

---

## Two-minute demo script

1. **Landing page** (`/`) — explain the problem; point at the emergency disclaimer.
2. **Report** — click *Request help*, pick *Water*, urgency *High*, *Use my current location* (consent
   prompt first) or tap the map, submit. Show the **reference code** and the **UNVERIFIED** label.
   Leave this tab open.
3. **Coordinator** — in another browser/profile sign in as `coordinator@demo.local`. The new report
   is already in the queue (live). Open it, click **Verify**, optionally set priority criteria, then
   **Assign** to *Ravi Volunteer*. The reporter tab flips to *Verified* without a refresh.
4. **Responder** — in a third window sign in as `responder2@demo.local`. The task arrives live.
   **Accept** → **On my way** → **Arrived on scene**.
5. **Coordinator** — the drawer and task board update live. Click **Mark resolved**.
6. **Dashboard** (`/dashboard`) — counts come from the database; the activity feed and the report's
   history show every actor and timestamp. Explain privacy and verification safeguards.

Admin → *Demo & system* → **Reset demo data** restores the seed between pitch runs (requires
`ALLOW_DEMO_RESET=true` on the server).

---

## Features

### P0 (all implemented)
- **Auth + roles** — login/logout/me, httpOnly cookie, roles re-read from the DB on every request
  (deactivation is immediate). Login rate limiting.
- **Report submission** — no account needed; validated category, title, description, urgency,
  people affected, GeoJSON point (range-checked), optional contact with explicit visibility choice.
  Server generates the reference code (`DR-XXXX-XXXX`) and status `PENDING_REVIEW`. Form input is
  preserved on failure and across reloads.
- **Status lookup** by reference code, updating live over Socket.IO with status-only payloads.
- **Coordinator queue** — filters (status, category, urgency, search), sort by priority/urgency/time,
  map + list or list-only, detail drawer with verify / needs info / reject / duplicate (reasons
  required, shown to the reporter), reopen for correction, transparent priority criteria, internal
  notes, assignment to a responder/NGO user or **open to any responder**, cancel task, history.
- **Task lifecycle** — `ASSIGNED → ACCEPTED → EN_ROUTE → ON_SCENE → RESOLVED`, `BLOCKED` (note
  required) and resume, `CANCELLED` by coordinators only. Race-safe accept (two responders → one
  wins, the other gets 409). Report status follows the task.
- **Map** — Leaflet/OSM markers that show category, urgency and a **?** flag for unverified reports
  (not colour alone); list view alternative everywhere; manual coordinate entry if tiles fail.
- **Realtime** — `report:created`, `report:updated`, `task:assigned`, `task:statusChanged`,
  `resource:updated`, `notification:new`. Clients refetch over REST (source of truth) on events and
  after reconnects.
- **Dashboard** — DB-backed KPIs, breakdowns by status/category/urgency, task counts, resource
  summary, activity feed with actor role.

### P1 (implemented)
- **Resources** — listings per organisation, stock updates with optimistic concurrency and "last
  confirmed" time, supply requests, allocations (`RESERVED → DISPATCHED → RECEIVED`, or `CANCELLED`
  returning stock). Stock never goes negative; allocations never exceed stock or the requested
  quantity; duplicate active allocations are rejected.
- **Image upload** — optional, 5 MB limit, type detected from magic bytes (JPEG/PNG/WebP), stored
  privately with random names and served only to coordinators, the reporter and the assigned
  responder.
- **In-app notifications** — bell with unread count, live toast, mark read / mark all read.
- **Admin** — users and roles, activate/deactivate, create accounts, paginated audit log, demo reset.

### Out of scope (per the brief)
AI features, SMS/WhatsApp, offline-first sync, automated dispatch, route safety, forecasting,
payments. See [phase.md](./phase.md) for the roadmap.

---

## Roles and permissions

Every rule below is enforced by the API; the UI only mirrors it.

| Action | Reporter | Responder | NGO | Coordinator | Admin |
|---|---|---|---|---|---|
| Create report (also anonymous) | ✔ | ✔ | ✔ | ✔ | ✔ |
| View verified reports (approximate location) | ✔ | ✔ | ✔ | ✔ | ✔ |
| View own reports in full | ✔ | ✔ | ✔ | ✔ | ✔ |
| Verify / prioritise / assign | | | | ✔ | ✔ |
| Accept & update own tasks | | ✔ | ✔ | ✔ | ✔ |
| Cancel tasks | | | | ✔ | ✔ |
| Manage resources | | | own org | ✔ | ✔ |
| Allocate stock | | | own stock | ✔ | ✔ |
| Manage users & roles | | | | | ✔ |
| Audit log | own | own | org | all | all |

## Privacy & safety safeguards

- Public views list only **verified** reports, with **no description, contact or exact location**
  (coordinates rounded to ~1 km).
- Contact details are shown only to coordinators, and to the assigned responder **after they accept**
  — and only if the reporter chose that.
- Responder identity is never shown to reporters; open tasks show approximate locations until
  accepted.
- Clients cannot supply status, role, priority score, `assignedBy` or verification fields (strict
  schemas reject unknown keys).
- Socket rooms are assigned by the server from the session; joining a report room requires
  authorization. Anonymous watchers only receive status-only payloads.
- Audit events are append-only. Rejected/duplicate reports are never deleted and can be reopened.
- Helmet security headers and CSP, CORS allowlist, JSON body limit, rate limits on login, report
  creation and lookups.
- Maps state that they show reported locations, not safe routes. Stock shows "last confirmed",
  not "available".

---

## API overview

All responses use `{ success, data?, error?: { code, message, details? } }`. Invalid transitions
return **409**. List endpoints are paginated (`page`, `limit` ≤ 50).

| Method & path | Access | Purpose |
|---|---|---|
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` | public / auth | Session |
| `GET /api/auth/session` | public | Current user or `null` (startup check) |
| `POST /api/reports` | public | Create report (JSON, or multipart `payload` + `image`) |
| `GET /api/reports` | role-filtered | List; `scope=mine`, `status`, `category`, `urgency`, `q`, `bbox`, `sort` |
| `GET /api/reports/lookup/:code` | public | Status-only lookup by reference code |
| `GET /api/reports/:id` | privacy-filtered | Detail (staff / assignee / owner / public views) |
| `GET /api/reports/:id/history` | coordinator, admin | Audit trail for the report and its tasks |
| `PATCH /api/reports/:id/review` | coordinator, admin | Status change with reason, priority criteria, note |
| `PATCH /api/reports/:id/assign` | coordinator, admin | `{ responderId }` or `{ openToAll: true }` |
| `POST /api/reports/:id/notes` | coordinator, admin | Internal note |
| `GET /api/reports/:id/images/:i` | authorized | Private image |
| `GET /api/tasks/my` · `GET /api/tasks/open` | responder, NGO, staff | Own tasks / claimable tasks |
| `GET /api/tasks` | coordinator, admin | Task board |
| `POST /api/tasks/:id/accept` | responder, NGO, staff | Race-safe claim |
| `PATCH /api/tasks/:id/status` · `POST /api/tasks/:id/notes` | assignee, staff | Lifecycle |
| `GET/POST /api/resources` · `PATCH /api/resources/:id` | public subset / NGO, staff | Stock |
| `GET/POST /api/resource-requests` · `PATCH …/:id/cancel` | NGO, staff | Supply requests |
| `GET/POST /api/allocations` · `PATCH …/:id/status` | NGO, staff | Allocations |
| `GET /api/dashboard/summary` | coordinator, admin | Live aggregates |
| `GET /api/notifications` · `PATCH …/:id/read` · `POST …/read-all` | auth | Notifications |
| `GET /api/audit` | auth (scoped) | Audit log |
| `GET/POST/PATCH /api/users` | admin | User management (`/users/assignable` for staff) |
| `POST /api/admin/reset-demo` | admin + `ALLOW_DEMO_RESET` | Restore seed |
| `GET /api/health` | public | Health check (503 if DB is down) |

Socket event names and state rules live in `server/src/constants.js` (mirrored in
`client/src/lib/constants.js`).

---

## Tests

```bash
npm run db:up      # tests need MongoDB; they use (and wipe) MONGODB_URI_TEST
npm test
```

29 API tests cover the brief's acceptance checklist: invalid credentials, no password hash leaks,
unauthenticated rejection, RBAC (reporter can't verify/assign, responder can't touch others' tasks,
admin-only users), report validation and coordinate checks, privacy filtering, verification audit,
assignment conflicts and inactive users, notifications, full task lifecycle, invalid transitions,
**double-claim** race, cancellation, allocation limits (no negative stock, no over-allocation, no
duplicates), DB-backed dashboard counts, realtime delivery, socket room authorization, anonymous
status watching, and upload type sniffing/authorization. CI runs them on every push
(`.github/workflows/ci.yml`).

---

## Deployment

**Recommended: one service.** Build the client and let the API serve it from the same origin. This
avoids third-party-cookie problems and keeps WebSockets simple.

1. Create a MongoDB Atlas cluster and copy its connection string.
2. Create a Web Service on Render/Railway from this repo:
   - Build: `npm ci && npm run build`
   - Start: `npm start`
   - Environment: `NODE_ENV=production`, `MONGODB_URI=…`, `JWT_SECRET=<48+ random bytes>`,
     `SERVE_CLIENT=true`, `TRUST_PROXY=true`, `CLIENT_ORIGIN=https://<your-app-domain>`
   - Health check path: `/api/health`
3. Seed once if you want demo data: run `ALLOW_PROD_SEED=true npm run seed` against the database
   (it wipes it). Set `VITE_SHOW_DEMO_ACCOUNTS=false` at build time for public demos you don't want
   to expose.

**Split hosting (Vercel + Render)** also works: set `VITE_API_URL` on the client build, and on the API
set `CLIENT_ORIGIN` to the Vercel URL, `COOKIE_SAMESITE=none`, `COOKIE_SECURE=true`. Some browsers
block third-party cookies, so prefer a shared parent domain or the single-service setup.

Uploaded images are stored on local disk (`UPLOAD_DIR`). On hosts with ephemeral disks, mount a
persistent volume or swap `server/src/modules/uploads/storage.js` for S3/Cloudinary.

Use your own tile provider (`VITE_TILE_URL`, `TILE_HOSTS`) for anything beyond a demo; the public OSM
tile servers have a usage policy.

---

## Known limitations

- Prototype only: no real-world deployment without review by emergency-management organisations,
  local authorities and privacy/security specialists. Define a data retention policy first.
- Map markers are not clustered; fine for demo volumes.
- Organisation onboarding is seeded/admin-managed (no self-service approval flow).
- Uploads use local disk storage; rate limits use in-memory stores (single instance).
- No AI, SMS or offline sync (P2 in the brief).

## Repository layout

```
client/            React app
  src/app/         router, auth context
  src/components/  layout, map, location picker, badges, states
  src/features/    landing, auth, reports, coordinator, responder, resources, dashboard, admin
  src/lib/         API client, socket client, constants, hooks
server/            Express API
  src/config/      env, database
  src/middleware/  auth/RBAC, validation, errors, rate limits
  src/models/      Mongoose schemas and indexes
  src/modules/     auth, users, reports, tasks, resources, notifications, dashboard, audit, admin, uploads
  src/realtime/    Socket.IO server and room authorization
  src/scripts/     seed + demo data
  test/            API, privacy and realtime tests
MEMORY.md          project context and decisions
phase.md           phased build plan and progress
```
