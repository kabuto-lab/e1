-- Город по умолчанию «Москва» для анкет без города (NULL, пустая строка или пробелы).
-- Уже заполненные города (Сочи, Санкт-Петербург и т.д.) не изменяются.
UPDATE "model_profiles"
SET "physical_attributes" = COALESCE("physical_attributes", '{}'::jsonb) || jsonb_build_object('city', 'Москва'),
    "updated_at" = NOW()
WHERE "physical_attributes"->>'city' IS NULL
   OR btrim("physical_attributes"->>'city') = '';
