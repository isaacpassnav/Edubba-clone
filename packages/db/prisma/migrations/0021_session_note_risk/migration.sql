-- MEDEX — Migración 0021: Evaluación de riesgo suicida en notas de sesión.
--
-- Añade a `session_notes` la evaluación de riesgo (elemento de seguridad clave en
-- salud mental, estándar de evaluación psiquiátrica):
--   - risk_level (enum), risk_ideation/plan/previous_attempt (boolean) → NO cifrados
--     (estructurados, para alertas/filtros; protegidos por RLS + ownership).
--   - risk_notes_enc (detalle libre) → CIFRADO (AES-256-GCM).
--
-- IDEMPOTENCIA: DO/EXCEPTION para el enum, ADD COLUMN IF NOT EXISTS para columnas.

-- ─── 1. Enum ─────────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "SuicideRiskLevel" AS ENUM ('none', 'low', 'moderate', 'high');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── 2. Columnas en session_notes ────────────────────────────────────────────
ALTER TABLE "session_notes"
  ADD COLUMN IF NOT EXISTS "risk_level"            "SuicideRiskLevel",
  ADD COLUMN IF NOT EXISTS "risk_ideation"         BOOLEAN,
  ADD COLUMN IF NOT EXISTS "risk_plan"             BOOLEAN,
  ADD COLUMN IF NOT EXISTS "risk_previous_attempt" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "risk_notes_enc"        TEXT;
