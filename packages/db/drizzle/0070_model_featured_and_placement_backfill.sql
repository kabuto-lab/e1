-- Ручное закрепление анкет админом в «Топ анкеты» и «Новые» на главной.
ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "is_featured_top" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "featured_top_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "is_featured_new" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "featured_new_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "permanent_placement" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_profiles_featured_top_idx" ON "model_profiles" ("featured_top_at") WHERE "is_featured_top" = true;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_profiles_featured_new_idx" ON "model_profiles" ("featured_new_at") WHERE "is_featured_new" = true;
--> statement-breakpoint
-- Догрант 7 бесплатных суток всем верифицированным опубликованным анкетам,
-- у которых СЕЙЧАС нет активного окна показа (0066 пропустила дни с посевными платными слотами,
-- которые затем истекли). Уже существующие слоты внутри этих суток не перезаписываются.
INSERT INTO "model_placement_slots" (
  "model_profile_id", "user_id", "kind", "starts_at", "ends_at", "price_kopecks", "created_at"
)
SELECT
  p."id",
  p."user_id",
  'day',
  (date_trunc('day', NOW() AT TIME ZONE 'Europe/Moscow') + (d.day_offset || ' days')::interval) AT TIME ZONE 'Europe/Moscow',
  (date_trunc('day', NOW() AT TIME ZONE 'Europe/Moscow') + ((d.day_offset + 1) || ' days')::interval) AT TIME ZONE 'Europe/Moscow',
  0,
  NOW()
FROM "model_profiles" p
CROSS JOIN generate_series(0, 6) AS d(day_offset)
WHERE p."verification_status" = 'verified'
  AND p."is_published" = true
  AND NOT EXISTS (
    SELECT 1 FROM "model_placement_slots" s
    WHERE s."model_profile_id" = p."id"
      AND s."starts_at" <= NOW()
      AND s."ends_at" > NOW()
  )
ON CONFLICT ("model_profile_id", "starts_at") DO NOTHING;
