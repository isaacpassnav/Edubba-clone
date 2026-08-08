-- MEDEX — Migración 0015: Propuestas de fármaco (revisión tipo control de versiones).
--
-- Introduce la tabla `drug_proposals`: a diferencia de `drug_reviews` (flujo
-- ENG→ESP con una sola sugerencia por fármaco), `drug_proposals` soporta MUCHOS
-- revisores en paralelo. Cada revisor propone sus cambios sobre un fármaco (o uno
-- nuevo) como una "rama"/PR; el super admin la revisa y la aprueba (aplica el
-- contenido al fármaco) o la rechaza.
--
-- MODELO DE ROLES:
--   - El revisor (is_reviewer) CREA propuestas (status='pending').
--   - El super admin (is_admin) las aprueba (aplica) o rechaza.
--   - 1 propuesta PENDIENTE por (drug_id, reviewer_id); las resueltas quedan
--     como historial de auditoría.
--
-- SEGURIDAD — MODELO DE ACCESO:
--   - RLS habilitado SIN política anon/authenticated: deny-by-default para
--     cualquier acceso directo vía PostgREST. La API (Prisma con service role)
--     bypassa RLS por diseño. Modelo uniforme con migraciones 0005/0013/0014.
--   - reviewer_id y decided_by son FK blandas (sin REFERENCES) para no bloquear
--     si el usuario cambia de rol o se desactiva en el futuro.
--   - drug_id tiene FK con ON DELETE CASCADE: si se borra el fármaco, sus
--     propuestas se eliminan.
--
-- IDEMPOTENCIA:
--   Se usan DO/EXCEPTION y IF NOT EXISTS para re-ejecuciones seguras.

-- ─── 1. Enums ────────────────────────────────────────────────────────────────

-- Tipo de propuesta: editar un fármaco existente o proponer uno nuevo.
DO $$ BEGIN
  CREATE TYPE "DrugProposalKind" AS ENUM ('edit', 'new_drug');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Estado de la propuesta en la cola del super admin.
DO $$ BEGIN
  CREATE TYPE "DrugProposalStatus" AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ─── 2. Tabla drug_proposals ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "drug_proposals" (
  "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,

  -- Tipo de propuesta.
  "kind" "DrugProposalKind" NOT NULL DEFAULT 'edit',

  -- Fármaco objetivo. NULL cuando kind = new_drug (aún no existe la fila).
  "drug_id" TEXT,

  -- Nombre genérico propuesto para un fármaco nuevo. NULL en edit.
  "proposed_generic_name" TEXT,

  -- Contenido propuesto de la ficha (JSON de DrugFichaContent).
  "content" JSONB NOT NULL,

  -- Comentario del revisor (contexto del cambio). NULL si no dejó nota.
  "reviewer_note" TEXT,

  -- Estado en la cola del super admin.
  "status" "DrugProposalStatus" NOT NULL DEFAULT 'pending',

  -- UUID del médico revisor autor (FK blanda a users.id).
  "reviewer_id" TEXT NOT NULL,

  -- Nombre o email del revisor, cacheado para mostrar en la cola sin join.
  "reviewer_label" TEXT,

  -- Nota del admin al resolver. NULL si pendiente.
  "admin_note" TEXT,

  -- UUID del super admin que resolvió (FK blanda). NULL si pendiente.
  "decided_by" TEXT,

  -- Timestamp de la decisión del admin. NULL si pendiente.
  "decided_at" TIMESTAMPTZ,

  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- FK al fármaco objetivo con borrado en cascada.
  CONSTRAINT "drug_proposals_drug_id_fkey"
    FOREIGN KEY ("drug_id") REFERENCES "drugs" ("id") ON DELETE CASCADE
);

-- Índices de consulta.
CREATE INDEX IF NOT EXISTS "drug_proposals_status_idx"
  ON "drug_proposals" ("status");
CREATE INDEX IF NOT EXISTS "drug_proposals_drug_id_idx"
  ON "drug_proposals" ("drug_id");
CREATE INDEX IF NOT EXISTS "drug_proposals_reviewer_id_idx"
  ON "drug_proposals" ("reviewer_id");

-- ─── 3. RLS para drug_proposals (deny-by-default) ────────────────────────────
--
-- Sin política para anon/authenticated: todo acceso directo vía PostgREST queda
-- denegado. La API (rol owner/Prisma) bypassa RLS y aplica la autorización con
-- AdminGuard/ReviewerGuard en NestJS.
ALTER TABLE "drug_proposals" ENABLE ROW LEVEL SECURITY;
