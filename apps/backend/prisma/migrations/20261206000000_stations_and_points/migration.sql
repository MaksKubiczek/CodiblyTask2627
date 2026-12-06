-- Charging sites with several charging points.
-- Before: every row of "chargers" was a whole site. After: "stations" holds the site (name, address,
-- location) and "chargers" holds its charging points, the unit that is booked. Existing chargers become
-- point 1 of a station with their old code, so every existing reservation keeps its charger and its slot.

-- CreateTable
CREATE TABLE "stations" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "address" VARCHAR(200) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stations_code_key" ON "stations"("code");

-- Move the site data of every existing charger into its own station.
INSERT INTO "stations" ("id", "code", "name", "address", "city", "latitude", "longitude", "created_at")
SELECT gen_random_uuid(), "code", "name", "address", "city", "latitude", "longitude", "created_at" FROM "chargers";

ALTER TABLE "chargers" ADD COLUMN "station_id" UUID, ADD COLUMN "number" INTEGER;

UPDATE "chargers" AS c
SET "station_id" = s."id", "number" = 1, "code" = c."code" || '-1'
FROM "stations" AS s
WHERE s."code" = c."code";

ALTER TABLE "chargers"
    ALTER COLUMN "station_id" SET NOT NULL,
    ALTER COLUMN "number" SET NOT NULL,
    ALTER COLUMN "code" SET DATA TYPE VARCHAR(40),
    DROP COLUMN "name",
    DROP COLUMN "address",
    DROP COLUMN "city",
    DROP COLUMN "latitude",
    DROP COLUMN "longitude";

CREATE UNIQUE INDEX "chargers_station_id_number_key" ON "chargers"("station_id", "number");

ALTER TABLE "chargers" ADD CONSTRAINT "chargers_station_id_fkey"
    FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Points are numbered from 1.
ALTER TABLE "chargers" ADD CONSTRAINT "chargers_number_positive_check" CHECK ("number" >= 1);
