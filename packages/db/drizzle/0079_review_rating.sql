-- Отзывы: оценка 1–5. NULL у legacy-отзывов; новые принимаются только с рейтингом.
ALTER TABLE "model_reviews" ADD COLUMN IF NOT EXISTS "rating" integer;
--> statement-breakpoint
ALTER TABLE "model_reviews" ADD CONSTRAINT "model_reviews_rating_check" CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));
