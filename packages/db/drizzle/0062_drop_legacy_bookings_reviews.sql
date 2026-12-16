-- E5: вывод старого контура бронирований, эскроу, выплат и отзывов (по решению Артура начислений нет).
-- Массажный контур (massage_bookings) и клиентские избранные (client_favorites) не затрагиваются.
DROP TABLE IF EXISTS "booking_audit_logs" CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS "reviews" CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS "payout_requests" CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS "tbank_orders" CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS "escrow_ton_deposits" CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS "escrow_audit_events" CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS "escrow_transactions" CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS "bookings" CASCADE;
