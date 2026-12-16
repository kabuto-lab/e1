-- E2: оплаченные окна показа анкеты (посуточно 00:00–24:00 MSK или почасово).
CREATE TABLE IF NOT EXISTS "model_placement_slots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "model_profile_id" uuid NOT NULL REFERENCES "model_profiles"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" varchar(10) NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "price_kopecks" integer NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "model_placement_slots_kind_check" CHECK ("kind" IN ('day', 'hour')),
  CONSTRAINT "model_placement_slots_positive_price" CHECK ("price_kopecks" > 0),
  CONSTRAINT "model_placement_slots_interval_check" CHECK ("ends_at" > "starts_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "model_placement_slots_profile_start_uniq" ON "model_placement_slots" ("model_profile_id", "starts_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_placement_slots_active_lookup_idx" ON "model_placement_slots" ("model_profile_id", "ends_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_placement_slots_user_created_idx" ON "model_placement_slots" ("user_id", "created_at");
