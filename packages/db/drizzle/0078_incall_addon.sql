-- Well-known допуслуга «Принимаю у себя»: доступна в справочнике, но по умолчанию
-- не подключена ни одной анкете (подключение — через выбор модели в редакторе программ).
INSERT INTO "model_programs" (
  "slug", "kind", "category", "name", "russian_name", "description",
  "price", "price_from", "price_label", "duration_minutes", "masters_count", "sections", "sort_order"
) VALUES
(
  'incall', 'addon', 'additional', 'Принимаю у себя', NULL, NULL,
  NULL, false, NULL, NULL, NULL, NULL, 140
)
ON CONFLICT ("slug") DO NOTHING;
