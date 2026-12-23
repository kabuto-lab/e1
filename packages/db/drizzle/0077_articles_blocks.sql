-- Статьи: блочное содержимое (абзацы, подзаголовки, цитаты, фотографии).
-- Старые статьи без blocks продолжают рендериться из content.
ALTER TABLE "articles" ADD COLUMN IF NOT EXISTS "blocks" jsonb;
--> statement-breakpoint
