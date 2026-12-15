# Build Phases — Disaster Relief Coordination Platform

Phased plan derived from the project brief (12-hour hackathon MVP). Phases are in dependency
order; each one ends with something runnable and a manual check. Context and decisions live in
[MEMORY.md](./MEMORY.md).

Legend: `[ ]` not started · `[~]` in progress · `[x]` done

## Status (2026-12-12)

- Phases 0–9 done: every P0 and P1 item from the brief is implemented.
- The full demo loop was run in a real browser (desktop and 360 px mobile) with no console errors:
  anonymous report → coordinator verify + assign → responder accept / en route / on scene →
  coordinator resolve, with every step arriving live in the other windows.
- Phases 0–9 are on GitHub (AnkitBhukarr/Disaster-Relief-Platform, `main`).
- Phase 10 deployment work was first written on 2026-12-11 but never reached the repo; it was
  rebuilt on 2026-12-12 and merged into `main`. 38 API tests pass (`npm test`).
- **Live (2026-12-12):** https://disaster-relief-platform-production.up.railway.app on Railway's
  Free plan (US West, chosen by Railway). The database moved on 2026-12-15 from Atlas Singapore to
  Atlas M0 `relieflink` in AWS Oregon. The 20-step smoke test passes against it.
  Render was dropped because it wants a card on file even for a free service.

---

## Phase 0 — Scope and setup (0:00–0:45)

- [x] Monorepo: `client/`, `server/`, root `package.json` with `dev`, `seed`, `test` scripts
- [x] `.env.example` (placeholders only), `docker-compose.yml` for local MongoDB
- [x] MongoDB connection, health endpoint `GET /api/health`
- [x] Shared constants: roles, categories, urgency, report/task statuses, transitions

**Check:** `npm run dev` starts API + client; `/api/health` returns `{ success: true }`.

## Phase 1 — Backend foundation: auth + RBAC (P0)

- [x] Models: User, Organization (indexes: `users.email` unique)
- [x] `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` (JWT httpOnly cookie)
- [x] `requireAuth`, `requireRole(...)` middleware; central error handler; response helpers
- [x] Rate limit on login
- [x] Seed script: 1 admin, 1 coordinator, 2 responders, 1 NGO, 1 reporter, demo organizations

**Check:** wrong password fails; `passwordHash` never returned; protected route without cookie → 401.

## Phase 2 — Frontend foundation (P0)

- [x] Vite + React Router layout, responsive shell, role-aware nav (staff pages lazy-loaded)
- [x] Landing page with emergency disclaimer and Report / Request Help / View Status buttons
- [x] Login page with demo account hints; API client and auth context

**Check:** works at 360 px and desktop; keyboard focus visible.

## Phase 3 — Report workflow (P0)

- [x] Report model (GeoJSON Point, 2dsphere, queue compound index, server reference code)
- [x] `POST /api/reports` (anonymous or signed in) with Zod validation and coordinate range checks
- [x] Report form: category, title, description, urgency, map pin + consented geolocation,
      contact + visibility note; preserves input on failure
- [x] Confirmation page: reference code, submitted time, **UNVERIFIED** label, disclaimer
- [x] Status lookup by reference code (`GET /api/reports/lookup/:code`)

**Check:** invalid coordinates rejected; new report is `PENDING_REVIEW`.

## Phase 4 — Coordinator workflow (P0)

- [x] `GET /api/reports` with filters (status, category, urgency, bounds), pagination ≤ 50
- [x] `GET /api/reports/:id` with role-based field filtering
- [x] `PATCH /api/reports/:id/review` — verify / needs info / reject / duplicate + transparent
      priority criteria and internal note
- [x] `PATCH /api/reports/:id/assign` — assign to active responder/NGO user or open to all
- [x] Audit events for every change
- [x] Queue UI with filters, detail drawer, verify/assign controls

**Check:** reporter gets 403 on review/assign; invalid transition → 409; audit row created.

## Phase 5 — Responder workflow (P0)

