-- MEDEX — Migración 0007: Planes Demo/Pro/Super + Profesión Psychologist.
--
-- Contexto:
--   - El enum Plan anterior tenía solo 'free' y 'pro'. Ahora se introduce
--     'demo' (reemplaza 'free'), 'pro' (sin cambio) y 'super' (nuevo).
--   - Los usuarios existentes con plan='free' migran automáticamente a 'demo'.
--   - Se añade 'psychologist' al enum Profession para cubrir el módulo mental_health.
--
-- Nota: ADD VALUE en un enum Postgres NO requiere recrear el tipo; es seguro en
-- producción y no bloquea la tabla. Sin embargo, para Plan sí es necesario recrear
-- porque se renombra un valor existente ('free' → 'demo') y se agrega 'super'.
-- El patrón RENAME+CREATE+ALTER+DROP es el estándar para este tipo de cambio.
--
-- Idempotencia: los IF NOT EXISTS / DO $$ protegen re-ejecuciones accidentales.

-- ============================================================================
-- 1. Profession: añadir 'psychologist'
--    ADD VALUE es atómico y no requiere lock en la tabla users.
-- ============================================================================

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum
    WHERE enumlabel = 'psychologist'
      AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Profession')
  ) THEN
    ALTER TYPE "Profession" ADD VALUE 'psychologist';
  END IF;
END $$;

-- ============================================================================
-- 2. Plan: recrear el enum para renombrar 'free' → 'demo' y agregar 'super'.
--
--    Patrón seguro (no hay forma de RENAME VALUE en Postgres < 14 sin recrear):
--      a) Renombrar el tipo viejo a _old.
--      b) Crear el tipo nuevo con los valores correctos.
--      c) Migrar la columna usando CASE (free → demo, resto igual).
--      d) Eliminar el tipo viejo.
--
--    Los usuarios que tenían plan='free' quedan en plan='demo'.
--    Se aplica solo si el enum viejo todavía existe (idempotencia).
-- ============================================================================

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum
    WHERE enumlabel = 'free'
      AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Plan')
  ) THEN
    -- a) Preservar el tipo viejo con alias temporal.
    ALTER TYPE "Plan" RENAME TO "Plan_old";

    -- b) Crear el tipo nuevo con los tres planes.
    CREATE TYPE "Plan" AS ENUM ('demo', 'pro', 'super');

    -- c) Migrar la columna users.plan:
    --    · El DEFAULT referencia el tipo viejo; hay que quitarlo antes de cambiar
    --      el tipo de la columna y restaurarlo después.
    --    · El CASE mapea 'free' → 'demo'; 'pro' → 'pro'. Cualquier valor
    --      desconocido cae en 'demo' de forma conservadora.
    ALTER TABLE "users" ALTER COLUMN "plan" DROP DEFAULT;
    ALTER TABLE "users"
      ALTER COLUMN "plan" TYPE "Plan"
      USING (
        CASE "plan"::text
          WHEN 'free' THEN 'demo'
          WHEN 'pro'  THEN 'pro'
          ELSE 'demo'
        END
      )::"Plan";
    ALTER TABLE "users" ALTER COLUMN "plan" SET DEFAULT 'demo';

    -- d) Eliminar el tipo viejo (ya no referenciado por ninguna columna).
    DROP TYPE "Plan_old";
  END IF;
END $$;
