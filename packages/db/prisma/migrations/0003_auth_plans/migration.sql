-- MEDEX — Migración 0003: Auth + Planes de suscripción.
-- Añade el enum Plan, columnas plan/full_name/updated_at a users,
-- y crea la tabla daily_usage para cuota de búsquedas por usuario.
--
-- IMPORTANTE: el id de users pasa a ser el auth.uid de Supabase (UUID asignado
-- externamente). No se elimina ni reasigna la PK existente; solo dejamos de
-- generar uuid() desde la app (lógica de aplicación, no cambio de schema SQL).
-- Idempotente donde aplica (IF NOT EXISTS / DO $$ ... IF NOT EXISTS $$).

-- ============================================================================
-- Enum: Plan
-- ============================================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Plan') THEN
    CREATE TYPE "Plan" AS ENUM ('free', 'pro');
  END IF;
END $$;

-- ============================================================================
-- Tabla: users — columnas nuevas
-- ============================================================================

-- full_name: nombre completo proveniente del JWT (user_metadata.full_name).
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "full_name" TEXT;

-- plan: plan de suscripción; free por defecto.
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "plan" "Plan" NOT NULL DEFAULT 'free';

-- updated_at: timestamp de última modificación gestionado por la app (Prisma @updatedAt).
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3);

-- Rellenar updated_at con created_at para filas existentes (NOT NULL de facto).
UPDATE "users"
  SET "updated_at" = "created_at"
  WHERE "updated_at" IS NULL;

-- role ya existe; Prisma requiere que el default sea 'professional'.
-- Si la columna ya tiene un default diferente o ninguno, lo actualizamos.
ALTER TABLE "users"
  ALTER COLUMN "role" SET DEFAULT 'professional';

-- ============================================================================
-- Tabla: daily_usage — nueva
-- ============================================================================

CREATE TABLE IF NOT EXISTS "daily_usage" (
    "id"           TEXT NOT NULL,
    "user_id"      TEXT NOT NULL,
    -- Fecha UTC (DATE, sin hora) del día de uso.
    "day"          DATE NOT NULL,
    "search_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "daily_usage_pkey" PRIMARY KEY ("id")
);

-- Unicidad por usuario + día: garantiza que el upsert sea atómico.
CREATE UNIQUE INDEX IF NOT EXISTS "daily_usage_user_id_day_key"
  ON "daily_usage" ("user_id", "day");

-- Índice para consultas por usuario (getUsageToday / métricas).
CREATE INDEX IF NOT EXISTS "daily_usage_user_id_idx"
  ON "daily_usage" ("user_id");

-- Clave foránea: al eliminar un user se eliminan sus registros de uso.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'daily_usage_user_id_fkey'
  ) THEN
    ALTER TABLE "daily_usage"
      ADD CONSTRAINT "daily_usage_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users" ("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
