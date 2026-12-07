-- Общий справочник программ/услуг и выбранные позиции анкет моделей.
CREATE TABLE IF NOT EXISTS "model_programs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" varchar(100) NOT NULL,
  "kind" varchar(20) DEFAULT 'program' NOT NULL,
  "category" varchar(40) NOT NULL,
  "name" varchar(150) NOT NULL,
  "russian_name" varchar(150),
  "description" varchar(2000),
  "price" numeric(10,2),
  "price_from" boolean DEFAULT false NOT NULL,
  "price_label" varchar(255),
  "duration_minutes" integer,
  "masters_count" integer,
  "sections" jsonb,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "model_programs_slug_unique" ON "model_programs" USING btree ("slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_programs_active_sort_idx" ON "model_programs" USING btree ("is_active", "sort_order");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "model_profile_programs" (
  "model_id" uuid NOT NULL REFERENCES "public"."model_profiles"("id") ON DELETE cascade,
  "program_id" uuid NOT NULL REFERENCES "public"."model_programs"("id") ON DELETE cascade,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "model_profile_programs_pkey" PRIMARY KEY ("model_id", "program_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_profile_programs_program_idx" ON "model_profile_programs" USING btree ("program_id");
--> statement-breakpoint
INSERT INTO "model_programs" (
  "slug", "kind", "category", "name", "russian_name", "description",
  "price", "price_from", "price_label", "duration_minutes", "masters_count", "sections", "sort_order"
) VALUES
(
  'warm-entry', 'program', 'hourly', 'Warm Entry', 'Тёплое начало', NULL,
  '10000.00', false, NULL, 60, 1,
  $json$[
    {"title":"Классическая часть","durationMinutes":30,"items":["массаж головы и лица","массаж стоп","массаж спины","массаж рук","массаж ног"]},
    {"title":"Эротическая часть","durationMinutes":30,"items":["2 совместных душа","массаж лингама","боди-массаж","лёгкие прикосновения по телу","смена поз","1 расслабление"]}
  ]$json$, 10
),
(
  'signature-touch', 'program', 'hourly', 'Signature Touch', 'Фирменное прикосновение', NULL,
  '15000.00', false, NULL, 75, 1,
  $json$[
    {"title":"Классическая часть","durationMinutes":30,"items":["массаж головы и лица","массаж стоп","массаж спины","массаж рук","массаж ног"]},
    {"title":"Эротическая часть","durationMinutes":30,"items":["2 совместных душа","массаж лингама","боди-массаж","прикосновения по всему телу (без мастурбации)","смена поз","2 расслабления","поцелуи по телу в обе стороны","Имитация всем телом"]}
  ]$json$, 20
),
(
  'deep-touch', 'program', '90_minutes', 'Deep Touch', 'Глубокое прикосновение', NULL,
  '18000.00', false, NULL, 90, 1,
  $json$[
    {"title":"Классическая часть","durationMinutes":30,"items":["массаж головы и лица","массаж стоп","массаж спины","массаж рук","массаж ног"]},
    {"title":"Эротическая часть","durationMinutes":60,"items":["2 совместных душа","массаж лингама","боди-массаж","прикосновения по всему телу (без мастурбации)","смена поз","2 расслабления","Имитация всем телом","поцелуи по телу в обе стороны","контроль оргазма"]}
  ]$json$, 30
),
(
  'unlimited-touch', 'program', '120_minutes', 'Unlimited Touch', 'Безграничные прикосновения', NULL,
  '27000.00', false, NULL, 120, 1,
  $json$[
    {"title":"Классическая часть","durationMinutes":60,"items":["массаж головы и лица","массаж стоп","массаж спины","массаж рук","массаж ног"]},
    {"title":"Эротическая часть","durationMinutes":60,"items":["2 совместных душа","массаж лингама","боди-массаж","прикосновения по всему телу (без мастурбации)","смена поз","2 расслабления","Имитация всем телом","поцелуи по телу в обе стороны","контроль оргазма","Пип шоу"]}
  ]$json$, 40
),
(
  'hotel-fantasy', 'program', 'vip', 'Hotel Fantasy', 'Отельная фантазия', NULL,
  '40000.00', false, NULL, 180, 1,
  $json$[
    {"title":"Классическая часть","durationMinutes":90,"items":["массаж головы и лица","массаж стоп","массаж спины","массаж рук","массаж ног","массаж горячими апельсинами (по желанию гостя) — предупредить менеджера до выхода мастера"]},
    {"title":"Эротическая часть","durationMinutes":90,"items":["2 совместных душа","массаж лингама","боди-массаж","прикосновения по всему телу (без мастурбации)","смена поз","4 расслабления","Имитация всем телом","поцелуи по телу в обе стороны","контроль оргазма","Пип шоу"]}
  ]$json$, 50
),
(
  'consumption', 'program', 'consumption', 'Консумация', NULL, NULL,
  NULL, false, '10 000 ₽ / 1 час · от 2 часов — 7 000 ₽ / час', NULL, NULL, NULL, 60
),
(
  'all-inclusive', 'program', 'all_inclusive', 'Формат «Всё включено»', NULL, NULL,
  NULL, false, 'Обсуждается лично', NULL, NULL, NULL, 70
),
(
  'sensual-lip-caresses', 'addon', 'additional', 'Чувственные ласки губами', NULL, NULL,
  '15000.00', true, NULL, NULL, NULL, NULL, 80
),
(
  'mbr', 'addon', 'additional', 'МБР', NULL, 'На усмотрение мастера',
  '10000.00', true, NULL, NULL, NULL, NULL, 90
),
(
  'ku', 'addon', 'additional', 'КУ', NULL, 'На усмотрение мастера',
  '10000.00', true, NULL, NULL, NULL, NULL, 100
),
(
  'peep-show', 'addon', 'additional', 'Пип-шоу', NULL, NULL,
  '3000.00', true, NULL, NULL, NULL, NULL, 110
),
(
  'sensual-stimulation', 'addon', 'additional', 'Чувственная стимуляция', NULL, NULL,
  '3000.00', true, NULL, NULL, NULL, NULL, 120
),
(
  'travel', 'addon', 'travel', 'Выезд', NULL, 'Красногорск / Химки / Рублёвка / Барвиха',
  NULL, false, 'от 2 часов или от 20 000 ₽', NULL, NULL,
  $json$[
    {"title":"Особые условия","items":["Выезд за МКАД: только от 2 часов или от 20 000 ₽","Если дорога по Москве в одну сторону занимает более 1 часа — условия такие же, как за МКАД","Для подтверждения выезда требуется предоплата такси в обе стороны"]}
  ]$json$, 130
)
ON CONFLICT ("slug") DO NOTHING;
