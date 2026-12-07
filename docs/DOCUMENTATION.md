# CodiblyTask2627: EV Charging Assistant: full documentation

[![CI](https://github.com/MaksKubiczek/CodiblyTask2627/actions/workflows/ci.yml/badge.svg)](https://github.com/MaksKubiczek/CodiblyTask2627/actions/workflows/ci.yml)

A web app for electric-vehicle drivers that lets them:

1. check how "green" the UK energy mix is today, tomorrow and the day after tomorrow,
2. find the cleanest time window to charge the car (1 to 6 hours),
3. reserve a specific charger for a chosen time slot and manage their reservations.

Energy data comes from the public [GB Carbon Intensity API](https://carbonintensity.github.io/api-definitions/#get-generation-from-to).
**Clean energy** means biomass, nuclear, hydro, wind and solar. The clean share is the sum of their shares in the mix.

**Live demo:** [codiblytask2627.vercel.app](https://codiblytask2627.vercel.app) · API:
[codibly-ev-api.onrender.com](https://codibly-ev-api.onrender.com/health)

> The API runs on Render's free plan and sleeps after 15 idle minutes: the first request may take up to a minute
> (the app says the server is waking up).

## Contents

- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Running locally](#running-locally)
- [Deployment](#deployment)
- [API](#api)
- [Frontend](#frontend)
- [Design decisions](#design-decisions)
- [Testing](#testing)
- [Extras](#extras)
- [Status and changelog](#status-and-changelog)

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="screenshots/energy-mix.png" alt="Energy mix of today, tomorrow and the day after, with the cleanest day marked"></td>
    <td width="50%"><img src="screenshots/charging-window.png" alt="Cleanest 3-hour charging window and the 48-hour clean energy forecast chart"></td>
  </tr>
  <tr>
    <td align="center"><b>Energy mix</b> of three days, the cleanest one marked</td>
    <td align="center"><b>Best time to charge</b>, with the 48-hour forecast</td>
  </tr>
</table>

<table>
  <tr>
    <td width="70%"><img src="screenshots/booking.png" alt="Booking page in dark mode: station map, charging points, clean share of the chosen window and the week calendar"></td>
    <td width="30%"><img src="screenshots/mobile-energy.png" alt="Energy mix on a phone in dark mode"></td>
  </tr>
  <tr>
    <td align="center"><b>Booking</b> (dark mode): station → point → time, clean share of the window, week calendar</td>
    <td align="center"><b>Phone</b> layout</td>
  </tr>
</table>

<img src="screenshots/reservations.png" alt="My reservations: upcoming ones with Change and Cancel, history, calendar and CSV export">

<p align="center"><b>My reservations</b>: change, cancel, history, export to a calendar or CSV</p>

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite; plain CSS, hand-made SVG charts, own i18n (no UI/chart libraries) |
| Backend | Node.js 22, NestJS 12, TypeScript (ESM) |
| Database | PostgreSQL 17 on [Neon](https://neon.tech) (cloud) / Docker (local), Prisma 7 ORM |
| Tests | Vitest, Supertest (backend), React Testing Library + jsdom (frontend) |
| Hosting | backend on Render (Frankfurt), frontend on Vercel, database on Neon |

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
      common/              cross-cutting: error format, validation, clock, client id
      config/              environment validation
      energy/              energy mix + charging window feature
        domain/            pure calculation logic (no framework, no I/O)
      chargers/            charger list and occupancy
      reservations/        create, list, change, cancel reservations
        domain/            pure reservation rules
      notifications/       email (Brevo / Resend) and SMS ports, message and .ics content
      health/              health check
      prisma/              database client module
    test/                  end-to-end tests (real database)
  frontend/                React SPA
    src/
      api/                 typed API client, response types, anonymous client id
      i18n/                English and Polish texts, formatters
      lib/                 pure helpers: dates, calendar layout, CSV/ICS export, client-side rules,
                           hash routes with parameters, contact checks, distances and map projection
      features/
        energy/            daily mix cards, forecast chart, charging window
        reserve/           charger map and picker, booking / change form, week calendar
        reservations/      my reservations, change, cancel, export
.github/workflows/ci.yml   CI: lint, tests, builds, e2e on a throwaway PostgreSQL
docs/                      this documentation (Markdown and PDF)
docker-compose.yml         local PostgreSQL
```

_Planned:_ `packages/shared` with API types shared by the web app and a future mobile app.

## Running locally

**Prerequisites:** Node.js 22.12+ (or 24 LTS), npm 11+, and either Docker or a Neon database.

> **Never develop against the production database.** With Neon, create a branch for local work (Console → *Branches*
> → *Create branch*, e.g. `dev` from `main`, with the current data) and put its pooled and direct connection strings
> into `apps/backend/.env`. Production (Render) keeps using `main`; the branch can be reset from `main` at any time.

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

In development Vite proxies `/api` to `http://localhost:3000`, so the frontend needs no configuration.

### Environment variables (backend)

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string used by the app. On Neon: the **pooled** URL. |
| `DIRECT_URL` | no | Non-pooled URL used by Prisma CLI (migrations). On Neon: the same host without `-pooler`. Falls back to `DATABASE_URL`. |
| `PORT` | no | HTTP port, default `3000`. |
| `CORS_ORIGINS` | no | Comma-separated allowed origins, default `http://localhost:5173`. |
| `CARBON_INTENSITY_API_URL` | no | Default `https://api.carbonintensity.org.uk`. |
| `APP_URL` | no | Public frontend URL used in links in emails. Default: the first `CORS_ORIGINS` entry. |
| `BREVO_API_KEY` | no | [Brevo](https://www.brevo.com) API key (`xkeysib-…`). Sends to any address once the `MAIL_FROM` sender is verified in Brevo (no own domain needed); used before Resend. |
| `RESEND_API_KEY` | no | [Resend](https://resend.com) API key (`re_…`). Without a verified domain it delivers only to the Resend account's own address. Without either key, emails are only written to the log. |
| `MAIL_FROM` | with Brevo | Email sender, e.g. `Clean Charge <you@gmail.com>`: the sender verified in Brevo (required with `BREVO_API_KEY`). Default `Clean Charge <onboarding@resend.dev>` (Resend's test sender). |
| `TRUST_PROXY_HOPS` | no | Proxies in front of the API whose `X-Forwarded-For` entries are trusted, so the rate limit sees the client's address. Default `0` (local); `1` on Render. More than there really are would let a client choose its own address. |
| `CLIENT_IP_HEADER` | no | Header the edge proxy sets to the client address, used before `TRUST_PROXY_HOPS`, e.g. `cf-connecting-ip` on Render (behind Cloudflare). Only for a header the proxy always overwrites. Default: not used. |
| `RATE_LIMIT_WRITES_PER_MINUTE` | no | Bookings, changes and cancellations per client IP and minute, default `20` (all clients together: six times as many). |
| `RATE_LIMIT_READS_PER_MINUTE` | no | Reads per client IP and minute, default `300`. |
| `MAX_ACTIVE_RESERVATIONS` | no | Upcoming or ongoing reservations one client may hold, default `5`. |

Configuration is validated at startup; a misconfigured deploy fails fast with a readable message.

### Environment variables (frontend)

| Variable | Required | Description |
|---|---|---|
| `VITE_API_URL` | in production | Backend origin, e.g. `https://codibly-api.onrender.com`. Empty = same origin (the dev proxy). |

### Useful scripts

| Command | Description |
|---|---|
| `npm test` | unit tests of all workspaces (backend and frontend) |
| `npm run test:e2e -w @codibly/backend` | end-to-end tests against the database in `DATABASE_URL` |
| `npm run lint` | lint all workspaces |
| `npm run build` | build all workspaces |
| `npm run db:migrate:dev -w @codibly/backend` | create a new migration after changing `schema.prisma` |
| `npm run db:studio -w @codibly/backend` | browse the database |

## Deployment

Live: **https://codiblytask2627.vercel.app** (frontend) and **https://codibly-ev-api.onrender.com** (API).

| Part | Where | Config |
|---|---|---|
| Database | Neon (PostgreSQL 17) | created once; migrations are applied by the backend build |
| Backend | Render web service (free plan, Frankfurt) | [`render.yaml`](../render.yaml) (Blueprint) |
| Frontend | Vercel (static Vite build) | [`apps/frontend/vercel.json`](../apps/frontend/vercel.json) |

**Backend on Render.** Dashboard → *New* → *Blueprint* → this repository. Render reads `render.yaml` and asks for
the secrets:

- `DATABASE_URL`: Neon **pooled** connection string (host with `-pooler`);
- `DIRECT_URL`: Neon **direct** connection string (same host without `-pooler`), used by migrations;
- `CORS_ORIGINS`: the frontend URL, e.g. `https://codibly-task-2627.vercel.app`;
- optional `BREVO_API_KEY` and `MAIL_FROM` (a sender verified in Brevo) to send real email confirmations to any
  address; `RESEND_API_KEY` works too, but without a verified domain only to the Resend account's own address;
- `CLIENT_IP_HEADER=cf-connecting-ip` and `TRUST_PROXY_HOPS=1` (set by `render.yaml`; add them by hand if the
  service was not created from the Blueprint), so the rate limit counts per client and not per proxy node.

The build installs dependencies, compiles the API, applies new migrations (`prisma migrate deploy`) and runs the
idempotent seed; the service starts with `node apps/backend/dist/main.js` and Render checks `GET /health`. Pushes to
`main` that touch the backend redeploy it automatically.

**Frontend on Vercel.** *Add New* → *Project* → import this repository → **Root Directory: `apps/frontend`** →
environment variable `VITE_API_URL` = the Render URL (e.g. `https://codibly-ev-api.onrender.com`) → *Deploy*.
`vercel.json` installs the whole workspace from the repository root and builds the SPA; navigation uses the URL
hash, so no rewrites are needed.

**Free-plan cold start.** Render's free plan stops the backend after 15 idle minutes; the first request then takes up
to about a minute. The frontend allows for it: requests time out after 60 s, reads are retried once on 502/503/504,
and after 5 s of loading the page says the server is waking up.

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

### `GET /api/energy/charging-window?hours={1-6}[&date=YYYY-MM-DD]`

The cleanest window of `hours` full hours within the next 48 hours. With `date` (today, tomorrow or the day after
tomorrow, as UK calendar days) the window must start and end within that day and not in the past; a day outside the
forecast answers `422 DATE_OUT_OF_RANGE`.

```json
{
  "hours": 3,
  "date": null,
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

### `GET /api/energy/window-share?startsAt={ISO, on :00 or :30}&hours={1-6}`

The clean share of one chosen window, e.g. the slot being booked, plus the cleanest window of the same length in the
next 48 hours for comparison. The start must be on a half hour (`422 START_NOT_ALIGNED` otherwise), so the window is
made of whole forecast intervals. A window beyond the forecast is not an error: `cleanShare` is `null` and `coverage`
says how much of the window the forecast covers.

```json
{
  "startsAt": "2026-12-06T10:00:00.000Z", "endsAt": "2026-12-06T12:00:00.000Z", "hours": 2,
  "cleanShare": 61.8,
  "coverage": { "intervals": 4, "expectedIntervals": 4, "complete": true },
  "slots": [{ "from": "2026-12-06T10:00:00.000Z", "to": "2026-12-06T10:30:00.000Z", "cleanShare": 58.2 }],
  "cleanest": { "start": "2026-12-07T02:00:00.000Z", "end": "2026-12-07T04:00:00.000Z", "cleanShare": 74.5 },
  "dataFetchedAt": "…", "stale": false
}
```

### Stations and charging points

A **station** (charging site, "strefa") has several **charging points** ("stanowiska"); a reservation books one
point. Points are coded `<station>-<number>`, e.g. `LDN-01-2` is point 2 of station `LDN-01`.

| Endpoint | Description |
|---|---|
| `GET /api/stations` | Stations (code, name, address, city, coordinates) with their points (`id`, `code`, `number`, power, connector, `status`: `AVAILABLE` / `OUT_OF_SERVICE`), ordered by number |
| `GET /api/chargers` | Every charging point with the data of its station (`stationId`, `stationCode`, `name`, `city`, …) |
| `GET /api/chargers/availability?startsAt=&hours=` | Which points can be booked for that slot: `{ chargerId, code, stationId, number, available, reason: null \| "RESERVED" \| "OUT_OF_SERVICE" }[]`. Shows free / taken points in the form and suggests another point (same station first) when one is taken. |
| `GET /api/chargers/{id}` | One charging point |
| `GET /api/chargers/{id}/occupancy?from=&to=` | Reserved slots of the point in `[from, to)`, default the next 7 days, max 31 days. Owners are not disclosed. |

```json
{ "chargerId": "…", "from": "…", "to": "…",
  "reserved": [{ "startsAt": "2026-12-28T20:00:00.000Z", "endsAt": "2026-12-28T23:00:00.000Z" }] }
```

### Reservations

Reservations belong to the calling client, identified by the **`X-Client-Id`** header (a UUID the client generates
once and stores, see [Design decisions](#database)).

| Endpoint | Description |
|---|---|
| `GET /api/reservations` | The client's reservations (active and cancelled), soonest first |
| `POST /api/reservations` | Create: `{ "chargerId": "uuid", "startsAt": "2026-12-04T10:00:00Z", "hours": 3 }` → `201`. Optional `contactEmail` and `contactPhone` (international format; spaces, dashes and a `00` prefix are normalised, e.g. `"+48 600 700 800"` → `"+48600700800"`) and `language` (`"en"` or `"pl"`, default `"en"`): the language of the emails about this reservation, stored with it. Optional **`Idempotency-Key`** header (see below). |
| `PATCH /api/reservations/{id}` | Change an **upcoming** reservation: `{ "startsAt": "…", "hours": 2, "chargerId"?: "uuid" }` → `200`. Atomic: if the new time is taken, the reservation stays as it was (`409 SLOT_TAKEN`). |
| `DELETE /api/reservations/{id}` | Cancel (kept as `CANCELLED`); idempotent → `200` |

```json
{
  "id": "35eec7ca-…",
  "charger": { "id": "…", "code": "BRS-01", "name": "Bristol Temple Quay", "city": "Bristol" },
  "startsAt": "2026-12-28T20:00:00.000Z",
  "endsAt": "2026-12-28T23:00:00.000Z",
  "hours": 3,
  "status": "ACTIVE",
  "state": "UPCOMING",
  "createdAt": "…",
  "cancelledAt": null,
  "contact": { "email": "driver@example.com", "phone": null }
}
```

**Notifications.** When a reservation with a contact is created, changed or cancelled, the user gets an email with
the details and an `.ics` attachment (a 30-minute reminder; a change updates and a cancellation removes the same
calendar event). Emails are written in the language the reservation was booked in (the app sends its current
language, Polish or English), so a later change or cancellation keeps that language. Google Calendar ignores a
cancellation inside an attachment, so the cancellation email also asks the user to delete the event from their
calendar themselves. An SMS text is prepared too, but only logged: no SMS provider is connected (see
[Design decisions](#notifications)). Delivery never delays or fails the request.

`state` is derived from the status and the current time: `UPCOMING`, `ONGOING`, `COMPLETED` or `CANCELLED`.

**Idempotent booking.** A client may send an `Idempotency-Key` header (8–64 characters, e.g. a UUID) with
`POST /api/reservations`. Repeating the request with the same key (a double click, a retry after a timeout) creates
nothing new: the response is the reservation from the first request, with status `200` and the header
`Idempotent-Replayed: true`. Reusing a key for a different booking answers `422 IDEMPOTENCY_KEY_REUSED`.

**Reservation rules:** 1–6 full hours (the client sends `hours`, the end is derived), not in the past, start on a
30-minute boundary (:00 or :30), at most 30 days ahead, no overlap with another active reservation of the same charger
(back-to-back is fine; different chargers can be booked at the same time).

### `GET /health`

`200 {"status":"ok","database":"up"}`, or `503` when the database is unreachable.

### Errors

Every error has the same shape. `code` is stable, so clients can show translated messages:

```json
{ "statusCode": 400, "code": "VALIDATION_FAILED", "message": "hours must be at most 6",
  "details": [{ "field": "hours", "messages": ["hours must be at most 6"] }],
  "requestId": "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed" }
```

Every response has an `X-Request-Id` header (the client's own, if it sends a valid one); error bodies repeat it as
`requestId`, so a reported error can be found in the server log.

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | invalid or unknown request fields/parameters |
| 400 | `CLIENT_ID_REQUIRED` | missing or invalid `X-Client-Id` header |
| 400 | `INVALID_RANGE` | occupancy `to` not after `from`, or longer than 31 days |
| 400 | `INVALID_JSON` | the request body is not valid JSON |
| 400 | `INVALID_IDEMPOTENCY_KEY` | malformed `Idempotency-Key` header |
| 404 | `NOT_FOUND` | unknown route |
| 404 | `CHARGER_NOT_FOUND` | unknown charger |
| 404 | `RESERVATION_NOT_FOUND` | unknown reservation, or one of another client |
| 409 | `SLOT_TAKEN` | the charger is already reserved for part of the time; `details.conflicts` lists the taken slots |
| 409 | `RESERVATION_ENDED` | cancelling a reservation that has already ended |
| 409 | `CHARGER_UNAVAILABLE` | the charger is out of service |
| 409 | `RESERVATION_NOT_EDITABLE` | changing a reservation that is ongoing, finished or cancelled |
| 422 | `IDEMPOTENCY_KEY_REUSED` | the `Idempotency-Key` was already used for a different booking |
| 422 | `DATE_OUT_OF_RANGE` | charging window `date` is not today, tomorrow or the day after |
| 422 | `START_IN_PAST` / `START_NOT_ALIGNED` / `TOO_FAR_AHEAD` / `INVALID_DURATION` | reservation rule broken |
| 422 | `INSUFFICIENT_FORECAST_DATA` | the forecast has no complete window of the requested length |
| 422 | `TOO_MANY_RESERVATIONS` | the client already holds the maximum of active reservations; `details.limit` |
| 429 | `RATE_LIMITED` | too many requests from this address (or from everyone) in a minute; `Retry-After` header and `details.retryAfterSeconds` |
| 500 | `INTERNAL_ERROR` | unexpected error (details only in the server log, under the request id) |
| 503 | `ENERGY_DATA_UNAVAILABLE` | the Carbon Intensity API is down and nothing is cached |

`400` means a malformed request, `422` a well-formed request that breaks a business rule, `409` a conflict with the
current state of data.

## Frontend

One page with three tabs (the tab is kept in the URL hash, so reload and the back button work):

1. **Energy mix**: a card per day (today, tomorrow, day after) with the clean share, a 100% stacked bar of the sources
   and a ★ badge on the cleanest day, plus a one-line summary. Partial days say how much of the day the forecast covers.
   "Show the numbers" opens a table with every fuel. Below: **best time to charge**: pick 1–6 h and either the next
   48 hours or one day (today / tomorrow / day after), get the start, end
   and average clean share, highlighted on a 48-hour forecast chart (hover a bar for its value). "Book a charger for
   this time" opens the booking form already filled in.
2. **Book a charger**, in three steps:
   1. **station**: a **map of Great Britain** with the stations (London has an enlarged inset; click a dot to
      choose) next to station cards (number of points and how many work, top power, connectors; a station with no
      working point is greyed out). **"Nearest to me"** asks the browser for the location, sorts the cards by
      distance and selects the nearest station that can be booked;
   2. **charging point** of that station: power, connector and whether it is free or taken at the chosen time; a
      free point is preselected, one out of service cannot be chosen;
   3. **time**: a booking form (the start is a day plus a list of half hours, so an invalid time cannot be picked) with an optional **email for notifications** (checked before sending, remembered on this device only
   if you tick it) and a **week calendar** of the selected charger showing booked slots, your own bookings and the
   current selection. Clicking a free hour sets the start. Weeks can be browsed up to the 30-day booking limit.
   Under the time fields, **clean energy in this window**: the forecast clean share of exactly the chosen slot, the
   energy at the point's full power (e.g. 150 kW × 2 h = up to 300 kWh, about 186 kWh of it clean), and, when a
   noticeably cleaner window of the same length exists in the next 48 hours, a one-click "Use this time". The
   confirmation dialog repeats the share.
   **Copy link** shares the form as it is: `#/reserve?charger=LDN-01-2&start=…&hours=3` opens it filled in (an
   older link with a station code, `charger=LDN-01`, selects the station and a free point).
3. **My reservations**: upcoming and history, state badges, contact details, **change** (opens the booking form in
   edit mode: pick another time or charger, the reservation's own slot does not block it), cancel with confirmation,
   export to calendar (`.ics` with a 30-minute reminder) and CSV.

**Every change to data is confirmed first.** Booking, changing and cancelling open a dialog with exactly what is
about to happen (charger, address, time, duration, notifications; before → after for a change); only "Confirm"
sends the request. Cancelling is styled as dangerous and the focus starts on "Keep it", so Enter does not cancel by
accident.

Errors are shown next to what caused them, in the user's language, from the API's error `code`. A taken slot lists the
conflicting bookings and offers the chargers that are free at that time (one click switches to it). While data loads,
pages show **skeleton placeholders** in the shape of the content (day tiles, charger cards, reservation rows) under
the page title, instead of a blank page. The form checks the simple rules (start in the past, half hour, 30 days) before sending, so
the user gets instant feedback; the backend stays the source of truth.

## Design decisions

### Architecture

- **Monorepo with separate apps.** The frontend and backend are built, tested and deployed independently but versioned
  together, so an API change and its UI change land in one commit.
- **NestJS backend.** Modules, dependency injection and validation out of the box give the project a structure that
  another developer can pick up quickly. The REST API is client-agnostic, so a future **mobile app** can use the same backend.
- **Pure domain logic.** Calculations (`src/energy/domain`) are plain functions with no framework or I/O. They are
  easy to read, test and reuse. Services only orchestrate: fetch data, call the domain, map to the response.
- **Injectable clock.** Logic that depends on "now" receives a `Clock`, so tests can control time.
- **One request pipeline for cross-cutting concerns** (`common/http`, wired in `app.setup.ts` and `AppModule`):
  1. `requestIdMiddleware`: every request gets an id (`X-Request-Id`);
  2. `accessLogMiddleware`: one log line per request (method, path, status, duration, request id);
  3. CORS (allows `X-Client-Id`, `Idempotency-Key`, `X-Request-Id`; exposes `X-Request-Id`, `Idempotent-Replayed`);
  4. global `ValidationPipe`: whitelisted DTOs, unknown fields rejected, precise messages;
  5. controller → service → domain;
  6. `AllExceptionsFilter`: **every** error (ours, Nest's 404, malformed JSON, unexpected crashes) leaves in the same
     format with a stable `code` and the request id. Stack traces stay in the log.

  Rate limiting (`RateLimitGuard`, see "Abuse protection") runs as a global guard before the controllers;
  authentication would be added the same way, without touching controllers.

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
- **Stations and charging points.** `stations` holds the site (name, address, location), `chargers` its points
  (number, power, connector, status), unique on (station, number). A reservation books a point, so the existing
  exclusion constraint on `reservations.charger_id` already means "one booking per point at a time", while different
  points of one station can be booked for the same time. The migration is **data-preserving**: every existing charger
  becomes point 1 of its own station with the code `<old code>-1`, so existing reservations keep their point and slot.
- **Sample stations in the UK** (London, Manchester, Edinburgh, Bristol), matching the UK energy data: six stations with
  four or five points each (25 in total), one point out of service at King's Cross and one whole station under
  maintenance (to show how the app handles both). The seed is idempotent (upsert by code), so it is safe to run on
  every deploy.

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
- **Clean share of a booked window.** `GET /api/energy/window-share` averages the half-hour intervals of the window
  with equal weights. That is exact only because reservations start on a half hour (see "Why 30 minutes, not 15"):
  the window is always made of whole forecast intervals. Intervals the forecast does not cover are left out and
  reported in `coverage`, a gap is skipped rather than guessed, and a window beyond the forecast (about two days)
  gets `null` instead of a made-up number. The UI shows the energy figures at the point's full power as an upper
  bound and says that a car often charges slower.
- **Errors with stable codes** let the frontend (and a mobile app) show clear, translated messages.

### Frontend

- **Few dependencies.** React only; no router, UI kit, chart, date or i18n library. The app has three views, two
  charts and two languages, which a small amount of own code covers well, and the task asks not to add technologies
  beyond the requirements. Charts are plain SVG/CSS.
- **Feature folders** (`features/energy`, `features/reserve`, `features/reservations`) with pure helpers in `lib/`,
  so logic such as the calendar layout or the ICS export is tested without rendering anything.
- **One typed API client** (`api/client.ts`), the frontend's request pipeline: adds `X-Client-Id` and (for bookings)
  `Idempotency-Key`, aborts after 60 s (`TIMEOUT`), retries **idempotent** requests (GET, DELETE) once on a network
  error or 502/503/504 (a free-tier server waking up), never retries a POST or PATCH on its own, and turns error bodies into an
  `ApiError` with the stable `code` and the request id (shown as an error reference for server errors). The UI never
  parses responses itself.
- **Only valid start times can be chosen.** Reservations start on a half hour, so the start is a date field and a
  list of the 48 half hours (already-past ones greyed out) instead of a free time field, where any minute could be
  typed. A start from a link is moved to the next half hour; a reservation being changed keeps its own time. The server still validates
  every request (`START_NOT_ALIGNED`), so a tampered form or a direct API call cannot get around the rule.
- **Confirmation dialogs instead of `window.confirm`.** Booking, changing and cancelling are the actions that write to
  the database, so each asks first in an own accessible dialog (`role="dialog"` / `alertdialog`, `aria-modal`, focus
  moved in and given back, Tab kept inside, Escape and a click outside go back, no second confirm while the request
  runs). `window.confirm` cannot show the details, cannot be translated or styled, and blocks the page.
- **Edge cases around those actions:**
  - the rules are checked again when the user confirms, because the dialog may have stayed open past the start time;
  - a charger the user (or a link, or the reservation being changed) chose is never silently swapped for another one
    when it goes out of service: nothing is selected and the page says why;
  - "Save changes" stays disabled until the time, duration or charger actually differs (no pointless writes);
  - cancelling an ongoing reservation warns that it ends the charging now;
  - when a cancel finds the list out of date (the reservation ended or is gone), the page explains it and reloads the
    list, instead of a message that disappears with the row;
  - a double click on the form button opens one dialog, and a double click on "Confirm" sends one request (plus the
    idempotency key on the server side).
- **Routing with parameters, without a router library.** The page and the booking values live in the URL hash
  (`#/reserve?charger=…&start=…&hours=…`, `&edit=<id>` for a change), so links can be shared and bookmarked. Values
  from the address bar are untrusted: each is checked (code format, real date, 1–6 hours, UUID) and invalid ones are
  dropped.
- **Map without a map library.** The chargers are in a handful of cities, so a simplified coastline (about 120
  points) drawn as SVG with an equirectangular projection is enough; no tiles, no API key, no third-party requests,
  and it follows the theme. London's chargers are kilometres apart, so they get an enlarged inset instead of
  overlapping dots. The map is a mouse shortcut: the cards next to it are the accessible control.
- **Location stays in the browser.** "Nearest to me" uses the browser's geolocation once, on request, with low
  accuracy (a city is enough), and computes great-circle distances locally; the position is never sent to the server
  or stored. A denied or failed request is explained and the list keeps its order.
- **Anonymous identity.** A random UUID is created on the first visit and kept in `localStorage`; "my reservations" are
  the reservations of this browser.
- **Time zones.** Energy days are UK calendar days (labelled by date). All times are shown in the user's own time
  zone, which is stated under the chart and the calendar. Calendar days are built from local midnight, so DST days
  with 23 or 25 hours are drawn correctly.
- **Charts and colours.** Clean sources have their own colours, chosen to match intuition (hydro blue, solar yellow, wind teal, biomass green, nuclear violet), and fossil/other sources are greys, so the green part
  of each bar stands out and the chart needs only five hues (their order was checked for colour-blind separation in
  both themes). Coal, oil and "other" are tiny in GB and share one grey in the bar; the numbers table lists them
  separately. Every chart has a legend and a text or table alternative.
- **Dark / light mode** follows the OS until the user picks one; **PL / EN** follows the browser language until the
  user picks one. Both choices are remembered.
- **Accessibility.** Real form controls (radio groups, labels), visible focus, `role="alert"` for errors, `aria-live`
  for results, keyboard-reachable calendar cells.

### Reservations

- **Overlap is decided by the database.** The service just inserts; if PostgreSQL raises the exclusion violation
  (SQLSTATE `23P01`), the API answers `409 SLOT_TAKEN` and lists the conflicting slots so the UI can say what is taken.
  A "check, then insert" in code would let two simultaneous requests both pass; an e2e test fires two concurrent
  bookings of the same slot and expects exactly one `201` and one `409`. (With Prisma 7 driver adapters the SQLSTATE
  arrives in `meta.driverAdapterError.cause`; `common/postgres-errors.ts` hides that detail.)
- **Double click / retry → one reservation (idempotency).** The frontend creates one `Idempotency-Key` per booking
  attempt and sends it with the request; a double click, a second submit or a retry after a timeout reuses it. The
  backend stores the key with the reservation under a **unique index on (owner, key)**, so even two identical requests
  arriving at the same moment cannot both insert: the loser hits the unique (or exclusion) constraint, finds the
  winner's reservation by the key and returns it (`200`, `Idempotent-Replayed: true`). Without this, the second
  click would answer `409 SLOT_TAKEN` against the user's own fresh booking. The UI additionally ignores a submit while
  one is in flight. An e2e test fires the same request twice in parallel and expects one reservation.
- **Charger availability is part of the booking transaction.** A charger can be `OUT_OF_SERVICE` (the seed has one).
  The booking runs in a transaction that reads the charger with `SELECT … FOR SHARE` before inserting, so a charger
  cannot be switched off between the check and the insert: such an update waits for the booking to finish, and vice
  versa. Booking it answers `409 CHARGER_UNAVAILABLE`. Existing reservations of a charger taken out of service are
  kept; cancelling them would be an operator decision.
- **When the slot is taken, the UI suggests alternatives.** `GET /api/chargers/availability` tells which chargers are
  free for the same time. It is advisory: the booking itself is still decided by the database.
- **The client sends `startsAt` + `hours`, not an end time.** A reservation is then always a whole number of hours by
  construction; the database check constraint is the second line of defence.
- **Times must include a time zone** (`Z` or `+01:00`). A bare `2026-12-04T10:00` is ambiguous and is rejected.
- **Extra rules of my own**, documented in the API: starts on a half hour and at most 30 days ahead.
- **Why 30 minutes, not 15.** Starts used to be on a quarter hour. The forecast comes in 30-minute intervals, and the
  clean share of a reservation is only exact when it starts on an interval boundary: a start at 11:45 covers half of
  the 11:30–12:00 interval, so its share would need weights, and even weights assume the mix is constant within the
  interval, which it is not. Half-hour starts match the data, the cleanest window (which always starts on a half
  hour) can still be booked as it is, and the calendar stays readable. Reservations made under the old rule stay
  valid; when one of them is changed, its own time is kept in the list, and a new time must be on a half hour. In time
  zones with a 15- or 45-minute offset (e.g. Nepal) the half hours fall on :15 / :45 local time; the app targets UK
  chargers, so the grid follows UTC, like the forecast.
- **Cancelling is a soft delete** (`status = CANCELLED`, `cancelledAt`): the user keeps a history, and the exclusion
  constraint ignores cancelled rows, so the slot is free again. Cancelling is idempotent, allowed for upcoming and
  ongoing reservations (frees the charger early) and refused for finished ones. The write is conditional (still
  active and not ended), so of two concurrent cancels only one sends the notification, and a reservation that ended
  between reading and writing is not cancelled.
- **Another client's reservation answers 404**, not 403, so reservation ids cannot be probed.
- **Occupancy endpoint** exposes only the reserved times of a charger (no owners), which is what the calendar and the
  "is this slot free?" check in the UI need.
- **Rules as pure functions** (`reservations/domain`), with the current time injected, so every edge (exactly now,
  one minute in the past, the 30-day limit) is unit tested without a database.
- **Changing a reservation is one atomic update**, not cancel + create. The update runs in a transaction with the
  same charger lock and is conditional (`WHERE status = 'ACTIVE' AND starts_at > now`), so a reservation that started
  or was cancelled in the meantime is not moved; the exclusion constraint checks the new time against **other**
  reservations only (a row never conflicts with itself), so moving a booking by an hour onto part of its own old slot
  works. If the new slot is taken, nothing changes: the user never ends up with neither the old nor the new booking.
  Only upcoming reservations can be changed (`RESERVATION_NOT_EDITABLE`); an ongoing one can still be cancelled.
- **Shared HTTP setup.** `configureApp()` (prefix `/api`, CORS incl. the `X-Client-Id` header) is used both by
  `main.ts` and by the e2e tests, so tests hit exactly the production routes.

### Notifications

- **Optional contact, validated on both sides.** The booking form asks only for an email, because no SMS provider
  is connected and a phone field would promise a text that never comes. The API still accepts an optional phone,
  so an SMS provider can be added without changing the contract. The phone must be international
  (E.164, `+` and the country code), because the app serves the UK and users from abroad; spaces, dashes, brackets
  and a `00` prefix are normalised. The database repeats the format as a `CHECK` constraint.
- **Ports and adapters.** The service talks to an `EmailSender` and an `SmsSender` interface. Email goes through
  **Brevo's or Resend's HTTP API with plain `fetch`** (no SDK, one small class each). Brevo comes first: it sends to
  any recipient from a single verified sender address, while Resend without an own domain only reaches the account
  owner, which is not enough for a demo others try out. Without either key, a log adapter writes the message to the
  log instead, which is also what runs locally and in tests. SMS has only the log adapter: a provider
  such as Twilio costs money per message and needs a verified sender, so it is left as one class to add, with the
  message text already prepared and tested.
- **Best effort, never in the way.** Notifications are sent after the database commit and are not awaited by the
  request; a failing provider is logged and never turns a successful booking into an error.
- **Privacy in logs.** Addresses are masked (`m***@example.com`, `+486***00`).
- **Calendar-friendly.** Every email carries an `.ics` event with a stable UID, so a change updates and a cancellation
  (`METHOD:CANCEL`) removes the same event in the user's calendar; the event has a 30-minute reminder.

### Abuse protection

There are no user accounts (the task does not ask for them), so the client id is only a UUID the browser makes up,
and anyone can type any email address. Without limits a script could block every charging point for 30 days or
use the app to send emails to strangers from the sender's address. The limits, all in the app's own code (no
extra library or service):

- **Rate limit per IP address** (global guard, fixed one-minute windows): 20 bookings / changes / cancellations and
  300 reads per minute, `429 RATE_LIMITED` with `Retry-After` over it; the health check is exempt. A cap on changes
  from all addresses together (six times the per-address limit) holds even if someone rotates addresses.
- **Client address behind the proxy.** Render sits behind Cloudflare, and its proxy appends to `X-Forwarded-For`
  instead of replacing the header, so `trust proxy: true` would let a client send its own fake address. A fixed hop
  count is not enough either: checked in production, the last entry is a different Cloudflare node on almost every
  request, so the per-address limit never filled up. The guard therefore reads `CF-Connecting-IP`
  (`CLIENT_IP_HEADER`), which Cloudflare sets to the client address itself and overwrites when a client sends it.
  Without that setting (locally, other hosting), Express's `request.ip` with `TRUST_PROXY_HOPS` entries trusted from
  the right is used.
- **At most 5 active reservations per client** (`422 TOO_MANY_RESERVATIONS`). Checked in the booking transaction
  under a PostgreSQL advisory lock on the client id, so parallel requests of one client cannot pass it together.
- **Email caps:** at most 10 emails per recipient address and 250 in total per day (the free Brevo plan allows
  300). Over a cap the booking still succeeds and the email is only logged, so the app cannot flood someone's inbox
  or use up the sender's quota.
- **Limitations, on purpose.** Counters live in memory: enough for the single instance on Render, reset by a
  restart (which only loosens them); several instances would need a shared store such as Redis. A determined
  attacker with many addresses is slowed down, not stopped: real protection would need user accounts or a CAPTCHA,
  both beyond the task.

## Testing

Run with `npm test` (backend and frontend unit/component tests) and `npm run test:e2e -w @codibly/backend` (needs a
database).

**Continuous integration.** [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on every push to `main`
and every pull request, in two parallel jobs:

1. **Lint, test, build:** `npm ci` (npm 11, as on Render and Vercel), Prisma client, `npm run lint`, `npm test`
   (backend and frontend) and `npm run build` (both apps, incl. the TypeScript check of the frontend);
2. **End-to-end tests:** a throwaway PostgreSQL 17 service container, all migrations from an empty database, the seed,
   then `npm run test:e2e`. This also proves that the migrations and the seed work from scratch, and the tests never
   touch the Neon databases.

A red check shows a problem before Render and Vercel deploy the push; the badge at the top shows the state of `main`.

**What is tested and why.** Tests focus on the places where a bug would silently give the user a wrong answer:

| Area | Why it matters | Examples |
|---|---|---|
| Domain calculations (most tests) | The core value of the app; easy to get subtly wrong | window crossing midnight, gaps in data, ties, 1 h and 6 h windows, partial days, DST days with 46/50 slots, fuels missing from a slot |
| Energy service | Behaviour when the outside world misbehaves | cache TTL, one request for concurrent callers, stale fallback, 503 without data, no stale data after the UK day changes |
| Reservation rules | Decide what a user may book or cancel | 1–6 h, past by one minute, exactly now, half-hour alignment (:15 / :45 rejected), 30-day limit, derived state at boundaries, cancelling finished / cancelled reservations |
| Reservation and charger services (mocked Prisma) | Every branch of the workflow, incl. database errors that are hard to provoke on purpose | lock taken before insert / move, out-of-service and vanished charger, exclusion violation → `SLOT_TAKEN` with conflicts (own reservation excluded on a change), FK → 404, unexpected errors not hidden, idempotent replay (also after the start passed), key reused for another charger / start / duration → 422, losing a concurrent duplicate returns the winner, unchanged change writes nothing, row changed between read and write → 409, concurrent cancels notify once, notification failure or hang never affects the booking, availability reasons, occupancy range limits |
| Stations and charging points | Two drivers at one station must not block each other, one point never twice | stations with points in order, flat point list with its station, availability per point (a booking blocks only its own point, the station is given for suggestions), reservation names the point and its station, the email names the point; e2e on PostgreSQL: points numbered from 1 and coded `<station>-<number>`, **two points of one station booked for the same time, the same point refused** |
| Clean share of a window | A wrong number would mislead the driver choosing when to charge | equal-weight average of whole half-hour intervals, start on :30, half-open ends, part of the window beyond the forecast, none at all → `null`, a gap skipped, duplicate interval counted once, non-30-minute intervals ignored, start on :15 / :45 refused; service: share + cleanest window, offset in the start, 422 off the grid without calling the API, shared cache; HTTP: validation of `startsAt` and `hours` |
| Shared validators | Wrong dates must not get in, valid ones must | `+05:45` offsets, 29 February only in leap years, impossible days and hours, missing time zone, Postgres error shapes of the driver adapter |
| HTTP layer | The contract clients rely on | `hours`, `startsAt`, `chargerId` validation (missing, wrong type, no time zone, impossible date, unknown fields), `X-Client-Id` required, precise error messages |
| API response mapping | Upstream data may be malformed | malformed entries skipped, missing `data` rejected |
| Reservations e2e (real PostgreSQL) | Overlap protection lives in SQL and must work through the whole stack | create, overlap → 409 with conflicts, back-to-back and other charger allowed, past → 422, unknown charger → 404, lists scoped per client, occupancy, cancel only own and idempotent, cancelled slot is free again, **two concurrent bookings → exactly one succeeds**, **double click with one `Idempotency-Key` → one reservation (201 + replayed 200)**, key reused for another booking → 422, out-of-service charger → 409, availability, malformed JSON → `INVALID_JSON` with request id |
| HTTP pipeline | Consistency of every error, also those the app does not raise itself | request id generated / echoed / unsafe one replaced, API errors kept, crash → generic 500 without leaking the message, unknown route → `NOT_FOUND`, malformed JSON → `INVALID_JSON` |
| e2e | The app boots and talks to the real database | `GET /health` |
| Abuse protection | Without limits one script could block every point or send emails to strangers | limit per key and window, wait time, new window, per-IP and global change limits, reads counted apart, client address from the edge header (one client through different proxy nodes, fallback when missing or invalid, ignored unless configured), health check exempt, active reservation limit checked under an advisory lock before inserting, email caps per recipient (case-insensitive) and per day, limit settings validated; e2e on PostgreSQL with low limits: the limit of active reservations (`422`, freed again by a cancellation), `429` with `Retry-After` over the write limit also with a made-up `X-Forwarded-For`, reads and health still answered |
| Booking language (e2e) | Emails must go out in the language the driver booked in | `pl` stored with the reservation, `en` by default, an unsupported language (`de`) → `400` |
| Notifications | Wrong text or a broken calendar file reaches the user's inbox | email text in UK time, HTML escaping, `.ics` with UID, reminder and `METHOD:CANCEL`, SMS length, masked logs, Resend request (auth, base64 attachment) and error, nothing sent without a contact, a failing channel does not fail the others |
| Contact and change (HTTP + e2e) | Bad data must not get in; a change must not lose a booking | email/phone normalised and rejected with precise messages, contact not accepted on a change, change to an overlapping-own slot, to another charger, onto a taken slot (stays unchanged), out-of-service charger, someone else's, cancelled → `RESERVATION_NOT_EDITABLE` |
| Frontend helpers | Dates and exports are easy to get wrong silently | calendar blocks crossing midnight and on a 25-hour DST day, half-open overlaps, week starting on Monday, CSV quoting, ICS in UTC with escaping, reminder and only active bookings, client-side booking rules, URL parameters (round trip, invalid values dropped), contact checks and normalisation, great-circle distances and the map projection |
| Frontend API client | Every screen relies on it | `X-Client-Id` sent and kept, `Idempotency-Key` sent, read retried once on 503, booking never retried, timeout, request id kept, error body → `ApiError` with code and details, network error, non-JSON error page |
| Frontend components | What the user actually sees, tested through roles and text like a user | station cards (points, working points, top power, connectors), a station with no working point not selectable, points with power / connector / free / taken / out of service, a free point preselected, the exact point the user or a link picked is booked, an older station link, a broken chosen point not swapped, alternatives from the same station first, clean share of the window with the energy estimate, a cleaner window suggested only when ≥ 5 points better and moved to in one click, partial / missing forecast, the share in the confirmation, an answer for an old window never shown, cleanest-day badge, partial-day note, day without data, numbers table, window search → result → "book this" hand-off, translated error for a too-short forecast, search limited to a chosen day and its "does not fit" message, stale-data warning, booking a chosen charger, out-of-service charger not selectable, **double click sends one request**, same idempotency key on a repeated attempt and a new one after a change, free chargers suggested after `SLOT_TAKEN`, skeleton under the title while loading, `SLOT_TAKEN` with the conflicting slot, past start rejected without a request, calendar marks own vs. others' bookings, nothing sent before confirming, booking summary in the dialog, "Go back" sends nothing, cancel dialog with details and the focus on "Keep it", Escape / "Keep it" cancel nothing, ongoing-cancel warning, out-of-date list refreshed with an explanation, unchanged edit cannot be saved, chosen charger out of service not swapped, dialog focus trap / Escape / click outside / no dismiss while pending, empty state, contact sent normalised and remembered on request, invalid phone stopped before sending, charger filled in from a shared link, change sent as PATCH without blocking its own slot, a reservation that can no longer be changed, map click selects (not an out-of-service charger), "nearest to me" sorts and selects, denied location explained |
| Translations | A missing Polish text or placeholder would show up as a bug | every key translated, same placeholders in both languages, locale number formats |

The e2e tests use the database in `DATABASE_URL`. They create reservations for random client ids 20–25 days ahead
and delete them afterwards, but they must never run against production: locally `DATABASE_URL` points at a **`dev`
branch of the Neon database** (a copy of production with its own address, see "Running locally") or at Docker.

Frontend tests mock the API client and run in jsdom with a fixed time zone (Europe/London), so date formatting is
deterministic. Not tested on purpose: framework wiring, trivial getters and CSS, which add maintenance cost without
catching real bugs; the layout was checked by hand on desktop and mobile widths in both themes.

## Extras

Beyond the requirements (the list will grow):

- `GET /api/energy/forecast` with the half-hourly clean share, for a chart of how clean energy changes over time.
- Data completeness (`coverage`) and freshness (`stale`, `dataFetchedAt`) in API responses.
- Resilient integration with the external API (cache, retry, stale fallback).
- Overlap protection at the database level (safe under concurrent bookings), with the conflicting slots in the error.
- Charger occupancy endpoint for the calendar; reservation `state` (upcoming / ongoing / completed / cancelled).
- Reservation history: cancelled reservations are kept, cancelling is idempotent.
- Machine-readable error codes behind a translated (PL/EN) UI.
- Health check endpoint for the hosting platform.
- **UI:** Polish / English, dark / light mode, responsive layout (phone to desktop).
- **Hand-made SVG chart** of the 48-hour clean-energy forecast with the recommended window highlighted and hover values.
- **One click from "best time to charge" to a pre-filled booking.** The best time can also be searched within a
  chosen day.
- **Safe against double clicks and retries** (idempotency keys) and **suggestions of free chargers** when the chosen
  one is taken; chargers can be out of service.
- **Skeleton loading** placeholders; request ids in error bodies and logs; one error format for everything.
- **Week calendar** of a charger: booked slots, own bookings, current selection, click a free hour to book it.
- **Export** of reservations to a calendar (`.ics`, opens in Google Calendar / Outlook / Apple Calendar) and to CSV.
- Numbers table for the energy mix (exact values, also an accessible alternative to the chart).
- **Email confirmations** (Brevo or Resend) with a calendar event and a reminder, for bookings, changes and cancellations;
  SMS prepared behind the same interface.
- **Change a reservation** (time and/or charger) atomically instead of cancelling and booking again.
- **Map of chargers** (hand-made SVG with a London inset) and **"nearest to me"** sorting by distance.
- **Shareable booking links** (`Copy link`), also used to open a reservation for changes.

## Status and changelog

| Area | Status |
|---|---|
| Energy mix API | ✅ done |
| Cleanest charging window API | ✅ done |
| Database schema, migrations, seed | ✅ done (Neon) |
| Chargers and reservations API | ✅ done |
| Frontend | ✅ done |
| Deployment | ✅ live: [frontend](https://codiblytask2627.vercel.app) (Vercel), [API](https://codibly-ev-api.onrender.com/health) (Render), database on Neon |

**Changelog** (newest first):

- **Tabs on phones.** Below 560 px the three main tabs share the width and wrap to two lines when needed, so
  "My reservations" is no longer cut off at the edge (checked at 320 and 375 px, Polish and English).

- **Screenshots.** The README and this documentation show the app: energy mix, best time to charge, booking (dark
  mode), my reservations and the phone layout, taken from production (`docs/screenshots/`).

- **Rate limit per client behind Cloudflare.** Checked in production: the per-address limit never filled up,
  because Render's traffic comes through Cloudflare and every request showed another proxy node's address. The
  client address is now read from `CF-Connecting-IP` (`CLIENT_IP_HEADER`, set in `render.yaml`), which Cloudflare
  sets itself; locally the socket address is used as before.

- **Continuous integration.** GitHub Actions runs lint, unit and component tests and both builds, and the e2e tests on
  a throwaway PostgreSQL (migrations and seed from an empty database) for every push and pull request; badge in the
  README.

- **Separate development database, more e2e tests.** Local work and e2e tests run on a `dev` branch of the Neon
  database instead of production. New e2e suite on PostgreSQL: the limit of active reservations, `429` over the
  write limit (not bypassed with a made-up `X-Forwarded-For`), the booking language stored with the reservation.

- **Documentation split.** The full documentation moved from the README to `docs/DOCUMENTATION.md` (with a PDF
  export); the README is now a short overview: how to run, key decisions, testing rationale and extras.

- **Abuse protection.** Rate limit per IP address and for all clients together (`429 RATE_LIMITED`), at most 5
  active reservations per client (`422 TOO_MANY_RESERVATIONS`), at most 10 emails per address and 250 in total per
  day; the client address is read safely behind Render's proxy (`TRUST_PROXY_HOPS`). The frontend shows both new
  errors in Polish and English.

- **Emails in the booking language.** A reservation stores the app language it was booked in (`language`, `en` /
  `pl`, migration with a `CHECK`; older reservations stay English); all its emails and the calendar event use it.
  The cancellation email asks to delete the event from Google Calendar (or another calendar), which does not remove
  it on its own.

- **Email to any address, calendar fix.** Email confirmations can go through Brevo (`BREVO_API_KEY` + a verified
  `MAIL_FROM`), which delivers to any recipient without an own domain; Resend stays as the alternative. The booking
  form asks only for an email: the phone field is gone, since no SMS provider is connected (the API still accepts
  one). After a booking the calendar no longer draws the selection on top of the new reservation.

- **Charging points and the clean share of a booking.** Stations now have several charging points (4–5 in the seed)
  and a reservation books one point: a data-preserving migration turns every existing charger into point 1 of its own
  station. `GET /api/stations`; availability, occupancy and reservations per point. The booking form goes station →
  point (free / taken at the chosen time) → time, and shows the forecast clean share of exactly the chosen window
  (`GET /api/energy/window-share`), the energy at the point's full power and a cleaner window to switch to.

- **Half-hour starts.** Reservations start on :00 or :30 (was every 15 minutes), matching the half-hourly forecast so
  the clean share of a reservation can be computed exactly; the picker lists 48 times; older 15-minute reservations
  stay valid and keep their time when changed.

- **Service unit tests.** `ReservationsService` and `ChargersService` tested with a mocked Prisma, plus the shared
  validators (backend line coverage 65% → 94%). Fixed on the way: two concurrent cancels sent two notifications, and
  a reservation ending between reading and writing could still be cancelled. Noted the 15 vs 30-minute question.

- **Confirmations and edge cases.** Accessible confirmation dialog before booking, changing and cancelling, with the
  details of the operation; rules re-checked on confirm; no silent charger swap; unchanged edits cannot be saved;
  out-of-date list refreshed with an explanation; warning when cancelling an ongoing reservation.

- **Live.** Deployed: frontend on Vercel, API on Render, database on Neon; checked end to end in production (energy
  mix, charging window, booking from the window, double click → one reservation, change, `SLOT_TAKEN`, cancel, CORS).

- **Quarter-hour start picker.** The booking start is a day and a list of quarter hours instead of a free time
  field; past times of today are disabled and starts from links are aligned.

- **Notifications, changes, map.** Optional email / phone on bookings (validated, normalised, DB check); email
  confirmations through Resend with an `.ics` event (reminder, update, cancel), SMS port logged; `PATCH` to change an
  upcoming reservation atomically, with a "Change" button and edit mode in the UI; booking links with parameters and
  "Copy link"; reminder in the exported `.ics`; SVG map of chargers with a London inset; "nearest to me" with
  geolocation that stays in the browser.

- **Deployment.** Render Blueprint for the API (migrations and seed in the build, health check), Vercel config for
  the SPA, Node 22.12+ required, frontend ready for cold starts (60 s timeout, "server is waking up" hint).

- **Consistency and UX.** Idempotent booking (`Idempotency-Key`, unique index, replay on concurrent duplicates),
  double-submit guard in the UI, charger `status` with `OUT_OF_SERVICE` checked under a row lock, availability endpoint
  and free-charger suggestions, charging window for a chosen day, request pipeline (request id, access log, global
  exception filter), API client with timeout and safe retries, skeleton loading, hydro shown in blue.

- **Frontend.** Energy mix cards with the cleanest day, forecast chart, charging window search with a hand-off to
  booking, charger picker, booking form with a week calendar, my reservations with cancel and ICS/CSV export;
  PL/EN, dark/light mode, responsive layout; component and unit tests.

- **Reservations API.** Chargers list and occupancy; create, list and cancel reservations per client (`X-Client-Id`);
  overlap → `409 SLOT_TAKEN` from the database constraint; reservation rules as pure functions; e2e tests on PostgreSQL
  incl. concurrent bookings.
- **Energy API.** Energy mix for 3 days, cleanest charging window, half-hourly forecast; Carbon Intensity API client
  with cache, retry and stale fallback; global validation and error format.
- **Database.** Prisma schema (chargers, reservations) with overlap exclusion and duration constraints; seed with
  5 chargers; Neon connected; `/health` endpoint.
- **Project setup.** Monorepo with npm workspaces, NestJS backend, React + Vite frontend.
