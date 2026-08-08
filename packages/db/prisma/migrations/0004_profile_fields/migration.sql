-- Migración 0004: añade campo university al modelo User.
--
-- Contexto: el registro de estudiantes captura la universidad. El campo es
-- opcional (NULL para profesionales). IF NOT EXISTS garantiza idempotencia
-- si se aplica dos veces (p. ej. entorno de CI).

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "university" TEXT;