- [x] Task model (indexes: `assignedTo + status`)
- [x] `GET /api/tasks/my`, `GET /api/tasks/open`, `POST /api/tasks/:id/accept` (race-safe)
- [x] `PATCH /api/tasks/:id/status` with transition rules and notes
- [x] Report status follows task (resolved → report RESOLVED; cancelled → back to VERIFIED)
- [x] Responder dashboard: task cards, safety reminder, accept/update buttons, notes

**Check:** second responder claiming same task → 409; responder cannot touch another's task.

## Phase 6 — Map + realtime (P0)

- [x] Leaflet map with markers, filters and list-view alternative; public coords rounded
      (markers not clustered yet — fine at demo volume)
- [x] Socket.IO with cookie auth; rooms `user:`, `role:`, `org:`, `report:` (authorized joins)
- [x] Events: `report:created`, `report:updated`, `task:assigned`, `task:statusChanged`,
      `resource:updated`, `notification:new`; clients refetch on event

**Check:** responder sees assignment arrive and coordinator sees status change without refresh.

## Phase 7 — Dashboard + audit (P0)

- [x] `GET /api/dashboard/summary` — DB-backed counts (received, verified, assigned, resolved,
      active responders), breakdowns by status/category/urgency, task board counts
- [x] Activity feed and `GET /api/audit` (role-scoped)
- [x] KPI cards, task board grouped by status, activity feed UI

**Check:** counts change after creating/resolving a report.

## Phase 8 — P1 features (only after all P0 pass)

- [x] Resources: listings, quantity updates, resource requests, allocations
      (no negative stock, no over-allocation, received confirmation)
- [x] Image upload: optional, MIME sniffed, 5 MB limit, private access
- [x] In-app notifications: list, unread badge, mark read
- [x] Admin page: users/roles, activate/deactivate, audit, demo reset

## Phase 9 — Polish, seed data, testing

- [x] Seed: ≥5 reports across categories/statuses, one UNVERIFIED, one assigned task ready,
      ≥3 resources (water, food kits, blankets)
- [x] Loading / empty / error / offline states
- [x] Automated tests: auth, RBAC, report creation, review, assignment, double-claim,
      transitions, privacy filtering, allocation limits, socket room authorization
- [x] README: setup, demo accounts, demo script, known limitations, deployment notes

## Phase 10 — Deploy + pitch

- [x] Render Blueprint (`render.yaml`): one free web service serving API + client, Node 22 pinned
- [x] Photos stored in MongoDB GridFS so they survive free-tier restarts
- [x] Auto-seed an empty database on first boot (`SEED_DEMO_IF_EMPTY`)
- [x] `npm run smoke -- <url>` end-to-end smoke test; passes against a local production build.
      Also checks photo privacy and whether `TRUST_PROXY` is right. CI runs it on every push.
- [x] Rate limits: failed logins only, per IP+email (10) and per IP (50); API budget per signed-in
      user, else per IP. `TRUST_PROXY` is a hop count.
- [x] Deployment walkthrough in README (Atlas + Railway, Render as the card-on-file alternative)
- [x] `phase10-deploy` pushed and merged into `main`
- [x] Dockerfile + `railway.json`; Railway Free service from the public repo URL
- [x] Atlas project "ReliefLink", M0 cluster `relieflink` (AWS Singapore), user `relieflink-app`
      (no longer used by the app; not deleted)
- [x] Smoke test of the full demo loop on the deployed URL (20/20, `TRUST_PROXY=2` measured)
- [x] Database moved next to the app: Atlas project "ReliefLink US", M0 cluster `relieflink` (AWS
      Oregon), reseeded with demo data. Smoke test 20/20; report and task steps take about 0.3–1 s
      instead of 1–3 s
- [ ] Delete the old Singapore cluster once nothing in it is needed
- [ ] 2-minute demo script rehearsal; backup screenshots

## Later (P2, out of MVP scope)

AI report summarization, duplicate suggestions, SMS/WhatsApp alerts, offline-first app.
