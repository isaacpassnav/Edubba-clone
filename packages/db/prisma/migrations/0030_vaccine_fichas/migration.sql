-- Migración 0030: fichas completas de vacunas (módulo "Vacunas").
--
-- Cada vacuna del Manual de Inmunizaciones del MINSA (NTS 246, apartado 6) tiene
-- una ficha con secciones (tipo, composición, presentación, conservación, jeringas,
-- ESAVI, contraindicaciones, etc.). Se guarda separada de las fichas de medicamentos
-- porque su estructura es distinta. Las secciones van en un JSON flexible: agregar o
-- quitar secciones NO requiere migración.
--
-- Enlaza con el Calendario y el catálogo por `vaccine_key`.
-- IDEMPOTENTE: CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS "vaccine_fichas" (
  "id"             TEXT NOT NULL,
  "vaccine_key"    TEXT NOT NULL,
  "name"           TEXT NOT NULL,
  "short_name"     TEXT,
  "manual_ref"     TEXT NOT NULL,
  "sections"       JSONB NOT NULL DEFAULT '[]',
  "internal_notes" TEXT,
  "review_status"  "VaccineScheduleStatus" NOT NULL DEFAULT 'pending',
  "sort_order"     INTEGER NOT NULL DEFAULT 0,
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "vaccine_fichas_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "vaccine_fichas_vaccine_key_key"
  ON "vaccine_fichas" ("vaccine_key");

CREATE INDEX IF NOT EXISTS "vaccine_fichas_review_status_idx"
  ON "vaccine_fichas" ("review_status");

-- Deny-by-default para el cliente (PostgREST): solo la API (rol owner) accede.
ALTER TABLE "vaccine_fichas" ENABLE ROW LEVEL SECURITY;
