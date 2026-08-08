/**
 * Carga el set CURADO de interacciones farmacológicas
 * (`data/interactions.curated.json`) en la tabla `drug_interactions` vía Prisma.
 *
 * Para cada par {a, b} (nombres genéricos en inglés) resuelve el `id` de cada
 * fármaco. La tabla `drugs` solo persiste `generic_name` (en español), NO la
 * columna `source_name_en`, por lo que la resolución se hace en dos pasos:
 *   1) Mapa EN→id construido desde `data/drugs.seed.json`, que SÍ conserva
 *      `source_name_en` junto al `id` (el mismo `id` que `load-seed.ts` persiste
 *      como PK de `drugs`). Esto cubre los nombres en inglés del set curado.
 *   2) Fallback case-insensitive contra `drugs.generic_name` por si el nombre
 *      curado coincidiera directamente con el nombre en español.
 * Cada id resuelto se valida contra la DB antes de usarse (el seed podría estar
 * desincronizado con la tabla). Si ambos fármacos existen, hace upsert
 * idempotente normalizando el orden del par (id menor primero) para evitar
 * duplicados invertidos y respetar la clave única `(drug_a_id, drug_b_id)`. Si
 * algún fármaco no está cargado, omite la interacción y la contabiliza.
 *
 * Requisito previo: los fármacos deben estar ya cargados (`pnpm load:seed`).
 *
 * Uso: `pnpm --filter @medex/db load:interactions`
 * (requiere DATABASE_URL en packages/db/.env).
 */

import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import type { InteractionSeverity } from "@medex/types";

// Node 21+: carga packages/db/.env en process.env para que Prisma lea DATABASE_URL.
process.loadEnvFile(new URL("../.env", import.meta.url));

/**
 * Severidades válidas almacenables en `DrugInteraction`.
 * (El tipo TS `InteractionSeverity` incluye "none", que NO se persiste: una fila
 * siempre representa una interacción existente. Ver schema.prisma.)
 */
const STORABLE_SEVERITIES = [
  "mild",
  "moderate",
  "severe",
  "contraindicated",
] as const;

/** Severidad persistible en la tabla (subconjunto de `InteractionSeverity`). */
type StorableSeverity = Exclude<InteractionSeverity, "none">;

/** Forma de un registro de interacción en el JSON curado. */
interface CuratedInteraction {
  /** Nombre genérico en inglés del primer fármaco. */
  a: string;
  /** Nombre genérico en inglés del segundo fármaco. */
  b: string;
  severity: StorableSeverity;
  /** Efecto clínico (texto en español). */
  clinical_effect: string;
  /** Manejo recomendado (texto en español). */
  management: string;
}

/** Estructura del archivo `interactions.curated.json`. */
interface CuratedFile {
  _nota: string;
  _version: string;
  interactions: CuratedInteraction[];
}

/**
 * Forma mínima de un registro del seed JSON usada para construir el mapa EN→id.
 * (El seed es un superset del modelo Drug; aquí solo nos interesan estos campos.)
 */
interface SeedNameRecord {
  id: string;
  generic_name: string;
  source_name_en: string;
}

const prisma = new PrismaClient();

/**
 * Comprueba si un valor de severidad del JSON es persistible en la tabla.
 *
 * @param value severidad cruda leída del JSON curado
 * @returns true si es una severidad almacenable (mild/moderate/severe/contraindicated)
 */
function isStorableSeverity(value: string): value is StorableSeverity {
  return (STORABLE_SEVERITIES as readonly string[]).includes(value);
}

/**
 * Construye un mapa de nombre genérico en inglés (lowercase) → `id` del fármaco
 * a partir del seed JSON. El `id` del seed es el mismo que `load-seed.ts`
 * persiste como PK de la tabla `drugs`.
 *
 * Si dos registros del seed comparten `source_name_en` (p. ej. valproic acid),
 * gana el primero; no afecta a la resolución de interacciones porque apuntan al
 * mismo principio activo.
 *
 * @returns mapa lowercase(EN) → id
 */
function buildEnglishNameIndex(): Map<string, string> {
  const seedUrl = new URL("../data/drugs.seed.json", import.meta.url);
  const records = JSON.parse(readFileSync(seedUrl, "utf-8")) as SeedNameRecord[];

  const index = new Map<string, string>();
  for (const r of records) {
    const key = r.source_name_en.trim().toLowerCase();
    if (key.length > 0 && !index.has(key)) {
      index.set(key, r.id);
    }
  }
  return index;
}

