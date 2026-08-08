-- MEDEX — Migración 0009: Perfil psiquiátrico de psicofármacos.
--
-- Contexto (Fase 2, módulo Salud Mental):
--   Enriquece los psicofármacos ya tagueados (psychotropic_class != null) con
--   datos clínicos de alto valor en psiquiatría que NO vienen en la ficha CIMA
--   genérica. Son datos farmacológicos factuales de referencias establecidas
--   (Maudsley, Stahl's, tablas de equivalencia ASCP/Ashton), no texto con
--   copyright.
--
--   Las 5 columnas son texto libre (nullable) por las mismas razones que
--   psychotropic_class (ver migración 0008): la convención clínica se expresa
--   en prosa breve en español y un enum rígido obstaculizaría iterar.
--
--   NULL = sin dato curado (mayoría de los ~1120 fármacos; y psicofármacos aún
--   no enriquecidos). NOT NULL = poblado por el script enrich-psychotropics.ts.
--
--   - onset_of_action          Inicio de acción terapéutica (ej. "2-4 semanas").
--   - half_life                Semivida de eliminación (t½); sustenta el riesgo
--                              de discontinuación (corta = peor retirada).
--   - discontinuation_syndrome Síndrome de discontinuación/retirada y manejo.
--   - dose_equivalence         Equivalencia de dosis (benzo→diazepam,
--                              antipsicótico→clorpromazina, etc.).
--   - monitoring               Controles requeridos (litemia, hemograma en
--                              clozapina, QTc, función tiroidea/renal).
--
-- Idempotencia: IF NOT EXISTS protege re-ejecuciones accidentales.

ALTER TABLE "drugs"
  ADD COLUMN IF NOT EXISTS "onset_of_action"          TEXT,
  ADD COLUMN IF NOT EXISTS "half_life"                TEXT,
  ADD COLUMN IF NOT EXISTS "discontinuation_syndrome" TEXT,
  ADD COLUMN IF NOT EXISTS "dose_equivalence"         TEXT,
  ADD COLUMN IF NOT EXISTS "monitoring"               TEXT;
