CREATE TABLE "support_threads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "token_hash" varchar(64) NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "support_threads_token_hash_uq" ON "support_threads" ("token_hash");
CREATE INDEX "support_threads_expiry_idx" ON "support_threads" ("expires_at");
--> statement-breakpoint
CREATE TABLE "support_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "thread_id" uuid NOT NULL REFERENCES "support_threads"("id") ON DELETE CASCADE,
  "sender" varchar(16) NOT NULL,
  "content" text NOT NULL,
  "client_message_id" uuid,
  "delivery_status" varchar(16) DEFAULT 'pending' NOT NULL,
  "telegram_bot_id" varchar(32),
  "telegram_chat_id" varchar(32),
  "telegram_message_id" integer,
  "telegram_update_id" varchar(32),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "support_messages_sender_check" CHECK ("sender" IN ('visitor', 'operator')),
  CONSTRAINT "support_messages_content_check" CHECK (char_length("content") BETWEEN 1 AND 2000),
  CONSTRAINT "support_messages_delivery_check" CHECK ("delivery_status" IN ('pending', 'sending', 'sent', 'failed', 'unknown', 'none'))
);
--> statement-breakpoint
CREATE INDEX "support_messages_thread_created_idx" ON "support_messages" ("thread_id", "created_at");
CREATE UNIQUE INDEX "support_messages_client_uq" ON "support_messages" ("thread_id", "client_message_id");
CREATE UNIQUE INDEX "support_messages_telegram_update_uq" ON "support_messages" ("telegram_bot_id", "telegram_update_id");
CREATE UNIQUE INDEX "support_messages_notification_idx" ON "support_messages" ("telegram_bot_id", "telegram_chat_id", "telegram_message_id");
--> statement-breakpoint
CREATE TABLE "support_operator" (
  "id" integer PRIMARY KEY NOT NULL,
  "expected_username" varchar(64) NOT NULL,
  "telegram_user_id" varchar(32),
  "bound_at" timestamp with time zone,
  "link_token_hash" varchar(64),
  "link_expires_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "support_operator_singleton_check" CHECK ("id" = 1)
);
--> statement-breakpoint
INSERT INTO "support_operator" ("id", "expected_username") VALUES (1, 'love_manager_msk');
