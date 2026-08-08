-- Migración 0026: defensa anti-scraping POR IP (cuenta demo compartida).
--
-- CONTEXTO:
--   La búsqueda exige auth, pero las cuentas demo (DEMO_EMAILS) se comparten con
--   mucha gente. La cuota por CUENTA (daily_usage) es compartida → un solo scraper
--   la agota y deja sin servicio al resto. Esta migración introduce defensa por IP:
--     1) ip_daily_usage: cuota diaria por (cuenta demo + IP). Cada IP recibe su
--        propio cap (DEMO_SEARCH_DAILY_LIMIT). Persistida en DB para sobrevivir los
--        cold-starts de Koyeb free (un contador in-memory se resetearía y regalaría
--        cupo nuevo en cada arranque).
--     2) banned_ips: IP baneada temporalmente por patrón NO humano. El IpBanGuard
--        rechaza con 403 toda petición desde una IP con banned_until en el futuro.
--
-- ⚠️ DEPENDE DE `trust proxy` (TRUST_PROXY en la API + main.ts). Si la app no
--    resuelve la IP real del cliente detrás del edge de Koyeb, estas tablas
--    agruparán a todos bajo la IP del edge. Verificar con GET /api/debug/ip.
--
-- SEGURIDAD — MODELO DE ACCESO (igual que 0005/0022):
--   RLS habilitado SIN política anon/authenticated → deny-by-default vía PostgREST.
--   La API (rol owner / Prisma) bypassa RLS por diseño; es el único punto de entrada.
--
-- IDEMPOTENTE: IF NOT EXISTS en tablas, índices y FK → seguro de re-ejecutar.
--
-- APLICACIÓN (la corre el DUEÑO, no se aplica automáticamente):
--   psql "$DATABASE_URL" -f packages/db/prisma/migrations/0026_ip_anti_scraping/migration.sql
--   (o pegar en el SQL Editor de Supabase). Luego: pnpm --filter @medex/db db:generate

-- ─── 1. Tabla ip_daily_usage — cuota diaria por (cuenta demo + IP) ───────────────

CREATE TABLE IF NOT EXISTS "ip_daily_usage" (
    -- PK TEXT con UUID (mismo patrón que daily_usage; el INSERT raw usa gen_random_uuid()).
    "id"                  TEXT    NOT NULL,
    "user_id"             TEXT    NOT NULL,
    -- IP del cliente (req.ip con trust proxy). TEXT soporta IPv4 e IPv6.
    "ip"                  TEXT    NOT NULL,
    -- Fecha UTC (DATE, sin hora) del día de uso.
    "day"                 DATE    NOT NULL,
    "search_count"        INTEGER NOT NULL DEFAULT 0,
    -- Intentos sobre el cap por IP (sin tope: queremos el conteo real de abuso).
    "over_limit_attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ip_daily_usage_pkey" PRIMARY KEY ("id")
);

-- Unicidad por (cuenta + IP + día): hace atómico el upsert (ON CONFLICT) por IP.
CREATE UNIQUE INDEX IF NOT EXISTS "ip_daily_usage_user_id_ip_day_key"
  ON "ip_daily_usage" ("user_id", "ip", "day");

-- Índice por IP para auditoría / detección de abuso por IP.
CREATE INDEX IF NOT EXISTS "ip_daily_usage_ip_idx"
  ON "ip_daily_usage" ("ip");

-- FK: al eliminar un user se eliminan sus registros de uso por IP.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'ip_daily_usage_user_id_fkey'
  ) THEN
    ALTER TABLE "ip_daily_usage"
      ADD CONSTRAINT "ip_daily_usage_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users" ("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ─── 2. Tabla banned_ips — ban temporal por IP ──────────────────────────────────

CREATE TABLE IF NOT EXISTS "banned_ips" (
    -- PK = la IP: una sola fila de ban por IP (upsert idempotente por ON CONFLICT).
    "ip"           TEXT        NOT NULL,
    "banned_until" TIMESTAMPTZ NOT NULL,
    -- Motivo del ban (auditoría). SIN PII ni términos de búsqueda.
    "reason"       TEXT,
    "created_at"   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT "banned_ips_pkey" PRIMARY KEY ("ip")
);

-- Índice en banned_until para purga/auditoría eficiente de bans vencidos.
CREATE INDEX IF NOT EXISTS "banned_ips_banned_until_idx"
  ON "banned_ips" ("banned_until");

-- ─── 3. RLS (deny-by-default para anon/authenticated) ───────────────────────────

ALTER TABLE "ip_daily_usage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "banned_ips"     ENABLE ROW LEVEL SECURITY;
