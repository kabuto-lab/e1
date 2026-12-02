ALTER TABLE "support_threads" ADD COLUMN "visitor_name" varchar(80);
--> statement-breakpoint
ALTER TABLE "support_messages" ADD COLUMN "operator_read_at" timestamp with time zone;
--> statement-breakpoint
-- Repair activity once for existing threads; session polling must not reorder the inbox.
UPDATE "support_threads" t SET "updated_at" = COALESCE(
  (SELECT max(m.created_at) FROM support_messages m WHERE m.thread_id = t.id), t.created_at
);
--> statement-breakpoint
CREATE INDEX "support_threads_activity_idx" ON "support_threads" ("updated_at", "id");
--> statement-breakpoint
CREATE INDEX "support_messages_unread_idx" ON "support_messages" ("thread_id", "id")
  WHERE "sender" = 'visitor' AND "operator_read_at" IS NULL;
