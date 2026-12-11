# Project Memory — Disaster Relief Coordination Platform

Living record of context, decisions and conventions. Read this before working on the repo and
update it when a decision changes. The build plan and progress live in [phase.md](./phase.md).

## What we are building

**ReliefLink** — a real-time web platform that turns community incident reports into **verified, prioritized and
trackable relief tasks**. It is a 12-hour hackathon MVP, not a production emergency system.

Core loop that must always work:

> Reporter submits → coordinator verifies → coordinator assigns → responder accepts →
> responder updates → coordinator sees live progress → report is resolved and audited.

## Non-negotiable safety rules

- This is a coordination tool, **not an emergency service**. The landing page and report
  confirmation show the disclaimer: "This platform is for community coordination and does not
  replace official emergency services. If someone is in immediate danger, contact the appropriate
  local emergency number or authorities. Do not enter dangerous areas or attempt a rescue unless
  trained and authorized."
- Never hard-code emergency phone numbers unless verified for the deployment region.
- New reports start as `PENDING_REVIEW` and are labelled **UNVERIFIED** everywhere.
- Only coordinators/admins can verify. Show who verified and when.
- Never claim a route is safe, a shelter has capacity or stock is physically present unless a
  trusted human confirmed it. Resource quantities are shown as "reported by <org> at <time>".
- No phone numbers, exact home locations or responder live locations on public views.
  Public map coordinates are rounded (~1 km).
- AI (if ever added) never verifies, prioritizes life-safety or dispatches. Labelled as summary.

## Stack (decided)

| Layer | Choice |
|---|---|
| Frontend | React + Vite (JavaScript), React Router, plain CSS |
| Map | Leaflet + OpenStreetMap tiles (react-leaflet) |
| Backend | Node.js 20+ / Express 5, modular `modules/<feature>` structure |
| DB | MongoDB + Mongoose, GeoJSON `[longitude, latitude]`, 2dsphere indexes |
| Realtime | Socket.IO, rooms authorized server-side |
| Auth | JWT in httpOnly cookie, bcrypt password hashes |
| Validation | Zod on body, params and query |
| Uploads (P1) | Local private disk storage, magic-byte MIME check, 5 MB limit |
| Tests | `node:test` + supertest + socket.io-client against a real MongoDB (Docker) |
| Tooling | npm workspaces (`server`, `client`), `node --watch` for API dev, concurrently, oxlint |

## Roles

`REPORTER`, `RESPONDER` (volunteer), `NGO`, `COORDINATOR`, `ADMIN`.
RBAC is enforced on the server for every protected endpoint; hiding buttons is never the control.
Anonymous public reporting is allowed (no account needed) and returns a reference code that can be
used to check status.

## Status enums and transitions

- Report: `PENDING_REVIEW → VERIFIED → ASSIGNED → RESOLVED`; `PENDING_REVIEW → NEEDS_INFO |
  REJECTED | DUPLICATE`; `NEEDS_INFO → PENDING_REVIEW`. Rejected/duplicate can be reopened
  (correction, never silent deletion).
- Task: `ASSIGNED → ACCEPTED → EN_ROUTE → ON_SCENE → RESOLVED`; active states `→ BLOCKED`;
  `BLOCKED →` resume; coordinator can `CANCELLED`. Invalid transitions return HTTP 409.
- Task accept uses a conditional update so two responders cannot claim the same task.

## API conventions

- Response shape: `{ success, data?, error?: { code, message, details? } }`.
- Server generates timestamps, reference codes, `assignedBy`, verification fields. Never trust the
  client for role, status, priority or actor fields.
- Pagination limit capped at 50. Filters use allowlists.
- Every state change writes an `AuditEvent` (actor, entity, action, before/after) and, where
  relevant, a `Notification` + Socket.IO event. REST stays the source of truth.

## Repository layout

```
client/   React app (src/app, components, features/*, lib/api + socket)
server/   Express API (src/config, middleware, models, modules/*, realtime, utils, scripts/seed)
MEMORY.md this file
phase.md  phased build plan and progress
```

## Gotchas

- `npm test` seeds and wipes `MONGODB_URI_TEST`; the helper refuses a DB name without "test".
- Login is rate limited (20 per 15 min per IP, in-memory). Restart the API when repeatedly logging
  in from scripts. Rate limits are skipped when `NODE_ENV=test`.
- Leaflet map animations are disabled on purpose: animated pans threw `_leaflet_pos` errors when a
  map unmounted mid-animation (drawer close / list refresh).
- `GET /api/auth/session` returns `user: null` when signed out (client startup); `/api/auth/me`
  stays strict (401).
- Root `package.json` overrides `ws` to a patched version (socket.io-client pinned a vulnerable one).
- Demo password for all seeded accounts: `Demo@1234` (local only). Seed wipes the target DB.

## Working agreements

- Finish every P0 item before starting P1. Drop order if behind: AI, SMS, uploads, allocation.
- No secrets in the repo. `.env.example` holds placeholders only.
- Seed script recreates demo accounts and sample data; demo passwords are for local dev only.
- This is personal work: no company data, repos or connectors.

## Decision log

| Date | Decision |
|---|---|
| 2026-12-11 | Source of truth is the "Disaster Relief Coordination Platform" project brief (PDF). |
| 2026-12-11 | Repo: github.com/AnkitBhukarr/Disaster-Relief-Platform. |
| 2026-12-11 | JavaScript (not TypeScript) and plain CSS to keep the 12-hour build fast. |
| 2026-12-11 | Anonymous reporting allowed; status lookup by reference code. |
| 2026-12-11 | Contact details: coordinators, plus the assigned responder only after accepting and only if the reporter chose that. Responder identity never shown to reporters. |
| 2026-12-11 | Coordinators can assign to a person or open a task to all responders (race-safe claim). |
| 2026-12-11 | Priority score is computed server-side from transparent criteria (urgency base + checkboxes + people at risk). |
| 2026-12-11 | Images stored on private local disk, served only through an authorized route. |
| 2026-12-11 | Preferred deployment: one service (`SERVE_CLIENT=true`) + MongoDB Atlas, to avoid cross-site cookies. |
