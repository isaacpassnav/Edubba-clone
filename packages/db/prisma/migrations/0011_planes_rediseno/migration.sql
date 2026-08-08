-- MEDEX — Migración 0011: Rediseño del enum Plan (demo→estudiante, pro→profesional, super→ilimitado + trial).
--
-- OBJETIVO: renombrar los valores existentes del enum `Plan` para alinearse con el
-- nuevo modelo de negocio (Fase 1 rediseño) y agregar el valor `trial` para el
-- período de prueba de 7 días con acceso total.
--
-- ESTRATEGIA DE SEGURIDAD — POR QUÉ este orden es obligatorio en Postgres:
--   1. `ADD VALUE IF NOT EXISTS` para el nuevo valor `trial` ANTES de cualquier
--      `ALTER COLUMN ... SET DEFAULT` que lo referencie. Postgres no permite usar
--      un valor de enum recién agregado en la misma transacción que lo define.
--      Por eso `ADD VALUE` vive en su propio statement (fuera de bloque DO).
--   2. `RENAME VALUE` de los valores existentes: las filas ya almacenadas se
--      actualizan automáticamente (Postgres conserva el catalog mapping; ningún
--      UPDATE es necesario).
--   3. `ALTER COLUMN ... SET DEFAULT` usa los nombres nuevos.
--   4. Tabla `trial_redemptions` como registro anti-abuso (1 trial por email para
--      siempre). RLS habilitado SIN política anon — nunca se borra una fila.
--
-- IDEMPOTENCIA: cada operación destructiva está envuelta en DO/EXCEPTION para
-- que re-ejecuciones no fallen si la migración ya fue aplicada parcialmente.
--
-- APLICAR: pegar en el SQL Editor de Supabase (rol owner/postgres) en el orden
-- exacto de este archivo. NO usar `prisma migrate deploy` directamente hasta que
-- el schema.prisma esté en sync.

-- ─── 1. ADD VALUE del nuevo literal `trial` ANTES de usarlo ─────────────────
-- Nota: `ADD VALUE IF NOT EXISTS` no puede estar en un bloque de transacción
-- junto con otros cambios que dependan del nuevo valor (limitación de Postgres).
-- Se ejecuta aquí solo, en su propio statement.
ALTER TYPE "Plan" ADD VALUE IF NOT EXISTS 'trial';

-- ─── 2. RENAME de los valores existentes ────────────────────────────────────
-- Envueltos en DO/EXCEPTION para idempotencia: si el rename ya fue aplicado
-- (el valor ya no existe con el nombre viejo), Postgres lanza 'invalid_parameter_value'
-- (42602) y lo ignoramos silenciosamente.

-- demo → estudiante
DO $$ BEGIN
  ALTER TYPE "Plan" RENAME VALUE 'demo' TO 'estudiante';
EXCEPTION WHEN others THEN NULL;
END $$;

-- pro → profesional
DO $$ BEGIN
  ALTER TYPE "Plan" RENAME VALUE 'pro' TO 'profesional';
EXCEPTION WHEN others THEN NULL;
END $$;

-- super → ilimitado
DO $$ BEGIN
  ALTER TYPE "Plan" RENAME VALUE 'super' TO 'ilimitado';
EXCEPTION WHEN others THEN NULL;
END $$;

-- ─── 3. Actualizar defaults y columnas de la tabla `users` ───────────────────

-- Nuevo default de plan: `trial` (todo usuario nuevo arranca en período de prueba).
ALTER TABLE "users" ALTER COLUMN "plan" SET DEFAULT 'trial';

-- Columna para la fecha de fin del trial (timestamptz, nullable).
-- NULL = el usuario nunca tuvo trial activo (plan pagado desde el inicio) o el
-- sentinel de trial expirado.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "trial_ends_at" TIMESTAMPTZ;

-- Flag anti-doble-trial: true = el email ya consumió su trial una vez.
-- Persiste en la tabla `users` como señal rápida; la tabla `trial_redemptions`
-- es el registro autoritativo (sobrevive a borrado de cuenta).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "trial_used" BOOLEAN NOT NULL DEFAULT false;

-- ─── 4. Actualizar default de `target_plan` en `subscriptions` ───────────────
-- De 'pro' a 'profesional' (el nombre nuevo del tier de pago más común).
-- Se envuelve en DO/EXCEPTION porque la columna puede no existir si la migración
-- 0010 aún no fue aplicada (aunque en producción sí debería existir).
DO $$ BEGIN
  ALTER TABLE "subscriptions" ALTER COLUMN "target_plan" SET DEFAULT 'profesional';
EXCEPTION WHEN others THEN NULL;
END $$;

-- ─── 5. Tabla `trial_redemptions` — anti-abuso (1 trial por email, para siempre) ─
-- SEGURIDAD — POR QUÉ esta tabla es separada de `users`:
--   Un usuario puede borrar su cuenta (soft-delete en Fase 2, hard-delete ahora),
--   pero el derecho al trial queda ligado al email normalizado para siempre.
--   `trial_redemptions` NUNCA tiene DELETE; solo INSERT. El email se normaliza
--   (lowercase + trim) antes de persistirlo para evitar evasión con mayúsculas.
--
--   RLS habilitado SIN política anon: ningún cliente puede leer ni modificar
--   esta tabla vía PostgREST. Solo la API (rol owner/postgres) puede insertarla.

CREATE TABLE IF NOT EXISTS "trial_redemptions" (
  "id"               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Email normalizado (lowercase + trim). UNIQUE garantiza 1 fila por email para siempre.
  "email_normalized" TEXT NOT NULL UNIQUE,
  "redeemed_at"      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS: deny-by-default para anon y authenticated. Solo el rol owner lo bypassa.
ALTER TABLE "trial_redemptions" ENABLE ROW LEVEL SECURITY;

-- Índice explícito en email_normalized para el lookup en ensureUser (check antes de INSERT).
-- El UNIQUE ya crea un índice B-tree, pero lo declaramos explícitamente por claridad.
-- CREATE UNIQUE INDEX ya fue creado por el UNIQUE constraint; no duplicar.
