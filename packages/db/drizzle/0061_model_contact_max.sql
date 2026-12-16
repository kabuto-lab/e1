-- Поле MAX в контактах модели (публичная плитка мессенджера MAX в анкете).
ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "contact_max" varchar(120);
