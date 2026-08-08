-- Migración 0005: habilitar RLS en todas las tablas públicas.
--
-- MODELO DE SEGURIDAD:
--   Todo el acceso a datos pasa por la API NestJS, que se conecta a Postgres
--   con el rol owner/postgres (DATABASE_URL). Ese rol bypassa RLS por defecto
--   (sin FORCE ROW LEVEL SECURITY), por lo que Prisma nunca ve los bloqueos.
--
--   Al habilitar RLS SIN políticas permisivas para anon/authenticated, las
--   solicitudes directas vía PostgREST (con anon key o user JWT) quedan
--   denegadas por defecto (deny-by-default). Esto bloquea cualquier intento
--   de extraer datos de fármacos, interacciones o logs saltándose la API.
--
--   NO se usa FORCE ROW LEVEL SECURITY para no romper el acceso del owner/Prisma.
--   NO se crean políticas permisivas: el backend es el único punto de entrada.
--
-- APLICACIÓN: ejecutar en el SQL Editor de Supabase (no via prisma migrate,
-- ya que estas tablas son gestionadas externamente a las migraciones de schema).

-- daily_usage: registros de cuota por usuario — nunca deben exponerse vía REST.
ALTER TABLE "daily_usage" ENABLE ROW LEVEL SECURITY;

-- drugs: catálogo de fármacos — acceso solo a través de la API autenticada.
ALTER TABLE "drugs" ENABLE ROW LEVEL SECURITY;

-- search_logs: logs anonimizados de búsqueda — datos de métricas internos.
ALTER TABLE "search_logs" ENABLE ROW LEVEL SECURITY;

-- drug_interactions: pares de interacciones — acceso solo a través de la API.
ALTER TABLE "drug_interactions" ENABLE ROW LEVEL SECURITY;

-- users: ya cubierta en rls.sql, se incluye aquí para completitud y para que
-- esta migración sea el punto de referencia único del estado RLS.
-- (ALTER TABLE ... ENABLE ROW LEVEL SECURITY es idempotente si ya estaba habilitado.)
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
