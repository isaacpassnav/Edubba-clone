-- MEDEX — Migración 0016: Ficha estructurada (efectos adversos, posología, embarazo/lactancia).
--
-- Estandariza la ficha hacia la estructura de la ficha técnica CIMA:
--   - Efectos adversos agrupados por sistema/órgano (SOC), con FRECUENCIA
--     (muy_frecuente…desconocida) y marca de GRAVEDAD separada.
--   - Posología por POBLACIÓN (adultos, niños/adolescentes, edad avanzada, etc.).
--   - Embarazo y Lactancia como campos SEPARADOS con formato.
--
-- ADITIVA Y NO DESTRUCTIVA: agrega columnas nuevas y conserva las planas
-- existentes (adverse_effects, posology, pregnancy_category, lactation_safety).
-- NULL en las nuevas = el fármaco aún no está estructurado → el render cae a las
-- columnas planas. Permite migrar fármaco por fármaco (piloto: ibuprofeno).
--
-- IDEMPOTENCIA: ADD COLUMN IF NOT EXISTS.

ALTER TABLE "drugs"
  ADD COLUMN IF NOT EXISTS "adverse_effect_groups" JSONB,
  ADD COLUMN IF NOT EXISTS "posology_sections"     JSONB,
  ADD COLUMN IF NOT EXISTS "pregnancy"             TEXT,
  ADD COLUMN IF NOT EXISTS "lactation"             TEXT;
