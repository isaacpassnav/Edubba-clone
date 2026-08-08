-- MEDEX — Migración 0008: Columna psychotropic_class en drugs.
--
-- Contexto:
--   Fase 1 del módulo de Salud Mental: clasificar los psicofármacos ya
--   presentes en la DB (antidepresivos, antipsicóticos, ansiolíticos, etc.)
--   para exponerlos de forma gateada al módulo mental_health.
--
--   La columna `psychotropic_class` es texto libre (nullable) porque la
--   taxonomía psiquiátrica sigue convenciones clínicas en español
--   (ej. "Antidepresivo", "Ansiolítico") que no justifican un enum
--   rígido en esta fase — un enum dificultaría agregar categorías
--   en fases futuras sin migración DDL adicional.
--
--   NULL = el fármaco NO es un psicofármaco (la mayoría de los ~1120 fármacos).
--   NOT NULL = psicofármaco clasificado por el script tag-psychotropics.ts.
--
-- Idempotencia: IF NOT EXISTS protege re-ejecuciones accidentales.

ALTER TABLE "drugs"
  ADD COLUMN IF NOT EXISTS "psychotropic_class" TEXT;
