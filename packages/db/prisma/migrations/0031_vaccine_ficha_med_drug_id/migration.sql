-- Migración 0031: mapear la ficha de vacuna con el biológico del catálogo.
--
-- Añade `med_drug_id` (nullable) a vaccine_fichas. Permite que la página de
-- medicamento de una vacuna (/medicamento/[id], drug_class="Vacuna") que YA tiene
-- ficha redirija a su ficha de vacuna (/vacunas/[vaccine_key]) — retirando la
-- ficha-de-fármaco para vacunas y arreglando de paso el buscador (que enruta por
-- /medicamento/[id]).
--
-- IDEMPOTENTE: ADD COLUMN IF NOT EXISTS.

ALTER TABLE "vaccine_fichas"
  ADD COLUMN IF NOT EXISTS med_drug_id TEXT NULL;

CREATE INDEX IF NOT EXISTS "vaccine_fichas_med_drug_id_idx"
  ON "vaccine_fichas" ("med_drug_id")
  WHERE med_drug_id IS NOT NULL;
