-- MEDEX — Row-Level Security (RLS): estado completo de todas las tablas.
--
-- MODELO DE SEGURIDAD:
--   Todo el acceso a datos pasa por la API NestJS, que se conecta a Postgres
--   con el rol owner/postgres (DATABASE_URL). Ese rol bypassa RLS por defecto
--   (sin FORCE ROW LEVEL SECURITY), por lo que Prisma nunca ve los bloqueos.
--
--   Al habilitar RLS SIN políticas permisivas para anon/authenticated, las
--   solicitudes directas vía PostgREST (con anon key o user JWT de Supabase)
--   quedan denegadas por defecto (deny-by-default). Ningún dato de fármacos,
--   interacciones, cuotas o logs es accesible directamente desde el cliente.
--
--   TODAS las tablas —incluida `users`— son deny-by-default: RLS activo y SIN
--   políticas permisivas para anon/authenticated. El cliente NUNCA accede a la BD
--   directamente por PostgREST; el frontend usa la API NestJS (/api/me, etc.).
--
--   ⚠️ HISTÓRICO (corregido en migración 0029): `users` tuvo políticas
--   `users_select_own` / `users_update_own` / `users_insert_self`. La de UPDATE era
--   una ESCALADA DE PRIVILEGIOS: RLS es por FILA, no por COLUMNA, así que un usuario
--   autenticado podía hacer `PATCH /rest/v1/users {is_admin:true}` sobre su propia
--   fila y volverse admin. Se ELIMINARON. NO volver a crear políticas de escritura
--   sobre `users`: si algún día el cliente necesita editar su perfil, hacerlo por la
--   API, o con GRANTs a NIVEL DE COLUMNA (nunca UPDATE de fila completa).
--
--   NO se usa FORCE ROW LEVEL SECURITY en ninguna tabla (rompería el owner/Prisma).
--
-- APLICACIÓN: ejecutar en el SQL Editor de Supabase tras cada migración de schema.
-- Ver también packages/db/prisma/migrations/0005_enable_rls/migration.sql y
-- packages/db/prisma/migrations/0029_users_rls_lockdown/migration.sql.

-- ============================================================
-- 1. Activar RLS en todas las tablas (deny-by-default para anon/authenticated)
-- ============================================================

ALTER TABLE "daily_usage"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "drugs"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "search_logs"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "drug_interactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users"             ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 2. `users`: deny-by-default (SIN políticas). Ver migración 0029.
--    NO crear políticas de escritura sobre `users` (riesgo de escalada a admin).
--    Defensa en profundidad: revocar escritura directa del cliente por PostgREST.
--    (El backend usa el rol owner vía DATABASE_URL y no se ve afectado.)
-- ============================================================

DROP POLICY IF EXISTS "users_select_own" ON "users";
DROP POLICY IF EXISTS "users_update_own" ON "users";
DROP POLICY IF EXISTS "users_insert_self" ON "users";

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "users" FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "users" FROM authenticated;

-- ============================================================
-- Nota: is_admin / is_reviewer / plan SOLO se asignan desde la API (rol owner,
-- bypassa RLS) o por DDL privilegiado. Nunca desde el cliente ni user_metadata.
-- ============================================================
