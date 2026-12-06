-- Language the reservation was booked in, so its emails (confirmation, change, cancellation) use it too.
-- Existing reservations were booked before the choice was stored: they keep English, as their emails were.
ALTER TABLE "reservations" ADD COLUMN "language" VARCHAR(2) NOT NULL DEFAULT 'en';

ALTER TABLE "reservations" ADD CONSTRAINT "reservations_language_check" CHECK (language IN ('en', 'pl'));
