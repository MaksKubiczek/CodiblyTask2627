-- Charger availability and idempotent booking requests.
-- A charger OUT_OF_SERVICE takes no new reservations (existing ones are kept).
-- (owner_id, idempotency_key) is unique, so a repeated booking request with the same key
-- can never create a second reservation, even when both requests arrive at the same time.
-- NULL keys (clients that send none) are not constrained.
-- CreateEnum
CREATE TYPE "ChargerStatus" AS ENUM ('AVAILABLE', 'OUT_OF_SERVICE');

-- AlterTable
ALTER TABLE "chargers" ADD COLUMN     "status" "ChargerStatus" NOT NULL DEFAULT 'AVAILABLE';

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "idempotency_key" VARCHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX "reservations_owner_id_idempotency_key_key" ON "reservations"("owner_id", "idempotency_key");

