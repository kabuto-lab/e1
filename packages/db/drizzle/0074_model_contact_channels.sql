DO $$ BEGIN
 ALTER TABLE "model_contact_events" ADD CONSTRAINT "model_contact_events_channel_check"
 CHECK ("channel" IN ('phone', 'telegram', 'whatsapp', 'max', 'click', 'platform'));
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
