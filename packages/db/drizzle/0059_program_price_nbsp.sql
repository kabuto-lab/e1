-- Migration 0059 · Неразрывные группы в длинных ценовых подписях: перенос только по «·» и «—»
UPDATE "model_programs" SET "price_label" = '10 000 ₽ / 1 час · от 2 часов — 7 000 ₽ / час' WHERE "slug" = 'consumption';
--> statement-breakpoint
UPDATE "model_programs" SET "price_label" = 'от 2 часов или от 20 000 ₽' WHERE "slug" = 'travel';
