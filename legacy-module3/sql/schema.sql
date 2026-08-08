PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS drugs (
  id TEXT PRIMARY KEY,
  med_drug_id TEXT NOT NULL UNIQUE,
  generic_name TEXT NOT NULL,
  drug_class TEXT,
  indications TEXT NOT NULL DEFAULT '',
  review_status TEXT NOT NULL DEFAULT 'published'
    CHECK (review_status IN ('pending', 'published', 'rejected')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_drugs_generic_name
  ON drugs (generic_name);

CREATE INDEX IF NOT EXISTS idx_drugs_review_status
  ON drugs (review_status);

CREATE TABLE IF NOT EXISTS dosage_guides (
  id TEXT PRIMARY KEY,
  drug_id TEXT NOT NULL,
  population TEXT NOT NULL
    CHECK (population IN ('adult', 'pediatric', 'elderly', 'renal', 'hepatic')),
  dose_min REAL,
  dose_max REAL,
  unit TEXT NOT NULL,
  frequency TEXT,
  route TEXT,
  special_notes TEXT,
  FOREIGN KEY (drug_id) REFERENCES drugs (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_dosage_guides_drug_id
  ON dosage_guides (drug_id);

CREATE TABLE IF NOT EXISTS drug_interactions (
  id TEXT PRIMARY KEY,
  drug_a_id TEXT NOT NULL,
  drug_b_id TEXT NOT NULL,
  severity TEXT NOT NULL
    CHECK (severity IN ('mild', 'moderate', 'severe', 'contraindicated')),
  clinical_effect TEXT,
  management TEXT,
  evidence_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (evidence_source IN ('RxNorm', 'DrugBank', 'manual')),
  FOREIGN KEY (drug_a_id) REFERENCES drugs (id) ON DELETE CASCADE,
  FOREIGN KEY (drug_b_id) REFERENCES drugs (id) ON DELETE CASCADE,
  UNIQUE (drug_a_id, drug_b_id),
  CHECK (drug_a_id <> drug_b_id)
);

CREATE INDEX IF NOT EXISTS idx_drug_interactions_drug_a
  ON drug_interactions (drug_a_id);

CREATE INDEX IF NOT EXISTS idx_drug_interactions_drug_b
  ON drug_interactions (drug_b_id);
