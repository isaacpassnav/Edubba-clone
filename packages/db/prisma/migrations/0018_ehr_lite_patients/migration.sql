-- MEDEX — Migración 0018: EHR-lite, pacientes (Fase 2, módulo mental_health).
--
-- Crea el cimiento del registro de pacientes del profesional clínico:
--   - patients: ficha del paciente (campos sensibles CIFRADOS AES-256-GCM por la API).
--   - patient_consents: registro inmutable del consentimiento informado (Ley 29733).
--   - patient_access_logs: log inmutable de accesos/cambios (auditoría).
--
-- SEGURIDAD — MODELO DE ACCESO:
--   - Datos de CATEGORÍA ESPECIAL (salud). RLS habilitado SIN política
--     anon/authenticated en las 3 tablas → deny-by-default ante la anon key
--     pública (barrera contra exfiltración vía PostgREST). La API (Prisma con
--     rol owner) bypassa RLS y aplica la autorización en NestJS:
--     SupabaseAuthGuard + guard de módulo mental_health + ownership por owner_user_id.
--   - Los campos *_enc se guardan cifrados; NUNCA se indexan ni se buscan.
--   - owner_user_id y actor_user_id son FK blandas (sin REFERENCES a users) para
--     no bloquear bajas de cuenta. Las FKs a patients usan ON DELETE RESTRICT
--     (nunca se hace hard-delete de un paciente con historial).
--
-- IDEMPOTENCIA: DO/EXCEPTION para enums e IF NOT EXISTS para tablas/índices.

-- ─── 1. Enums ────────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "PatientSex" AS ENUM ('male', 'female', 'intersex', 'unknown');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ConsentMethod" AS ENUM ('verbal_in_session', 'written_signed', 'digital');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "PatientAccessAction" AS ENUM
    ('create', 'view', 'update', 'archive', 'consent_grant', 'consent_revoke', 'access_denied');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── 2. Tabla patients ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "patients" (
  "id"                     TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "owner_user_id"          TEXT NOT NULL,
  "display_alias"          TEXT NOT NULL,
  -- Campos personales cifrados (AES-256-GCM, formato iv:ciphertext:tag base64).
  "full_name_enc"          TEXT,
  "birth_date_enc"         TEXT,
  "allergies_enc"          TEXT,
  "chronic_conditions_enc" TEXT,
  "active_medication_enc"  TEXT,
  "notes_enc"              TEXT,
  "sex"                    "PatientSex",
  "enc_version"            INTEGER NOT NULL DEFAULT 1,
  "archived_at"            TIMESTAMPTZ,
  "created_at"             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "patients_owner_user_id_idx" ON "patients" ("owner_user_id");
CREATE INDEX IF NOT EXISTS "patients_owner_archived_idx" ON "patients" ("owner_user_id", "archived_at");

-- ─── 3. Tabla patient_consents (inmutable, append-only) ──────────────────────
CREATE TABLE IF NOT EXISTS "patient_consents" (
  "id"                TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "med_patient_id"    TEXT NOT NULL REFERENCES "patients"("id") ON DELETE RESTRICT,
  "owner_user_id"     TEXT NOT NULL,
  "consent_version"   TEXT NOT NULL,
  "consent_text_hash" TEXT NOT NULL,
  "method"            "ConsentMethod" NOT NULL,
  "granted_at"        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "revoked_at"        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS "patient_consents_patient_idx" ON "patient_consents" ("med_patient_id");

-- ─── 4. Tabla patient_access_logs (inmutable, append-only) ───────────────────
CREATE TABLE IF NOT EXISTS "patient_access_logs" (
  "id"             TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "med_patient_id" TEXT NOT NULL REFERENCES "patients"("id") ON DELETE RESTRICT,
  "actor_user_id"  TEXT NOT NULL,
  "action"         "PatientAccessAction" NOT NULL,
  "at"             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ip"             TEXT,
  "user_agent"     TEXT,
  "meta"           JSONB
);

CREATE INDEX IF NOT EXISTS "patient_access_logs_patient_at_idx" ON "patient_access_logs" ("med_patient_id", "at");
CREATE INDEX IF NOT EXISTS "patient_access_logs_actor_at_idx" ON "patient_access_logs" ("actor_user_id", "at");

-- ─── 5. RLS deny-by-default (sin política anon/authenticated) ─────────────────
-- Categoría especial de datos: el acceso directo vía PostgREST/anon key queda
-- denegado. Toda lectura/escritura pasa por la API (rol owner + autorización NestJS).
ALTER TABLE "patients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_consents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_access_logs" ENABLE ROW LEVEL SECURITY;
