-- MEDEX — Migración 0024: Calendario de vacunación (PAI Perú / OMS).
--
-- Introduce la tabla `vaccine_schedule_entries`: calendario estructurado de
-- vacunación por etapa del ciclo de vida (prenatal → adulto mayor / riesgo
-- especial). Fuente primaria: NTS N° 246-MINSA/DGIESP-2026.
--
-- MODELO DE ACCESO:
--   - Solo lectura para usuarios autenticados (GET /api/vaccination-schedule).
--   - RLS habilitado SIN políticas anon/authenticated: deny-by-default para
--     cualquier acceso directo vía PostgREST con la anon key.
--   - La API (Prisma con service role / rol owner) bypassa RLS y aplica la
--     autorización con SupabaseAuthGuard + BanGuard + ThrottlerGuard.
--   - La API filtra siempre por review_status = 'published': las entradas
--     'pending' son invisibles para el usuario final.
--
-- FK BLANDA a drugs:
--   med_drug_id TEXT (nullable, sin REFERENCES) — igual que reviewer_id en
--   drug_reviews, decided_by en drug_proposals y user_id en feedback. Esta
--   decisión evita que un borrado/actualización de la tabla drugs rompa el
--   calendario; la resolución del enlace a la ficha es responsabilidad de la API.
--
-- IDEMPOTENCIA:
--   - Enums con guard DO $$ ... EXCEPTION WHEN duplicate_object THEN NULL $$.
--   - CREATE TABLE IF NOT EXISTS.
--   - CREATE INDEX IF NOT EXISTS en todos los índices.
--   - La unicidad por clave natural (vaccine_key + life_course + age_label +
--     dose_label + COALESCE(target_group,'')) se garantiza en la capa de seed
--     (findFirst + upsert), NO con un UNIQUE SQL, porque target_group es
--     nullable y un índice UNIQUE de Postgres trata NULL ≠ NULL, lo que
--     provocaría duplicados en re-ejecuciones del seed cuando target_group = NULL.
--
-- PARA APLICAR (ejecutar con el dueño del schema o service_role):
--   cd packages/db
--   NODE_OPTIONS=--use-system-ca \
--     npx prisma db execute --file prisma/migrations/0024_vaccination_schedule/migration.sql \
--     --url "$DATABASE_URL"

-- ─── 1. Tipos ENUM (idempotentes: el guard evita el error si ya existen) ─────

DO $$ BEGIN
  CREATE TYPE "VaccineLifeCourse" AS ENUM (
    'prenatal',
    'child',
    'adolescent',
    'young_adult',
    'adult',
    'older_adult',
    'special_risk'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "VaccineDoseKind" AS ENUM (
    'primary',
    'booster',
    'single',
    'annual',
    'catch_up'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "VaccineScheduleStatus" AS ENUM (
    'pending',
    'published'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── 2. Tabla vaccine_schedule_entries ────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "vaccine_schedule_entries" (

  -- PK: UUID generado por Postgres (o por Prisma en JS con @default(uuid())).
  "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,

  -- FK blanda a drugs.med_drug_id. NULL cuando no hay ficha en el catálogo.
  -- Sin REFERENCES para no bloquear borrados/actualizaciones de drugs.
  "med_drug_id" TEXT,

  -- Clave temática del biológico (slug, ej. "vacuna-bcg").
  "vaccine_key" TEXT NOT NULL,

  -- Nombre completo de la presentación del biológico para la UI.
  "vaccine_label" TEXT NOT NULL,

  -- Etapa del ciclo de vida: prenatal → child → adolescent → young_adult →
  -- adult → older_adult → special_risk.
  "life_course" "VaccineLifeCourse" NOT NULL,

  -- Grupo objetivo específico (ej. "Gestante"). NULL = aplica a toda la etapa.
  "target_group" TEXT,

  -- Descripción textual de la edad de aplicación (ej. "2 meses").
  "age_label" TEXT NOT NULL,

  -- Edad mínima en días. NULL para etapas no basadas en días (prenatal).
  "age_min_days" INTEGER,

  -- Edad máxima en días. NULL si no tiene límite superior.
  "age_max_days" INTEGER,

  -- Tipo de dosis.
  "dose_kind" "VaccineDoseKind" NOT NULL,

  -- Número de dosis en la serie primaria (1, 2, 3…). NULL para dosis única/anual.
  "dose_number" INTEGER,

  -- Etiqueta de la dosis para la UI (ej. "1ra dosis", "Dosis Única").
  "dose_label" TEXT NOT NULL,

  -- Intervalo entre dosis de la serie (texto libre, ej. "2 meses"). NULL si no aplica.
  "interval" TEXT,

  -- Vía de administración abreviada (ej. "IM", "ID", "SC", "Oral"). NULL si no especificada.
  "route" TEXT,

  -- Volumen de la dosis (ej. "0.5 ml"). NULL si no aplica.
  "dose_volume" TEXT,

  -- Notas clínicas / advertencias / condiciones especiales. NULL si ninguna.
  "notes" TEXT,

  -- Si la dosis es condicional a un criterio clínico o epidemiológico.
  "is_conditional" BOOLEAN NOT NULL DEFAULT false,

  -- Referencia de la fuente normativa (NTS, resolución, etc.).
  "source_ref" TEXT NOT NULL,

  -- Banderas del proceso de curación/OCR. JSONB vacío por defecto.
  "ocr_flags" JSONB NOT NULL DEFAULT '[]',

  -- Indica si la entrada fue curada desde fuentes externas a la NTS 246.
  "is_externally_curated" BOOLEAN NOT NULL DEFAULT false,

  -- Estado de publicación. La API filtra siempre a 'published'.
  "review_status" "VaccineScheduleStatus" NOT NULL DEFAULT 'pending',

  -- Orden de presentación dentro del life_course (calculado por el seed).
  "sort_order" INTEGER NOT NULL DEFAULT 0,

  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── 3. Índices ───────────────────────────────────────────────────────────────

-- Índice compuesto para la query principal: filtrar por life_course + ordenar.
CREATE INDEX IF NOT EXISTS "vsce_life_course_sort_order_idx"
  ON "vaccine_schedule_entries" ("life_course", "sort_order");

-- Índice para la query by-drug: filtrar por med_drug_id.
-- Parcial (WHERE NOT NULL) para no ocupar espacio con las filas sin ficha.
CREATE INDEX IF NOT EXISTS "vsce_med_drug_id_idx"
  ON "vaccine_schedule_entries" ("med_drug_id")
  WHERE "med_drug_id" IS NOT NULL;

-- Índice para el filtro de publicación (la query siempre filtra review_status).
CREATE INDEX IF NOT EXISTS "vsce_review_status_idx"
  ON "vaccine_schedule_entries" ("review_status");

-- Índice para consultas por vaccine_key (agrupa dosis del mismo biológico).
CREATE INDEX IF NOT EXISTS "vsce_vaccine_key_idx"
  ON "vaccine_schedule_entries" ("vaccine_key");

-- ─── 4. RLS (deny-by-default para acceso directo vía PostgREST / anon key) ──
-- Sin política para anon/authenticated: toda petición directa queda denegada.
-- La API (Prisma con service role) bypassa RLS. Modelo uniforme con 0005, 0013,
-- 0017, 0018, 0022.
ALTER TABLE "vaccine_schedule_entries" ENABLE ROW LEVEL SECURITY;
