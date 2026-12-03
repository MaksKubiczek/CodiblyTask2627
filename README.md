# CodiblyTask2627: EV Charging Assistant

A web app for electric-vehicle drivers that lets them:

1. check how "green" the UK energy mix is today, tomorrow and the day after tomorrow,
2. find the cleanest time window to charge the car (1 to 6 hours),
3. reserve a specific charger for a chosen time slot and manage their reservations.

Energy data comes from the public [GB Carbon Intensity API](https://carbonintensity.github.io/api-definitions/#get-generation-from-to).
**Clean energy** means biomass, nuclear, hydro, wind and solar. The clean share is the sum of their shares in the mix.

> 🚧 **Work in progress.** See [Status and changelog](#status-and-changelog) for what is done.

## Contents

- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Running locally](#running-locally)
- [API](#api)
- [Design decisions](#design-decisions)
- [Testing](#testing)
- [Extras](#extras)
- [Status and changelog](#status-and-changelog)

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Backend | Node.js 22, NestJS 12, TypeScript (ESM) |
| Database | PostgreSQL 17 on [Neon](https://neon.tech) (cloud) / Docker (local), Prisma 7 ORM |
| Tests | Vitest, Supertest |
| Hosting | _planned:_ backend on Render, frontend on Vercel |

## Repository layout

A monorepo (npm workspaces) with two independent applications:

```
apps/
  backend/                 NestJS REST API
    prisma/
      schema.prisma        data model
      migrations/          SQL migrations (incl. hand-written constraints)
      seed.ts              sample chargers
    src/
      common/              cross-cutting: error format, validation, clock
      config/              environment validation
      energy/              energy mix + charging window feature
        domain/            pure calculation logic (no framework, no I/O)
      health/              health check
      prisma/              database client module
    test/                  end-to-end tests (real database)
  frontend/                React SPA
docker-compose.yml         local PostgreSQL
```

_Planned:_ `packages/shared` with API types shared by the web app and a future mobile app.

## Running locally

**Prerequisites:** Node.js 22.22+ (or 24 LTS), npm 11+, and either Docker or a Neon database.

> With npm 10 the install may fail with `Cannot read properties of null (reading 'edgesOut')`, a known npm bug with
> workspaces. Use `npx npm@11 install` or upgrade npm.

```bash
# 1. Install dependencies (all workspaces)
npm install

# 2. Start a local database (skip if you use Neon)
docker compose up -d

# 3. Configure the backend
cp apps/backend/.env.example apps/backend/.env   # adjust DATABASE_URL if needed

# 4. Create the schema and the sample chargers
npm run db:migrate -w @codibly/backend
npm run db:seed -w @codibly/backend

# 5. Run the apps
npm run dev:backend      # http://localhost:3000
npm run dev:frontend     # http://localhost:5173
```

### Environment variables (backend)

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string used by the app. On Neon: the **pooled** URL. |
| `DIRECT_URL` | no | Non-pooled URL used by Prisma CLI (migrations). On Neon: the same host without `-pooler`. Falls back to `DATABASE_URL`. |
| `PORT` | no | HTTP port, default `3000`. |
| `CORS_ORIGINS` | no | Comma-separated allowed origins, default `http://localhost:5173`. |
| `CARBON_INTENSITY_API_URL` | no | Default `https://api.carbonintensity.org.uk`. |

Configuration is validated at startup; a misconfigured deploy fails fast with a readable message.

### Useful scripts

| Command | Description |
|---|---|
| `npm test` | unit tests of all workspaces |
| `npm run test:e2e -w @codibly/backend` | end-to-end tests against the database in `DATABASE_URL` |
| `npm run lint` | lint all workspaces |
| `npm run build` | build all workspaces |
| `npm run db:migrate:dev -w @codibly/backend` | create a new migration after changing `schema.prisma` |
| `npm run db:studio -w @codibly/backend` | browse the database |

## API

Base path: `/api` (except `/health`). Times are ISO 8601 in UTC. Days are **UK calendar days** (Europe/London).

### `GET /api/energy/mix`

Average generation mix for today, tomorrow and the day after tomorrow.

```json
{
  "timezone": "Europe/London",
  "cleanFuels": ["biomass", "nuclear", "hydro", "wind", "solar"],
  "days": [
    {
      "date": "2026-12-05",
      "mix": { "wind": 29.91, "gas": 34.1, "nuclear": 14.2, "...": 0 },
      "cleanShare": 54.39,
      "coverage": { "intervals": 43, "expectedIntervals": 48, "complete": false }
    }
  ],
  "cleanestDate": "2026-12-05",
  "dataFetchedAt": "2026-12-03T18:49:50.004Z",
  "stale": false
}
```

### `GET /api/energy/charging-window?hours={1-6}`

The cleanest window of `hours` full hours within the next 48 hours.

```json
{
  "hours": 3,
  "start": "2026-12-05T03:00:00.000Z",
  "end": "2026-12-05T06:00:00.000Z",
  "cleanShare": 66.37,
  "slots": [{ "from": "2026-12-05T03:00:00.000Z", "to": "2026-12-05T03:30:00.000Z", "cleanShare": 66.1 }],
  "searchRange": { "from": "2026-12-03T19:00:00.000Z", "to": "2026-12-05T19:00:00.000Z" },
  "dataFetchedAt": "2026-12-03T18:49:50.004Z",
  "stale": false
}
```

### `GET /api/energy/forecast`

The clean share of every half-hour slot from the start of today (for charts).

### `GET /health`

`200 {"status":"ok","database":"up"}`, or `503` when the database is unreachable.

### Errors

Every error has the same shape. `code` is stable, so clients can show translated messages:

```json
{ "statusCode": 400, "code": "VALIDATION_FAILED", "message": "hours must be at most 6",
  "details": [{ "field": "hours", "messages": ["hours must be at most 6"] }] }
```

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | invalid or unknown request parameters |
| 422 | `INSUFFICIENT_FORECAST_DATA` | the forecast has no complete window of the requested length |
| 503 | `ENERGY_DATA_UNAVAILABLE` | the Carbon Intensity API is down and nothing is cached |

## Design decisions

### Architecture

- **Monorepo with separate apps.** The frontend and backend are built, tested and deployed independently but versioned
  together, so an API change and its UI change land in one commit.
- **NestJS backend.** Modules, dependency injection and validation out of the box give the project a structure that
  another developer can pick up quickly. The REST API is client-agnostic, so a future **mobile app** can use the same backend.
- **Pure domain logic.** Calculations (`src/energy/domain`) are plain functions with no framework or I/O. They are
  easy to read, test and reuse. Services only orchestrate: fetch data, call the domain, map to the response.
- **Injectable clock.** Logic that depends on "now" receives a `Clock`, so tests can control time.

### Database

- **PostgreSQL + Prisma.** Prisma gives a type-safe client and versioned SQL migrations. Prisma 7 uses the `pg` driver
  adapter, a good fit for a long-running Node server.
- **Rules enforced by the database, not only by code:**
  - an **exclusion constraint** (`EXCLUDE USING gist`) prevents overlapping *active* reservations of the same charger.
    It holds even under concurrent requests, which an "check then insert" in application code cannot guarantee.
    Intervals are half-open `[start, end)`, so back-to-back bookings (10:00–11:00 and 11:00–12:00) are allowed;
  - a **check constraint** limits the duration to 1–6 full hours.
- **Cancelled reservations are kept** (`status = CANCELLED`) for history and no longer block the slot.
- **"My reservations" without accounts:** reservations carry an `ownerId`, an anonymous UUID generated and stored by
  the client. It keeps the app simple (the task does not require authentication) and can later be replaced by a real user id.
- **Neon pooled vs direct connection:** the app uses the pooled endpoint; Prisma migrations use the direct one, because
  they rely on advisory locks that connection poolers do not support reliably.
- **Sample chargers in the UK** (London, Manchester, Edinburgh, Bristol), matching the UK energy data. The seed is
  idempotent (upsert by code), so it is safe to run on every deploy.

### Energy mix and charging window

- **UK calendar days.** "Today" is the day in Europe/London, because that is the grid the data describes. Days are
  built from local midnight, so daylight-saving days correctly have 46 or 50 half-hour slots instead of 48.
- **Daily averages** are plain means of the half-hour shares. All slots have the same length, so this equals the
  time-weighted average.
- **Partial data is reported, not hidden.** The forecast usually ends before the end of the third day. A day's average
  uses the slots that exist, and `coverage` tells the client how complete it is, so the UI can show it.
- **Charging window search range:** from the next half-hour boundary (charging cannot start in the past) to 48 hours
  later. That is how I read "forecast for the next two days".
- **Window algorithm:** an O(n) sliding sum over `hours × 2` consecutive half-hour slots. A window may cross midnight,
  but **never spans a gap** in the data, because the share inside a missing slot is unknown. On a tie the earliest window
  wins (charging sooner is better). The result was cross-checked against a brute-force search on live data.
- **Resilience to the external API:**
  - the forecast is cached for 10 minutes (it changes every 30 minutes upstream), and concurrent requests share one
    upstream call;
  - requests have a timeout and one retry on network/5xx errors;
  - if the API is down, the last forecast of the same day is served with `stale: true`; only without any data the API
    answers 503;
  - malformed entries in the upstream response are skipped instead of failing the whole request.
- **Errors with stable codes** let the frontend (and a mobile app) show clear, translated messages.

## Testing

Run with `npm test` (unit) and `npm run test:e2e -w @codibly/backend` (needs a database).

**What is tested and why.** Tests focus on the places where a bug would silently give the user a wrong answer:

| Area | Why it matters | Examples |
|---|---|---|
| Domain calculations (most tests) | The core value of the app; easy to get subtly wrong | window crossing midnight, gaps in data, ties, 1 h and 6 h windows, partial days, DST days with 46/50 slots, fuels missing from a slot |
| Energy service | Behaviour when the outside world misbehaves | cache TTL, one request for concurrent callers, stale fallback, 503 without data, no stale data after the UK day changes |
| HTTP layer | The contract clients rely on | `hours` validation (0, 7, 2.5, text, missing, unknown params) and the error format |
| API response mapping | Upstream data may be malformed | malformed entries skipped, missing `data` rejected |
| Database constraints | Overlap and duration rules live in SQL | verified on Neon: overlap rejected, back-to-back allowed, other charger allowed, cancelled does not block, 7 h and 90 min rejected |
| e2e | The app boots and talks to the real database | `GET /health` |

Not tested on purpose: framework wiring and trivial getters, which add maintenance cost without catching real bugs.

## Extras

Beyond the requirements (the list will grow):

- `GET /api/energy/forecast` with the half-hourly clean share, for a chart of how clean energy changes over time.
- Data completeness (`coverage`) and freshness (`stale`, `dataFetchedAt`) in API responses.
- Resilient integration with the external API (cache, retry, stale fallback).
- Overlap protection at the database level (safe under concurrent bookings).
- Machine-readable error codes ready for a translated (PL/EN) UI.
- Health check endpoint for the hosting platform.

## Status and changelog

| Area | Status |
|---|---|
| Energy mix API | ✅ done |
| Cleanest charging window API | ✅ done |
| Database schema, migrations, seed | ✅ done (Neon) |
| Reservations API | ⏳ next |
| Frontend | ⏳ planned |
| Deployment | ⏳ planned |

**Changelog** (newest first):

- **Energy API.** Energy mix for 3 days, cleanest charging window, half-hourly forecast; Carbon Intensity API client
  with cache, retry and stale fallback; global validation and error format.
- **Database.** Prisma schema (chargers, reservations) with overlap exclusion and duration constraints; seed with
  5 chargers; Neon connected; `/health` endpoint.
- **Project setup.** Monorepo with npm workspaces, NestJS backend, React + Vite frontend.
