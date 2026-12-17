ALTER TABLE "model_profiles" ADD COLUMN IF NOT EXISTS "contacts_hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "model_profiles"
SET "contact_telegram" = '@love_manager_msk',
    "contact_whatsapp" = '+79168614508',
    "updated_at" = now()
WHERE "contact_telegram" IS DISTINCT FROM '@love_manager_msk'
   OR "contact_whatsapp" IS DISTINCT FROM '+79168614508';--> statement-breakpoint
INSERT INTO "platform_settings" ("id", "data", "updated_at")
VALUES ('default', '{"hideContactsOnVerify": true}'::jsonb, now())
ON CONFLICT ("id") DO UPDATE
SET "data" = jsonb_set("platform_settings"."data", '{hideContactsOnVerify}', 'true'::jsonb, true),
    "updated_at" = now()
WHERE NOT ("platform_settings"."data" ? 'hideContactsOnVerify');
