-- Выбранные при бронировании программы/допуслуги (снимки позиций справочника model_programs).
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "programs" jsonb;
