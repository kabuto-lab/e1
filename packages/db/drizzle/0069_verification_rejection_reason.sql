-- Причина отклонения верификации анкеты (показывается модели в мастере анкеты).
ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "verification_rejection_reason" varchar(500);
