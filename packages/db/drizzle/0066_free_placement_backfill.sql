-- Плавный переход на платное размещение: разрешаем нулевую цену слота (бесплатные/grace-окна).
ALTER TABLE "model_placement_slots" DROP CONSTRAINT IF EXISTS "model_placement_slots_positive_price";
--> statement-breakpoint
ALTER TABLE "model_placement_slots" ADD CONSTRAINT "model_placement_slots_positive_price" CHECK ("price_kopecks" >= 0);
--> statement-breakpoint
-- Бэкфил: всем уже верифицированным и опубликованным анкетам — 7 бесплатных суток показа
-- с текущих суток по Europe/Moscow. Уже оплаченные слоты не перезаписываются (ON CONFLICT DO NOTHING).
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
ON CONFLICT ("model_profile_id", "starts_at") DO NOTHING;
