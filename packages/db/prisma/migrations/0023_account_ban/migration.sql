-- Migración 0023: columnas para ban temporal por cuenta (anti-scraping).
--
-- DISEÑO:
--   users.banned_until TIMESTAMPTZ:
--     NULL = cuenta normal; valor en el futuro = ban activo.
--     El BanGuard rechaza peticiones mientras NOW() < banned_until.
--     Se setea por tryConsumeSearch cuando over_limit_attempts cruza el umbral.
--
--   daily_usage.over_limit_attempts INTEGER:
--     Contador separado de intentos SOBRE el límite diario (distintos de search_count).
--     Solo se incrementa cuando el usuario ya está en cuota = 0 y vuelve a intentar.
--     A diferencia de search_count, no tiene tope: queremos el conteo exacto de abuso.
--     Reset implícito cada día (al ser parte de daily_usage que es por (user_id, day)).
--
-- IDEMPOTENTE: usa ADD COLUMN IF NOT EXISTS → seguro de correr varias veces.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS banned_until TIMESTAMPTZ NULL;

ALTER TABLE "daily_usage"
  ADD COLUMN IF NOT EXISTS over_limit_attempts INTEGER NOT NULL DEFAULT 0;

-- Índice en banned_until para que el BanGuard pueda filtrar cuentas baneadas
-- eficientemente cuando se hagan queries de auditoría futuras (ej. conteo de baneados).
-- El guard principal usa el PK (id) que ya está indexado.
CREATE INDEX IF NOT EXISTS "users_banned_until_idx"
  ON "users" (banned_until)
  WHERE banned_until IS NOT NULL;
