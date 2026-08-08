-- MEDEX — Migración 0019: Notas de sesión SOAP (EHR-lite Fase 2 Parte 2).
--
-- Crea `session_notes`: nota clínica en formato SOAP (Subjetivo, Objetivo,
-- Análisis, Plan) asociada a un paciente. Los 4 campos SOAP se almacenan
-- CIFRADOS (AES-256-GCM) por la API; el código CIE-11 vinculado NO se cifra.
--
-- SEGURIDAD (mismo modelo que patients, migración 0018):
--   - RLS deny-by-default (sin política anon/authenticated): acceso solo vía API
--     (rol owner + autorización NestJS: auth + módulo mental_health + ownership).
--   - owner_user_id es FK blanda; med_patient_id → patients con ON DELETE RESTRICT
--     (nunca se hace hard-delete de un paciente con historial clínico).
--
-- IDEMPOTENCIA: DO/EXCEPTION para el enum, IF NOT EXISTS para tabla/índices.

-- ─── 1. Enum ─────────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "SessionNoteType" AS ENUM
    ('primera_evaluacion', 'seguimiento', 'crisis', 'alta');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── 2. Tabla session_notes ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "session_notes" (
  "id"              TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "med_patient_id"  TEXT NOT NULL REFERENCES "patients"("id") ON DELETE RESTRICT,
  "owner_user_id"   TEXT NOT NULL,
  "session_date"    TIMESTAMPTZ NOT NULL,
  "note_type"       "SessionNoteType" NOT NULL,
  -- Campos SOAP cifrados (AES-256-GCM, formato vN:iv:ct:tag).
  "subjective_enc"  TEXT,
  "objective_enc"   TEXT,
  "assessment_enc"  TEXT,
  "plan_enc"        TEXT,
  -- Diagnóstico CIE-11 vinculado (referencia pública, sin cifrar).
  "diagnosis_code"  TEXT,
  "diagnosis_title" TEXT,
  "enc_version"     INTEGER NOT NULL DEFAULT 1,
  "archived_at"     TIMESTAMPTZ,
  "created_at"      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "session_notes_patient_date_idx"
  ON "session_notes" ("med_patient_id", "session_date");
CREATE INDEX IF NOT EXISTS "session_notes_owner_idx"
  ON "session_notes" ("owner_user_id");

-- ─── 3. RLS deny-by-default ──────────────────────────────────────────────────
ALTER TABLE "session_notes" ENABLE ROW LEVEL SECURITY;
