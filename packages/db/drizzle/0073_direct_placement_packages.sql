ALTER TABLE "wallet_topups" ADD COLUMN IF NOT EXISTS "kind" varchar(20) DEFAULT 'topup' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_topups" ADD COLUMN IF NOT EXISTS "metadata" jsonb;
