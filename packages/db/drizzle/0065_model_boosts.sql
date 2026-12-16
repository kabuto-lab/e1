-- E3: пакеты продвижения анкеты (3/6/12 ч) — приоритет в каталоге и блок на главной.
CREATE TABLE IF NOT EXISTS "model_boosts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "model_profile_id" uuid NOT NULL REFERENCES "model_profiles"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "tier" varchar(20) NOT NULL,
  "duration_hours" integer NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "price_kopecks" integer NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "model_boosts_tier_check" CHECK ("tier" IN ('catalog', 'home')),
  CONSTRAINT "model_boosts_duration_check" CHECK ("duration_hours" IN (3, 6, 12)),
  CONSTRAINT "model_boosts_positive_price" CHECK ("price_kopecks" > 0),
  CONSTRAINT "model_boosts_interval_check" CHECK ("ends_at" > "starts_at")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_boosts_active_lookup_idx" ON "model_boosts" ("model_profile_id", "ends_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_boosts_home_lookup_idx" ON "model_boosts" ("tier", "ends_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_boosts_user_created_idx" ON "model_boosts" ("user_id", "created_at");
