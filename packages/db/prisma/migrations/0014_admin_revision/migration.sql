-- MEDEX — Migración 0014: Panel de Administración + Revisión de Fichas.
--
-- Introduce el flujo de staging tipo control de versiones para las fichas
-- de medicamentos. Permite a revisores médicos sugerir cambios y a super
-- admins publicar o rechazar las fichas en revisión.
--
-- MODELO DE ROLES:
--   - User.is_admin = true  → super admin (puede publicar y rechazar).
--   - User.is_reviewer = true → médico revisor (puede sugerir, NO publica).
--   - Ambos flags son false por defecto; solo se activan con set-admin-roles.ts
--     o manualmente por el DBA. NUNCA provienen del cliente (trust boundary).
--
-- FLUJO DE REVISIÓN:
--   1. Un script detecta fármacos en inglés y los marca pending.
--   2. El revisor lee source_en vs proposed, guarda suggestion + veredicto.
--   3. El admin decide: publica (aplica proposed/suggestion/custom a Drug)
--      o rechaza (Drug queda oculto del público).
--
-- SEGURIDAD — MODELO DE ACCESO:
--   - RLS habilitado SIN política anon/authenticated para drug_reviews:
--     denies-by-default para cualquier acceso directo vía PostgREST.
--   - La API (Prisma con service role) bypassa RLS por diseño de Supabase.
--   - Los endpoints del panel admin usan AdminGuard/ReviewerGuard en NestJS
--     (verifican is_admin/is_reviewer leyendo la fila User en BD).
--
-- VISIBILIDAD PÚBLICA:
--   - review_status = 'published' → visible en búsqueda y listas públicas.
--   - review_status = 'pending' | 'rejected' → OCULTO del público.
--
-- IDEMPOTENCIA:
--   Se usan DO/EXCEPTION y IF NOT EXISTS para re-ejecuciones seguras.

-- ─── 1. Enum DrugReviewStatus ────────────────────────────────────────────────

-- Estado de publicación/revisión de un fármaco.
-- pending: en revisión, oculto del público.
-- published: aprobado y visible (default para fármacos ya existentes).
-- rejected: descartado por el admin, oculto.
DO $$ BEGIN
  CREATE TYPE "DrugReviewStatus" AS ENUM ('pending', 'published', 'rejected');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ─── 2. Nuevas columnas en `users` ───────────────────────────────────────────

-- Super admin: acceso completo al panel, puede publicar y rechazar fichas.
-- DECISIÓN DE SEGURIDAD: default false; NUNCA se puede asignar desde el cliente.
-- Solo se activa mediante el script set-admin-roles.ts o DDL manual por el DBA.
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "is_admin"    BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "is_reviewer" BOOLEAN NOT NULL DEFAULT false;

-- ─── 3. Nueva columna en `drugs` ─────────────────────────────────────────────

-- review_status controla la visibilidad pública del fármaco.
-- Se inicializa en 'published' para todos los fármacos existentes,
-- preservando la visibilidad actual del catálogo.
-- Los fármacos nuevos que vengan de scripts de ingesta también arrancan
-- como 'published' (el flujo de revisión es opt-in vía flag-pending-english.ts).
ALTER TABLE "drugs"
  ADD COLUMN IF NOT EXISTS "review_status" "DrugReviewStatus" NOT NULL DEFAULT 'published';

-- Índice en review_status: acelera el filtro WHERE review_status = 'published'
-- en las queries públicas (search, listado, psychotropics), que son las más
-- frecuentes. Sin índice, Postgres haría seq scan sobre ~1000+ filas en cada búsqueda.
CREATE INDEX IF NOT EXISTS "drugs_review_status_idx"
  ON "drugs" ("review_status");

-- ─── 4. Tabla `drug_reviews` (staging) ───────────────────────────────────────
--
-- Una fila por fármaco en revisión (UNIQUE en drug_id).
-- Almacena: texto fuente EN, propuesta ES, borrador del revisor, veredicto y
-- la decisión final del admin. No se borra: es un log de auditoría de la revisión.
--
-- CAMPOS CLAVE:
--   source_en      → texto original en inglés (para comparar en el panel).
--   proposed       → versión curada en español (IA + bot, base del admin).
--   suggestion     → borrador del médico revisor (puede ser null si no editó).
--   reviewer_flags → alertas del bot médico (JSON array de strings).
--   reviewer_action → "approved" | "changes" | "rejected" (veredicto del revisor).
--   decided_by     → UUID del admin que publicó/rechazó (FK blanda a users.id).
--
-- FK onDelete Cascade: si el fármaco se borra de la BD (operación rara),
-- la revisión huérfana también desaparece. En la práctica, los fármacos no
-- se borran (soft-delete en Fase 2), pero el Cascade es la defensa correcta.

CREATE TABLE IF NOT EXISTS "drug_reviews" (
  "id"             TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,

  -- FK a drugs.id (UNIQUE: una sola revisión activa por fármaco).
  "drug_id"        TEXT NOT NULL UNIQUE REFERENCES "drugs"("id") ON DELETE CASCADE,

  -- Texto fuente en inglés (FDA/OpenFDA) serializado como JSON de DrugFichaContent.
  "source_en"      JSONB NOT NULL,

  -- Versión propuesta en español (curada por IA/bot), JSON de DrugFichaContent.
  "proposed"       JSONB NOT NULL,

  -- Borrador del médico revisor. NULL si el revisor no editó el contenido.
  "suggestion"     JSONB,

  -- Alertas del bot médico: JSON array de strings (ej. ["Posología en inglés detectada"]).
  "reviewer_flags" JSONB NOT NULL DEFAULT '[]',

  -- Veredicto del revisor: "approved" | "changes" | "rejected". NULL si aún no revisó.
  "reviewer_action" TEXT,

  -- Nota libre del revisor para el admin (contexto de su veredicto).
  "reviewer_note"  TEXT,

  -- Timestamp del momento en que el revisor guardó su veredicto.
  "reviewer_at"    TIMESTAMPTZ,

  -- UUID del médico revisor que guardó el veredicto (FK blanda a users.id).
  -- Se usa FK blanda (no REFERENCES) para no bloquear la revisión si el usuario
  -- cambia de rol o es eliminado en el futuro.
  "reviewer_id"    TEXT,

  -- Estado de la revisión (espejo de Drug.review_status para consultas al panel).
  "status"         "DrugReviewStatus" NOT NULL DEFAULT 'pending',

  -- Timestamp de la decisión del admin (publish o reject).
  "decided_at"     TIMESTAMPTZ,

  -- UUID del admin que tomó la decisión final (FK blanda).
  "decided_by"     TEXT,

  "created_at"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índice en status: acelera GET /api/admin/reviews?status=pending (la query más común).
CREATE INDEX IF NOT EXISTS "drug_reviews_status_idx"
  ON "drug_reviews" ("status");

-- ─── 5. RLS para drug_reviews (deny-by-default) ──────────────────────────────
--
-- Sin política para anon/authenticated: todo acceso directo vía PostgREST
-- queda denegado. El panel admin usa la API (rol owner/Prisma) que bypassa RLS.
-- DECISIÓN: igual que en migración 0005 y 0013 (modelo uniforme de seguridad).
ALTER TABLE "drug_reviews" ENABLE ROW LEVEL SECURITY;
