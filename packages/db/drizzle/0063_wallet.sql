-- E1: баланс модели, заявки на пополнение T-Bank и append-only журнал операций (все суммы в копейках).
CREATE TABLE IF NOT EXISTS "wallet_accounts" (
  "user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "balance_kopecks" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "wallet_accounts_balance_non_negative" CHECK ("balance_kopecks" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wallet_topups" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "order_id" varchar(64) NOT NULL,
  "amount_kopecks" integer NOT NULL,
  "bonus_kopecks" integer NOT NULL DEFAULT 0,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "tbank_payment_id" varchar(64),
  "payment_url" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  "confirmed_at" timestamp,
  CONSTRAINT "wallet_topups_positive_amount" CHECK ("amount_kopecks" > 0 AND "bonus_kopecks" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wallet_topups_order_uniq" ON "wallet_topups" ("order_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wallet_topups_tbank_payment_uniq" ON "wallet_topups" ("tbank_payment_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wallet_topups_user_created_idx" ON "wallet_topups" ("user_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wallet_transactions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "type" varchar(30) NOT NULL,
  "amount_kopecks" integer NOT NULL,
  "balance_after_kopecks" integer NOT NULL,
  "topup_id" uuid REFERENCES "wallet_topups"("id") ON DELETE SET NULL,
  "idempotency_key" varchar(100) NOT NULL,
  "description" varchar(255) NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wallet_transactions_idempotency_uniq" ON "wallet_transactions" ("idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wallet_transactions_user_created_idx" ON "wallet_transactions" ("user_id", "created_at");
