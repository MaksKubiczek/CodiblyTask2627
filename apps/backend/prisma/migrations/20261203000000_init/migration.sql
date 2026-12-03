-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "ConnectorType" AS ENUM ('CCS', 'TYPE2', 'CHADEMO');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateTable
CREATE TABLE "chargers" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "address" VARCHAR(200) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "power_kw" INTEGER NOT NULL,
    "connector_type" "ConnectorType" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chargers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservations" (
    "id" UUID NOT NULL,
    "charger_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chargers_code_key" ON "chargers"("code");

-- CreateIndex
CREATE INDEX "reservations_owner_id_starts_at_idx" ON "reservations"("owner_id", "starts_at");

-- CreateIndex
CREATE INDEX "reservations_charger_id_starts_at_idx" ON "reservations"("charger_id", "starts_at");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_charger_id_fkey" FOREIGN KEY ("charger_id") REFERENCES "chargers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written constraints (not expressible in the Prisma schema)
-- ---------------------------------------------------------------------------

-- A reservation lasts 1 to 6 full hours.
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_duration_check" CHECK (
    "ends_at" > "starts_at"
    AND "ends_at" - "starts_at" BETWEEN INTERVAL '1 hour' AND INTERVAL '6 hours'
    AND EXTRACT(EPOCH FROM ("ends_at" - "starts_at"))::INTEGER % 3600 = 0
);

-- A cancelled reservation always has its cancellation time, an active one never.
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_cancelled_at_check" CHECK (
    ("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL)
);

-- Active reservations of the same charger must not overlap. Ranges are half-open
-- ([start, end)), so back-to-back slots (10:00-11:00 and 11:00-12:00) are allowed.
-- Enforced by the database, so it holds even under concurrent requests; the API
-- maps a violation (SQLSTATE 23P01) to 409 Conflict.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "reservations" ADD CONSTRAINT "reservations_no_overlap"
    EXCLUDE USING gist (
        "charger_id" WITH =,
        tstzrange("starts_at", "ends_at", '[)') WITH &&
    )
    WHERE ("status" = 'ACTIVE');
