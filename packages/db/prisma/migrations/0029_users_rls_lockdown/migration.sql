-- Migración 0029: CIERRE de escalada de privilegios en public.users (CRÍTICO).
--
-- VULNERABILIDAD (confirmada en prod 2026-07-02):
--   La tabla public.users tenía la policy RLS `users_update_own` para el rol
--   `authenticated` con chequeo SOLO de fila (id = auth.uid()). RLS es por FILA,
--   no por COLUMNA: cualquier usuario logueado podía, vía PostgREST con la anon
--   key pública + su JWT, ejecutar:
--       PATCH /rest/v1/users?id=eq.<su-uid>  { "is_admin": true }
--   y auto-escalar a super admin (o ponerse "plan":"ilimitado" gratis, o
--   "is_reviewer":true). El backend (AdminGuard) lee is_admin de la BD → le daba
--   acceso total al panel /admin. Escalada de privilegios explotable.
--
-- FIX (modelo deny-by-default, igual que TODAS las demás tablas):
--   El único punto de entrada legítimo a `users` es la API NestJS, que se conecta
--   con el rol owner/postgres (DATABASE_URL) y BYPASSA RLS. El frontend NUNCA
--   accede a `users` por PostgREST (usa /api/me). Por tanto el cliente
--   (anon/authenticated) NO necesita ninguna política permisiva sobre `users`.
--
--   1. DROP de las 3 policies del cliente → RLS sin políticas = deny-by-default.
--   2. REVOKE de escritura directa (INSERT/UPDATE/DELETE/TRUNCATE) para
--      anon/authenticated (defensa en profundidad; RLS ya lo bloquea, pero esta
--      tabla guarda is_admin/plan y merece doble candado).
--
-- IDEMPOTENTE: ENABLE RLS y DROP POLICY IF EXISTS son seguros de re-ejecutar.
-- NO afecta al backend (owner bypassa RLS) ni al frontend (no usa acceso directo).

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_select_own" ON "users";
DROP POLICY IF EXISTS "users_update_own" ON "users";
DROP POLICY IF EXISTS "users_insert_self" ON "users";

-- Defensa en profundidad: el cliente no debe poder escribir `users` ni siquiera
-- si en el futuro se añadiera una policy permisiva por error.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "users" FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "users" FROM authenticated;
