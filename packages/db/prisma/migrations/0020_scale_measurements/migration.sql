-- MEDEX — Migración 0020: Mediciones de escalas (EHR-lite Fase 2 Parte 3).
--
-- Crea `scale_measurements`: puntaje de una escala clínica (PHQ-9, GAD-7, …) de
-- un paciente en el tiempo, para graficar su evolución (seguimiento de síntomas).
--
-- CIFRADO: score/scale_id/severity/measured_at NO se cifran (datos estructurados
-- para graficar/ordenar). SOLO note_enc (nota libre) se cifra (AES-256-GCM).
--
-- SEGURIDAD (mismo modelo que patients/session_notes):
--   - RLS deny-by-default (sin política anon/authenticated): acceso solo vía API
--     (rol owner + autorización NestJS: auth + mental_health + ownership).
--   - owner_user_id FK blanda; med_patient_id → patients ON DELETE RESTRICT.
--
-- IDEMPOTENCIA: IF NOT EXISTS para tabla/índices (no hay enums nuevos).

-- ─── Tabla scale_measurements ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "scale_measurements" (
  "id"             TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "med_patient_id" TEXT NOT NULL REFERENCES "patients"("id") ON DELETE RESTRICT,
  "owner_user_id"  TEXT NOT NULL,
  "scale_id"       TEXT NOT NULL,
  "scale_name"     TEXT,
  "score"          INTEGER NOT NULL,
  "max_score"      INTEGER,
  "severity"       TEXT,
  "measured_at"    TIMESTAMPTZ NOT NULL,
  -- Nota libre cifrada (AES-256-GCM, formato vN:iv:ct:tag).
  "note_enc"       TEXT,
  "enc_version"    INTEGER NOT NULL DEFAULT 1,
  "archived_at"    TIMESTAMPTZ,
  "created_at"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índice clave para la gráfica: por paciente + escala, ordenado por fecha.
CREATE INDEX IF NOT EXISTS "scale_measurements_patient_scale_date_idx"
  ON "scale_measurements" ("med_patient_id", "scale_id", "measured_at");
CREATE INDEX IF NOT EXISTS "scale_measurements_owner_idx"
  ON "scale_measurements" ("owner_user_id");

-- ─── RLS deny-by-default ─────────────────────────────────────────────────────
ALTER TABLE "scale_measurements" ENABLE ROW LEVEL SECURITY;
