-- MEDEX — Migración 0017: Feedback / Soporte in-app.
--
-- Introduce la tabla `feedback`: canal unificado donde usuarios autenticados
-- envían reportes de bug, sugerencias de mejora o valoraciones con estrellas.
--
-- MODELO DE ACCESO:
--   - Solo usuarios autenticados pueden enviar feedback (SupabaseAuthGuard en API).
--   - Solo el super admin puede listar y actualizar el estado (AdminGuard en API).
--   - El canal de notificación por correo es best-effort (ver feedback.email.ts):
--     si faltan las vars RESEND_API_KEY / FEEDBACK_NOTIFY_EMAIL, no se envía.
--
-- SEGURIDAD — MODELO DE ACCESO:
--   - RLS habilitado SIN política anon/authenticated: deny-by-default para
--     cualquier acceso directo vía PostgREST con la anon key.
--   - La API (Prisma con service role / rol owner) bypassa RLS por diseño.
--     Modelo uniforme con 0005, 0013, 0014, 0015.
--   - user_id es FK blanda (sin REFERENCES a users) para no bloquear borrados
--     o desactivaciones de cuentas en el futuro (mismo patrón que reviewer_id
--     en drug_proposals).
--
-- IDEMPOTENCIA:
--   Se usan DO/EXCEPTION y IF NOT EXISTS para re-ejecuciones seguras.

-- ─── 1. Enums ────────────────────────────────────────────────────────────────

-- Tipo de feedback enviado por el usuario.
DO $$ BEGIN
  CREATE TYPE "FeedbackType" AS ENUM ('bug', 'sugerencia', 'rating');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Estado de revisión del feedback por el equipo de MEDEX.
DO $$ BEGIN
  CREATE TYPE "FeedbackStatus" AS ENUM ('nuevo', 'revisado');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ─── 2. Tabla feedback ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "feedback" (
  "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,

  -- Tipo de feedback (bug, sugerencia, rating).
  "type" "FeedbackType" NOT NULL,

  -- Valoración 1-5. NULL para bug y sugerencia; requerido para rating
  -- (validado en la capa de API, no a nivel SQL para evitar complexity).
  "rating" INTEGER,

  -- Texto libre del usuario (máx. 2000 chars, validado en API). Requerido
  -- para bug/sugerencia; opcional para rating.
  "message" TEXT,

  -- Ruta o módulo de origen (ej. "/calculadoras/indice-rox"). NULL si no se informó.
  "route" TEXT,

  -- UUID del usuario autenticado (auth.uid). FK blanda sin REFERENCES para no
  -- bloquear borrados de cuentas en el futuro.
  "user_id" TEXT NOT NULL,

  -- Email del autor cacheado al momento del envío (para responder sin join).
  "email" TEXT,

  -- User-Agent del navegador/cliente. Útil para diagnosticar bugs específicos
  -- de plataforma o versión de navegador.
  "user_agent" TEXT,

  -- Estado de revisión del feedback.
  "status" "FeedbackStatus" NOT NULL DEFAULT 'nuevo',

  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── 3. Índices ───────────────────────────────────────────────────────────────
-- Optimizan las queries del panel de admin: filtro por estado y orden por fecha.

CREATE INDEX IF NOT EXISTS "feedback_status_idx"
  ON "feedback" ("status");

CREATE INDEX IF NOT EXISTS "feedback_created_at_idx"
  ON "feedback" ("created_at");

-- ─── 4. RLS (deny-by-default para anon) ──────────────────────────────────────
-- Sin política para anon/authenticated: todo acceso directo vía PostgREST queda
-- denegado. La API (rol owner/Prisma) bypassa RLS y aplica la autorización con
-- SupabaseAuthGuard + AdminGuard en NestJS.
ALTER TABLE "feedback" ENABLE ROW LEVEL SECURITY;
