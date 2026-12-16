-- Банк часов размещения: пакет 24 часа за 500 ₽, часы распределяются по датам отдельно от рублёвого баланса.
ALTER TABLE "wallet_accounts" ADD COLUMN IF NOT EXISTS "hour_balance" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "wallet_accounts" DROP CONSTRAINT IF EXISTS "wallet_accounts_hour_balance_non_negative";
--> statement-breakpoint
ALTER TABLE "wallet_accounts" ADD CONSTRAINT "wallet_accounts_hour_balance_non_negative" CHECK ("hour_balance" >= 0);
--> statement-breakpoint
ALTER TABLE "wallet_transactions" ADD COLUMN IF NOT EXISTS "hour_delta" integer NOT NULL DEFAULT 0;
