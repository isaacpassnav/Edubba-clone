/**
 * Carga el seed de fármacos (`data/drugs.seed.json`) en la base de datos
 * Supabase/Postgres vía Prisma. Idempotente: hace upsert por `med_drug_id`.
 *
 * Uso: `pnpm --filter @medex/db load:seed` (requiere DATABASE_URL en packages/db/.env).
 */

import { readFileSync } from "node:fs";
import { PrismaClient, type Prisma } from "@prisma/client";

// Node 21+: carga packages/db/.env en process.env para que Prisma lea DATABASE_URL.
process.loadEnvFile(new URL("../.env", import.meta.url));

/** Forma de un registro del seed JSON (superset del modelo Drug). */
interface SeedRecord {
  id: string;
  med_drug_id: string;
  generic_name: string;
  brand_names: Prisma.InputJsonValue;
  brand_names_search?: string[];
  atc_code: string | null;
  rxnorm_id: string | null;
  digemid_id: string | null;
  ndc_code: string | null;
  mechanism: string | null;
  posology: string | null;
  indications: string[];
  contraindications: string[];
  interactions_text: string | null;
  adverse_effects: Prisma.InputJsonValue;
  pregnancy_category: string | null;
  lactation_safety: string | null;
  therapeutic_margin_narrow: boolean;
  drug_class: string | null;
  route_of_administration: string[];
  is_essential_who: boolean;
  version: number;
}

const prisma = new PrismaClient();

/**
 * Lee el seed, hace upsert de cada fármaco y reporta el total en la tabla.
 */
async function main(): Promise<void> {
  const seedUrl = new URL("../data/drugs.seed.json", import.meta.url);
  const records = JSON.parse(readFileSync(seedUrl, "utf-8")) as SeedRecord[];

  console.log(`MEDEX · cargando ${records.length} fármacos en la DB…`);

  let upserted = 0;
  for (const r of records) {
    const data = {
      id: r.id,
      med_drug_id: r.med_drug_id,
      generic_name: r.generic_name,
      brand_names: r.brand_names,
      brand_names_search: r.brand_names_search ?? [],
      atc_code: r.atc_code,
      rxnorm_id: r.rxnorm_id,
      digemid_id: r.digemid_id,
      ndc_code: r.ndc_code,
      mechanism: r.mechanism,
      posology: r.posology,
      indications: r.indications,
      contraindications: r.contraindications,
      interactions_text: r.interactions_text,
      adverse_effects: r.adverse_effects,
      pregnancy_category: r.pregnancy_category,
      lactation_safety: r.lactation_safety,
      therapeutic_margin_narrow: r.therapeutic_margin_narrow,
      drug_class: r.drug_class,
      route_of_administration: r.route_of_administration,
      is_essential_who: r.is_essential_who,
      version: r.version,
    } satisfies Prisma.DrugCreateInput;

    await prisma.drug.upsert({
      where: { med_drug_id: r.med_drug_id },
      create: data,
      update: data,
    });
    upserted += 1;
  }

  const total = await prisma.drug.count();
  console.log(`✓ Upsert completado: ${upserted} procesados · ${total} fármacos en la tabla "drugs".`);
}

main()
  .catch((error: unknown) => {
    console.error("Error cargando el seed:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
