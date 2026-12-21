-- Текстовые отзывы на анкеты: приём без авторизации (pending) и публикация после модерации.
CREATE TABLE IF NOT EXISTS "model_reviews" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "model_id" uuid NOT NULL REFERENCES "model_profiles"("id") ON DELETE CASCADE,
  "author_name" varchar(60) NOT NULL DEFAULT 'Аноним',
  "text" text NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "moderation_reason" varchar(500),
  "moderated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "moderated_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "model_reviews_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_reviews_model_status_idx" ON "model_reviews" ("model_id", "status", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_reviews_status_idx" ON "model_reviews" ("status");
