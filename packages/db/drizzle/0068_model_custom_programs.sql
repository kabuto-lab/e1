-- Собственные программы/допуслуги модели и её настройки поверх шаблонов справочника (тёплая встреча, выезд).
ALTER TABLE "model_programs" ADD COLUMN IF NOT EXISTS "owner_model_id" uuid REFERENCES "model_profiles"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "model_programs" ADD COLUMN IF NOT EXISTS "source_program_id" uuid REFERENCES "model_programs"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "model_programs_owner_source_unique" ON "model_programs" ("owner_model_id", "source_program_id") WHERE "owner_model_id" IS NOT NULL AND "source_program_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_programs_owner_idx" ON "model_programs" ("owner_model_id") WHERE "owner_model_id" IS NOT NULL;
