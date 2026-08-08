-- MEDEX — Migración 0022: Solicitudes de prueba (leads de demo / "Solicita tu prueba").
--
-- Introduce la tabla `demo_requests`: canal para capturar leads de personas
-- interesadas en probar Edubba antes de que exista un flujo de auto-registro.
-- El equipo los revisa manualmente y les crea una cuenta.
--
-- MODELO DE ACCESO:
--   - El formulario público envía datos a POST /api/demo-requests (sin auth).
--   - Solo el super admin puede listar y actualizar el estado (AdminGuard en API).
--   - No se expone el lead al usuario tras el envío (responde solo { ok: true }).
--
-- SEGURIDAD — MODELO DE ACCESO:
--   - RLS habilitado SIN política anon/authenticated: deny-by-default para
--     cualquier acceso directo vía PostgREST con la anon key.
--   - La API (Prisma con service role / rol owner) bypassa RLS por diseño.
--     Modelo uniforme con 0005, 0013, 0017 (feedback).
--   - El campo `status` es TEXT (no enum de Postgres) para poder agregar
--     estados futuros sin DDL adicional; los valores permitidos se validan en
--     la capa de API (zod). Default: 'pendiente'.
--
-- IDEMPOTENCIA:
--   IF NOT EXISTS en CREATE TABLE e índices para re-ejecuciones seguras.

-- ─── 1. Tabla demo_requests ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "demo_requests" (
  -- PK: UUID generado en Postgres (o por Prisma en JS con @default(uuid())).
  "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,

  -- Email del interesado. NOT NULL: es el dato de contacto esencial.
  "email" TEXT NOT NULL,

  -- Nombre completo. NOT NULL: mínimo de identificación del lead.
  "full_name" TEXT NOT NULL,

  -- Profesión (enfermero, médico, farmacéutico, etc.). Opcional: texto libre.
  "profession" TEXT,

  -- Mensaje libre del interesado (por qué quiere probar, contexto). Opcional.
  "message" TEXT,

  -- Estado del lead. Valores válidos (validados en API): pendiente | contactado
  -- | aprobado | rechazado. TEXT sin enum Postgres para flexibilidad futura.
  "status" TEXT NOT NULL DEFAULT 'pendiente',

  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── 2. Índices ───────────────────────────────────────────────────────────────
-- Optimizan las queries del panel de admin: filtro por estado y orden por fecha.

CREATE INDEX IF NOT EXISTS "demo_requests_status_idx"
  ON "demo_requests" ("status");

CREATE INDEX IF NOT EXISTS "demo_requests_created_at_idx"
  ON "demo_requests" ("created_at");

-- ─── 3. RLS (deny-by-default para anon) ──────────────────────────────────────
-- Sin política para anon/authenticated: todo acceso directo vía PostgREST queda
-- denegado. La API (rol owner/Prisma) bypassa RLS y aplica la autorización con
-- ThrottlerGuard (público, POST) y SupabaseAuthGuard + AdminGuard (GET/PATCH).
ALTER TABLE "demo_requests" ENABLE ROW LEVEL SECURITY;
