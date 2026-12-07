# CodiblyTask2627: EV Charging Assistant

[![CI](https://github.com/MaksKubiczek/CodiblyTask2627/actions/workflows/ci.yml/badge.svg)](https://github.com/MaksKubiczek/CodiblyTask2627/actions/workflows/ci.yml)

A web app for electric-vehicle drivers that lets them:

1. check how "green" the UK energy mix is today, tomorrow and the day after tomorrow,
2. find the cleanest time to charge the car (1 to 6 hours),
3. reserve a specific charging point for a chosen time and manage their reservations.

**Live demo:** [codiblytask2627.vercel.app](https://codiblytask2627.vercel.app) · API:
[codibly-ev-api.onrender.com](https://codibly-ev-api.onrender.com/health)

> The API runs on Render's free plan and sleeps after 15 idle minutes, so the first request may take up to a minute
> (the app says the server is waking up).

**Full documentation** (API reference, all design decisions, test areas, changelog):
[`docs/DOCUMENTATION.md`](docs/DOCUMENTATION.md), also as [PDF](docs/DOCUMENTATION.pdf).

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/energy-mix.png" alt="Energy mix of today, tomorrow and the day after, with the cleanest day marked"></td>
    <td width="50%"><img src="docs/screenshots/charging-window.png" alt="Cleanest 3-hour charging window and the 48-hour clean energy forecast chart"></td>
  </tr>
  <tr>
    <td align="center"><b>Energy mix</b> of three days, the cleanest one marked</td>
    <td align="center"><b>Best time to charge</b>, with the 48-hour forecast</td>
  </tr>
</table>

<table>
  <tr>
    <td width="70%"><img src="docs/screenshots/booking.png" alt="Booking page in dark mode: station map, charging points, clean share of the chosen window and the week calendar"></td>
    <td width="30%"><img src="docs/screenshots/mobile-energy.png" alt="Energy mix on a phone in dark mode"></td>
  </tr>
  <tr>
    <td align="center"><b>Booking</b> (dark mode): station → point → time, clean share of the window, week calendar</td>
    <td align="center"><b>Phone</b> layout</td>
  </tr>
</table>

<img src="docs/screenshots/reservations.png" alt="My reservations: upcoming ones with Change and Cancel, history, calendar and CSV export">

<p align="center"><b>My reservations</b>: change, cancel, history, export to a calendar or CSV</p>

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite; plain CSS, hand-made SVG charts and map, own PL/EN i18n |
| Backend | Node.js 22, NestJS, TypeScript; REST API |
| Database | PostgreSQL 17 on [Neon](https://neon.tech), Prisma ORM with SQL migrations and a seed |
| Tests | Vitest, Supertest, React Testing Library |
| Hosting | frontend on Vercel, API on Render, database on Neon |

A monorepo (npm workspaces) with two separate apps: `apps/backend` and `apps/frontend`.

## Running locally

**Prerequisites:** Node.js 22.12+, npm 11+, and Docker or a Neon database.

```bash
npm install                                        # all workspaces
docker compose up -d                               # local PostgreSQL (skip with Neon)
cp apps/backend/.env.example apps/backend/.env     # set DATABASE_URL if needed
npm run db:migrate -w @codibly/backend             # schema
npm run db:seed -w @codibly/backend                # sample stations and points
npm run dev:backend                                # http://localhost:3000
npm run dev:frontend                               # http://localhost:5173
```

Tests: `npm test` (unit and component tests), `npm run test:e2e -w @codibly/backend` (needs a database, never the
production one: use a Neon branch or Docker). All environment variables are listed in the
[documentation](docs/DOCUMENTATION.md#environment-variables-backend).

## Key design decisions

- **The database guards the rules.** Overlapping bookings of one point are blocked by a PostgreSQL exclusion
  constraint and the duration by a check constraint, so two concurrent requests can never both win (an e2e test
  proves it). Intervals are half-open, so 10:00–11:00 and 11:00–12:00 are both allowed.
- **Pure domain logic.** The energy mix, the charging window and the reservation rules are plain functions without
  a framework or I/O, with an injectable clock: easy to read and to test.
- **UK calendar days.** "Today" is the day in Europe/London, the grid the data describes; daylight-saving days have
  46 or 50 half-hour slots.
- **Cleanest window:** an O(n) sliding sum over `hours × 2` half-hour slots of the next 48 hours, starting at the
  next half hour. It may cross midnight but never spans a gap in the data; on a tie the earliest window wins.
- **Partial data is reported, not hidden.** Daily averages use the slots that exist, and `coverage` says how
  complete a day is; the UI shows it. If the external API is down, a cached forecast is served with `stale: true`.
- **No accounts.** "My reservations" uses an anonymous client id kept in the browser, since the task requires no
  login; it can later become a real user id.
- **Stable error codes** (`SLOT_TAKEN`, `START_IN_PAST`, ...) in one error format, translated by the UI.
- **Few dependencies.** No router, UI kit, chart, date or i18n library: three views do not need them.

The reasons behind these and the other decisions are in [Design decisions](docs/DOCUMENTATION.md#design-decisions).

## Testing: what and why

Tests focus on the places where a bug would silently give the user a wrong answer:

- **domain calculations** (most tests): window crossing midnight, gaps, ties, partial and daylight-saving days;
- **reservation rules and services:** past starts, 1–6 h, the half-hour grid, conflicts, double clicks, limits;
- **e2e on PostgreSQL:** overlap protection through the whole stack, incl. two concurrent bookings;
- **HTTP layer:** validation and the error format clients rely on;
- **frontend components and helpers:** tested through roles and text, like a user would.

Every push and pull request runs lint, all tests and both builds on GitHub Actions, with the e2e tests on a
throwaway PostgreSQL ([`ci.yml`](.github/workflows/ci.yml)). Framework wiring and CSS are not tested on purpose. The full table is in
[Testing](docs/DOCUMENTATION.md#testing).

## Extras beyond the requirements

- **Polish / English**, **dark / light mode** and a **responsive layout** (phone to desktop).
- **Hand-made SVG chart** of the 48-hour clean-energy forecast, with the recommended window highlighted.
- **One click from "best time to charge" to a pre-filled booking**; the best time can also be searched within a
  chosen day.
- **Stations with several charging points**, a **map** of them and **"nearest to me"** sorting.
- **Clean share of the booked window**, with a cleaner window suggested nearby.
- **Week calendar** of a point: booked slots, own bookings, click a free slot to book it.
- **Change a reservation** (time and/or point) in one step, instead of cancelling and booking again.
- **Email confirmations** in the booking's language, with a calendar event and a reminder.
- **Export** of reservations to a calendar (`.ics`) and to CSV.
- **Safe against double clicks and retries** (idempotency keys); free points suggested when a slot is taken.
- **Abuse protection:** rate limits, at most 5 active reservations per client, daily email caps.
- **Resilient API integration:** cache, retry, stale data instead of an error.
- Confirmation dialogs, skeleton loading, shareable booking links, numbers table for the mix.

The full list and the history of changes are in [Extras](docs/DOCUMENTATION.md#extras) and the
[changelog](docs/DOCUMENTATION.md#status-and-changelog).
