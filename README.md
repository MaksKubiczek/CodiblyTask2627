# CodiblyTask2627: EV Charging Assistant

Web app for electric-vehicle drivers:

1. check how "green" the UK energy mix is today, tomorrow and the day after,
2. find the cleanest window to charge the car (1 to 6 hours),
3. reserve a specific charger for a chosen time slot and manage reservations.

> 🚧 Work in progress. This README will be expanded with setup instructions, design decisions, tests rationale and extras.

## Repository layout

```
apps/
  backend/    NestJS REST API (Node.js + TypeScript, PostgreSQL)
  frontend/   React + TypeScript SPA (Vite)
packages/
  shared/     Types/DTOs shared by all clients (web now, mobile later)
```
