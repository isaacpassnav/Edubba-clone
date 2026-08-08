-- MEDEX — Migración inicial Fase 1 (0001_init)
-- Crea la extensión pg_trgm, los enums, las tablas y los índices (normales + GIN).
-- Generada a mano de forma coherente con prisma/schema.prisma (no hay DB conectada).
-- Nombres de tabla en plural (vía @@map); nombres de columna en snake_case.

-- ============================================================================
-- Extensiones
-- ============================================================================

-- pg_trgm: habilita búsqueda fuzzy (trigramas) en generic_name vía GIN.
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ============================================================================
-- Enums
-- ============================================================================

CREATE TYPE "InteractionSeverity" AS ENUM ('mild', 'moderate', 'severe', 'contraindicated');
CREATE TYPE "DosagePopulation" AS ENUM ('adult', 'pediatric', 'elderly', 'renal', 'hepatic');
CREATE TYPE "InteractionEvidenceSource" AS ENUM ('RxNorm', 'DrugBank', 'manual');
CREATE TYPE "SearchType" AS ENUM ('text', 'voice', 'barcode');
CREATE TYPE "UserRole" AS ENUM ('professional', 'student', 'admin');
CREATE TYPE "Profession" AS ENUM ('nurse', 'physician', 'pharmacist', 'other');
CREATE TYPE "Country" AS ENUM ('PE', 'AR', 'CO', 'MX');

-- ============================================================================
-- Tabla: drugs
-- ============================================================================

CREATE TABLE "drugs" (
    "id" TEXT NOT NULL,
    "med_drug_id" TEXT NOT NULL,
    "generic_name" TEXT NOT NULL,
    -- brand_names: Json (array de { country, name }) — ver decisión en schema.prisma.
    "brand_names" JSONB NOT NULL DEFAULT '[]',
    -- brand_names_search: proyección plana de nombres para array search (GIN).
    "brand_names_search" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "atc_code" TEXT,
    "rxnorm_id" TEXT,
    "digemid_id" TEXT,
    "ndc_code" TEXT,
    "mechanism" TEXT,
    "indications" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "contraindications" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    -- adverse_effects: Json (array de { description, classification }).
    "adverse_effects" JSONB NOT NULL DEFAULT '[]',
    "pregnancy_category" TEXT,
    "lactation_safety" TEXT,
    "therapeutic_margin_narrow" BOOLEAN NOT NULL DEFAULT false,
    "drug_class" TEXT,
    "route_of_administration" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "is_essential_who" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "drugs_pkey" PRIMARY KEY ("id")
);

-- Unicidad del identificador médico interno.
CREATE UNIQUE INDEX "drugs_med_drug_id_key" ON "drugs" ("med_drug_id");

-- Índices normales requeridos (Prompt 1.2).
CREATE INDEX "drugs_generic_name_idx" ON "drugs" ("generic_name");
CREATE INDEX "drugs_atc_code_idx" ON "drugs" ("atc_code");
CREATE INDEX "drugs_rxnorm_id_idx" ON "drugs" ("rxnorm_id");
CREATE INDEX "drugs_digemid_id_idx" ON "drugs" ("digemid_id");

-- Índice GIN con gin_trgm_ops para fuzzy search (similarity / ILIKE) en generic_name.
CREATE INDEX "drugs_generic_name_trgm_idx" ON "drugs" USING GIN ("generic_name" gin_trgm_ops);

-- Índice GIN para array search en brand_names_search (operadores @>, &&, =ANY).
CREATE INDEX "drugs_brand_names_search_gin_idx" ON "drugs" USING GIN ("brand_names_search");

-- ============================================================================
-- Tabla: dosage_guides
-- ============================================================================

CREATE TABLE "dosage_guides" (
    "id" TEXT NOT NULL,
    "drug_id" TEXT NOT NULL,
    "population" "DosagePopulation" NOT NULL,
    "dose_min" DOUBLE PRECISION,
    "dose_max" DOUBLE PRECISION,
    "unit" TEXT NOT NULL,
    "frequency" TEXT,
    "route" TEXT,
    "special_notes" TEXT,
    "evidence_level" TEXT,

    CONSTRAINT "dosage_guides_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "dosage_guides_drug_id_idx" ON "dosage_guides" ("drug_id");

ALTER TABLE "dosage_guides"
    ADD CONSTRAINT "dosage_guides_drug_id_fkey"
    FOREIGN KEY ("drug_id") REFERENCES "drugs" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Tabla: drug_interactions
-- ============================================================================

CREATE TABLE "drug_interactions" (
    "id" TEXT NOT NULL,
    "drug_a_id" TEXT NOT NULL,
    "drug_b_id" TEXT NOT NULL,
    "severity" "InteractionSeverity" NOT NULL,
    "mechanism" TEXT,
    "clinical_effect" TEXT,
    "management" TEXT,
    "evidence_source" "InteractionEvidenceSource" NOT NULL,

    CONSTRAINT "drug_interactions_pkey" PRIMARY KEY ("id")
);

-- Un par de fármacos no debe duplicarse.
CREATE UNIQUE INDEX "drug_interactions_drug_a_id_drug_b_id_key" ON "drug_interactions" ("drug_a_id", "drug_b_id");
CREATE INDEX "drug_interactions_drug_a_id_idx" ON "drug_interactions" ("drug_a_id");
CREATE INDEX "drug_interactions_drug_b_id_idx" ON "drug_interactions" ("drug_b_id");

ALTER TABLE "drug_interactions"
    ADD CONSTRAINT "drug_interactions_drug_a_id_fkey"
    FOREIGN KEY ("drug_a_id") REFERENCES "drugs" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "drug_interactions"
    ADD CONSTRAINT "drug_interactions_drug_b_id_fkey"
    FOREIGN KEY ("drug_b_id") REFERENCES "drugs" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Tabla: users
-- ============================================================================

CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "country" "Country",
    "profession" "Profession",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_email_key" ON "users" ("email");

-- ============================================================================
-- Tabla: search_logs (analytics anonimizado — SIN user_id)
-- ============================================================================

CREATE TABLE "search_logs" (
    "id" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "search_type" "SearchType" NOT NULL,
    "result_count" INTEGER NOT NULL,
    "user_country" "Country",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "search_logs_created_at_idx" ON "search_logs" ("created_at");