/**
 * Resuelve el `id` de un fármaco a partir de su nombre genérico en inglés.
 *
 * Estrategia: 1) busca en el índice EN→id del seed; 2) como fallback, hace una
 * coincidencia case-insensitive contra `drugs.generic_name` (por si el nombre
 * curado fuese ya el español). En ambos casos valida que el id exista realmente
 * en la tabla `drugs` antes de devolverlo (consistencia seed↔DB).
 *
 * @param name nombre genérico del fármaco (en inglés)
 * @param englishIndex índice EN→id precomputado desde el seed
 * @returns el id del fármaco o `null` si no está cargado en la DB
 */
async function resolveDrugId(
  name: string,
  englishIndex: Map<string, string>,
): Promise<string | null> {
  const term = name.trim();
  if (term.length === 0) {
    return null;
  }

  // 1) Mapa EN→id del seed.
  const seedId = englishIndex.get(term.toLowerCase());
  if (seedId !== undefined) {
    const exists = await prisma.drug.findUnique({
      where: { id: seedId },
      select: { id: true },
    });
    if (exists !== null) {
      return exists.id;
    }
  }

  // 2) Fallback: coincidencia exacta case-insensitive contra generic_name (ES).
  const byGeneric = await prisma.drug.findFirst({
    where: { generic_name: { equals: term, mode: "insensitive" } },
    select: { id: true },
  });

  return byGeneric?.id ?? null;
}

/** Estadísticas acumuladas del proceso de carga. */
interface LoadStats {
  upserted: number;
  skippedMissingDrug: number;
  skippedInvalidSeverity: number;
  skippedSelfPair: number;
}

/**
 * Lee el JSON curado, resuelve cada par contra la tabla `drugs` y hace upsert
 * idempotente de las interacciones cuyos dos fármacos existen.
 */
async function main(): Promise<void> {
  const fileUrl = new URL("../data/interactions.curated.json", import.meta.url);
  const file = JSON.parse(readFileSync(fileUrl, "utf-8")) as CuratedFile;
  const interactions = file.interactions;

  console.log(
    `MEDEX · cargando ${interactions.length} interacciones curadas (set v${file._version})…`,
  );

  // Índice EN→id construido desde el seed (la DB no guarda source_name_en).
  const englishIndex = buildEnglishNameIndex();

  const stats: LoadStats = {
    upserted: 0,
    skippedMissingDrug: 0,
    skippedInvalidSeverity: 0,
    skippedSelfPair: 0,
  };

  // Fármacos que no se pudieron resolver (para reportar al final).
  const unresolved = new Set<string>();

  for (const item of interactions) {
    if (!isStorableSeverity(item.severity)) {
      console.warn(
        `  ⚠ severidad inválida "${item.severity}" en ${item.a} + ${item.b} → omitida`,
      );
      stats.skippedInvalidSeverity += 1;
      continue;
    }

    const [idA, idB] = await Promise.all([
      resolveDrugId(item.a, englishIndex),
      resolveDrugId(item.b, englishIndex),
    ]);

    if (idA === null || idB === null) {
      if (idA === null) {
        unresolved.add(item.a);
      }
      if (idB === null) {
        unresolved.add(item.b);
      }
      stats.skippedMissingDrug += 1;
      continue;
    }

    // Un fármaco no interacciona consigo mismo (defensa ante datos duplicados).
    if (idA === idB) {
      stats.skippedSelfPair += 1;
      continue;
    }

    // Normaliza el orden del par (id menor primero) para idempotencia y para
    // evitar duplicados invertidos bajo la clave única (drug_a_id, drug_b_id).
    const [drugAId, drugBId] = idA < idB ? [idA, idB] : [idB, idA];

    const data = {
      drug_a_id: drugAId,
      drug_b_id: drugBId,
      severity: item.severity,
      mechanism: null,
      clinical_effect: item.clinical_effect,
      management: item.management,
      evidence_source: "manual",
    } as const;

    await prisma.drugInteraction.upsert({
      where: { drug_a_id_drug_b_id: { drug_a_id: drugAId, drug_b_id: drugBId } },
      create: data,
      update: {
        severity: data.severity,
        mechanism: data.mechanism,
        clinical_effect: data.clinical_effect,
        management: data.management,
        evidence_source: data.evidence_source,
      },
    });

    stats.upserted += 1;
  }

  const total = await prisma.drugInteraction.count();

  console.log("✓ Carga de interacciones completada:");
  console.log(`  · upsert: ${stats.upserted}`);
  console.log(`  · omitidas (fármaco no encontrado): ${stats.skippedMissingDrug}`);
  console.log(`  · omitidas (severidad inválida): ${stats.skippedInvalidSeverity}`);
  console.log(`  · omitidas (par consigo mismo): ${stats.skippedSelfPair}`);
  console.log(`  · total en tabla "drug_interactions": ${total}`);

  if (unresolved.size > 0) {
    console.log(
      `  ℹ fármacos no encontrados en la DB (${unresolved.size}): ${[...unresolved]
        .sort()
        .join(", ")}`,
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error("Error cargando las interacciones curadas:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
