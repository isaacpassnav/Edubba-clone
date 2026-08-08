-- MEDEX — Migración 0002: secciones de texto de la ficha desde CIMA.
-- Agrega posología (4.2) e interacciones en texto libre (4.5) a la tabla drugs.
-- mechanism, pregnancy_category y lactation_safety ya existen (se pueblan en la ingesta).

ALTER TABLE "drugs" ADD COLUMN IF NOT EXISTS "posology" TEXT;
ALTER TABLE "drugs" ADD COLUMN IF NOT EXISTS "interactions_text" TEXT;
