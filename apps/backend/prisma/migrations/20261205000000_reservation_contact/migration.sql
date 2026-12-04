-- Optional contact details of a reservation, used for notifications.
-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "contact_email" VARCHAR(254),
ADD COLUMN     "contact_phone" VARCHAR(16);


-- The API validates and normalises the phone number; the database refuses anything else too.
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_contact_phone_e164_check"
  CHECK (contact_phone IS NULL OR contact_phone ~ '^\+[1-9][0-9]{7,14}$');
