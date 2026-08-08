-- MEDEX — Migración 0013: Libro de Reclamaciones Virtual (INDECOPI).
--
-- Agrega los enums y la tabla `complaints` para cumplir con el Código de
-- Protección al Consumidor (Ley 29571) y la resolución INDECOPI sobre el
-- Libro de Reclamaciones Virtual.
--
-- CORRELATIVO ATÓMICO:
--   Se crea la secuencia `complaint_correlativo_seq`. El servicio NestJS llama
--   a `nextval('complaint_correlativo_seq')` dentro del INSERT, garantizando
--   unicidad incluso con requests concurrentes (nextval es atómico en Postgres
--   y no es afectado por rollbacks — por diseño, el correlativo no se reutiliza
--   aunque el INSERT falle).
--
-- SEGURIDAD — MODELO DE ACCESO:
--   - RLS habilitado SIN política anon/authenticated: denies-by-default para
--     cualquier acceso directo vía PostgREST con la anon key.
--   - El formulario público envía los datos a través de la API (POST /api/complaints),
--     que usa Prisma con el service role (rol owner), el cual bypassa RLS.
--   - GET /api/complaints/:codigo solo devuelve codigo + created_at + status
--     (nunca datos personales del reclamante). La protección de PII es a nivel
--     de la capa de aplicación, no de RLS.
--
-- IDEMPOTENCIA:
--   Todos los CREATE usan IF NOT EXISTS / DO/EXCEPTION para que re-ejecuciones
--   no fallen si la migración ya fue aplicada parcialmente (patrón de 0010/0011).

-- ─── 1. Enums ────────────────────────────────────────────────────────────────

-- Tipo de registro: disconformidad con el bien/servicio o malestar por la atención.
DO $$ BEGIN
  CREATE TYPE "ComplaintType" AS ENUM ('RECLAMO', 'QUEJA');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Estado de atención del reclamo o queja.
DO $$ BEGIN
  CREATE TYPE "ComplaintStatus" AS ENUM ('PENDIENTE', 'RESPONDIDO');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Tipo de documento de identidad del consumidor (INDECOPI).
DO $$ BEGIN
  CREATE TYPE "ConsumerDocumentType" AS ENUM ('DNI', 'CE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ─── 2. Secuencia para el correlativo atómico ────────────────────────────────
--
-- DECISIÓN DE DISEÑO — por qué una secuencia y no COUNT(*)+1:
--   COUNT(*)+1 tiene una race condition: dos transacciones concurrentes leerían
--   el mismo conteo y generarían el mismo correlativo. nextval() en Postgres es
--   atómico: cada llamada devuelve un valor único, incluso bajo carga concurrente.
--   Además, nextval no retrocede en caso de rollback (garantía de monotonía),
--   lo que es el comportamiento correcto para un correlativo legal.
CREATE SEQUENCE IF NOT EXISTS complaint_correlativo_seq
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

-- ─── 3. Tabla complaints ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "complaints" (
  "id"      TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,

  -- Correlativo único (formato MEDEX-AAAA-NNNNNN).
  -- La API genera el valor con nextval antes del INSERT y lo envía explícitamente.
  "codigo"  TEXT NOT NULL UNIQUE,

  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- ── Datos del consumidor ──────────────────────────────────────────────────
  "full_name"       TEXT NOT NULL,
  "document_type"   "ConsumerDocumentType" NOT NULL,
  "document_number" TEXT NOT NULL,
  "address"         TEXT NOT NULL,
  "phone"           TEXT NOT NULL,
  "email"           TEXT NOT NULL,

  -- ── Bien/servicio y reclamación ───────────────────────────────────────────
  "service_description"  TEXT NOT NULL,
  -- Monto en céntimos PEN (INTEGER — nunca FLOAT para dinero). Nullable si no aplica.
  "claimed_amount_cents" INTEGER,

  "type"             "ComplaintType" NOT NULL,
  "detail"           TEXT NOT NULL,
  "consumer_request" TEXT NOT NULL,

  "status" "ComplaintStatus" NOT NULL DEFAULT 'PENDIENTE'
);

-- ─── 4. Índices ───────────────────────────────────────────────────────────────
-- El UNIQUE constraint en `codigo` ya crea un índice B-tree implícito.
-- Agregamos índices adicionales para las queries más frecuentes (lookup por
-- estado y ordenamiento/filtro por fecha en un panel de administración futuro).

CREATE INDEX IF NOT EXISTS "complaints_status_idx"
  ON "complaints" ("status");

CREATE INDEX IF NOT EXISTS "complaints_created_at_idx"
  ON "complaints" ("created_at");

-- ─── 5. RLS (deny-by-default para anon) ──────────────────────────────────────
-- Sin política para anon/authenticated: todo acceso directo vía PostgREST queda
-- denegado. La API (rol owner/postgres) bypassa RLS por diseño de Supabase.
ALTER TABLE "complaints" ENABLE ROW LEVEL SECURITY;
