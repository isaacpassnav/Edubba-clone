-- MEDEX — Migración 0010: Tablas de facturación Culqi.
--
-- Agrega las tablas `subscriptions` y `billing_events` para gestionar pagos
-- con Culqi (tarjeta recurrente y pase Yape de 1 mes).
--
-- MODELO DE SEGURIDAD:
--   Ambas tablas tienen RLS habilitado SIN políticas para anon/authenticated,
--   siguiendo el patrón de la migración 0005. Solo la API (Prisma con service
--   role / owner) tiene acceso directo; las peticiones vía PostgREST quedan
--   denegadas por defecto (deny-by-default).
--
--   Los campos Culqi (customer_id, card_id, subscription_id) se almacenan
--   como identificadores de referencia; la API NUNCA persiste datos de tarjeta.
--   Culqi tokeniza los datos de pago en su infraestructura PCI-DSS.
--
-- IDEMPOTENCIA:
--   Todas las operaciones usan IF NOT EXISTS / DO NOTHING para permitir
--   re-ejecuciones sin error.

-- ─── Enums ──────────────────────────────────────────────────────────────────

-- Proveedor/medio de la suscripción.
DO $$ BEGIN
  CREATE TYPE "SubscriptionProvider" AS ENUM (
    'culqi_card',
    'culqi_yape_oneoff'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Estado de una suscripción o pase de MEDEX.
DO $$ BEGIN
  CREATE TYPE "SubscriptionStatus" AS ENUM (
    'pending_confirmation',
    'active',
    'past_due',
    'canceled',
    'expired'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ─── Tabla subscriptions ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "subscriptions" (
  "id"                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id"                TEXT NOT NULL
                             REFERENCES "users"("id") ON DELETE CASCADE,
  "provider"               "SubscriptionProvider" NOT NULL,
  "target_plan"            "Plan" NOT NULL DEFAULT 'pro',
  "status"                 "SubscriptionStatus" NOT NULL DEFAULT 'pending_confirmation',
  -- Identificadores de Culqi (nunca se almacenan datos de tarjeta).
  "culqi_customer_id"      TEXT,
  "culqi_card_id"          TEXT,
  "culqi_subscription_id"  TEXT UNIQUE,   -- único porque Culqi genera un sxn_ por ciclo
  "culqi_plan_id"          TEXT,
  "current_period_end"     TIMESTAMPTZ,
  -- amount_cents: entero (céntimos). NUNCA Float para dinero (evita errores de punto flotante).
  "amount_cents"           INTEGER NOT NULL,
  "currency"               TEXT NOT NULL DEFAULT 'PEN',
  "created_at"             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at"             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices para las queries más frecuentes del servicio.
CREATE INDEX IF NOT EXISTS "subscriptions_user_id_idx"
  ON "subscriptions" ("user_id");

CREATE INDEX IF NOT EXISTS "subscriptions_status_idx"
  ON "subscriptions" ("status");

-- Actualiza updated_at automáticamente (trigger).
-- Reutiliza el patrón del proyecto; si la función ya existe, la trigger se crea de igual modo.
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
  CREATE TRIGGER "subscriptions_updated_at"
    BEFORE UPDATE ON "subscriptions"
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Habilitar RLS (deny-by-default para anon; la API usa el rol owner que bypassa RLS).
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;

-- ─── Tabla billing_events ───────────────────────────────────────────────────

-- Registro inmutable de eventos de webhook Culqi procesados.
-- culqi_event_id es UNIQUE para garantizar idempotencia del webhook:
-- si el mismo evento llega dos veces, el segundo INSERT falla y la API
-- responde 200 sin procesar lógica de negocio duplicada.

CREATE TABLE IF NOT EXISTS "billing_events" (
  "id"               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "culqi_event_id"   TEXT NOT NULL UNIQUE,
  "event_type"       TEXT NOT NULL,
  "processed_at"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "payload"          JSONB NOT NULL
);

-- Habilitar RLS (mismo patrón que el resto de las tablas sensibles).
ALTER TABLE "billing_events" ENABLE ROW LEVEL SECURITY;
