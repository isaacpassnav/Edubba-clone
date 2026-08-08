/**
 * enrich-psychotropics.ts
 *
 * Puebla el PERFIL PSIQUIÁTRICO (onset_of_action, half_life,
 * discontinuation_syndrome, dose_equivalence, monitoring) de los psicofármacos
 * de alto rendimiento, a partir del dataset curado en
 * `data/psychotropic-profiles.ts`.
 *
 * MATCHING:
 *   Por `generic_name` NORMALIZADO (lowercase, sin acentos, espacios colapsados).
 *   Solo actúa sobre fármacos con `psychotropic_class != null` (ya tagueados por
 *   tag-psychotropics.ts); si un nombre del dataset no existe en la DB o no está
 *   tagueado, se reporta como "no encontrado" sin abortar.
 *
 * IDEMPOTENCIA:
 *   1. Resetea los 5 campos a null SOLO en los psicofármacos tagueados.
 *   2. Asigna el perfil a los que matchean el dataset.
 *   Re-ejecutable N veces sin inconsistencias.
 *
 * Uso (desde packages/db, con DATABASE_URL en .env):
 *   NODE_OPTIONS=--use-system-ca tsx scripts/enrich-psychotropics.ts
 */

import { PrismaClient } from "@prisma/client";
import {
  PSYCHOTROPIC_PROFILES,
  type PsychotropicProfile,
} from "../data/psychotropic-profiles.js";

// Carga packages/db/.env para que Prisma lea DATABASE_URL
process.loadEnvFile(new URL("../.env", import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// Tipos internos
// ─────────────────────────────────────────────────────────────────────────────

/** Fila mínima leída desde la DB. */
interface DrugRow {
  id: string;
  generic_name: string;
  psychotropic_class: string | null;
}

/** Resultado de matcheo de un fármaco con su perfil curado. */
interface MatchedDrug {
  id: string;
  generic_name: string;
  profile: PsychotropicProfile;
}

// ─────────────────────────────────────────────────────────────────────────────
// Normalización de nombres (idéntica a tag-psychotropics.ts para consistencia)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Elimina acentos y diacríticos de un string.
 * @param str cadena de entrada
 * @returns cadena sin diacríticos
 */
function removeDiacritics(str: string): string {
  return str.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Normaliza un nombre genérico para comparación: lowercase, sin acentos/ñ,
 * trim y espacios colapsados. Debe coincidir con las claves de
 * PSYCHOTROPIC_PROFILES.
 *
 * @param name nombre genérico tal como está en la DB
 * @returns nombre normalizado
 */
function normalizeName(name: string): string {
  return removeDiacritics(name).toLowerCase().trim().replace(/\s+/g, " ");
}

// ─────────────────────────────────────────────────────────────────────────────
// Script principal
// ─────────────────────────────────────────────────────────────────────────────

const prisma = new PrismaClient();

/**
 * Punto de entrada principal.
 *
 * Flujo:
 *   1. Lee los psicofármacos tagueados (psychotropic_class != null).
 *   2. Matchea cada uno con el dataset curado por nombre normalizado.
 *   3. Resetea los 5 campos en los tagueados (idempotencia).
 *   4. Persiste el perfil de los matcheados (un update por fármaco).
 *   5. Reporta cobertura y claves del dataset sin correspondencia en la DB.
 */
async function main(): Promise<void> {
  console.log("\nMEDEX · Enriquecer Psicofármacos (perfil psiquiátrico)");
  console.log("─────────────────────────────────────────────────────────");

  // ── 1. Leer psicofármacos tagueados ──────────────────────────────────────
  const drugs: DrugRow[] = await prisma.drug.findMany({
    where: { psychotropic_class: { not: null } },
    select: { id: true, generic_name: true, psychotropic_class: true },
    orderBy: { generic_name: "asc" },
  });
  console.log(`Psicofármacos tagueados en DB: ${drugs.length}`);
  console.log(`Perfiles curados en dataset:   ${Object.keys(PSYCHOTROPIC_PROFILES).length}`);

  // ── 2. Matchear por nombre normalizado ───────────────────────────────────
  const matched: MatchedDrug[] = [];
  const usedKeys = new Set<string>();
  for (const drug of drugs) {
    const key = normalizeName(drug.generic_name);
    const profile = PSYCHOTROPIC_PROFILES[key];
    if (profile !== undefined) {
      matched.push({ id: drug.id, generic_name: drug.generic_name, profile });
      usedKeys.add(key);
    }
  }
  console.log(`Matcheados (se enriquecerán):  ${matched.length}`);

  // ── 3. Reset de los 5 campos en los tagueados (idempotencia) ─────────────
  console.log("Reseteando perfil psiquiátrico en psicofármacos tagueados...");
  await prisma.drug.updateMany({
    where: { psychotropic_class: { not: null } },
    data: {
      onset_of_action: null,
      half_life: null,
      discontinuation_syndrome: null,
      dose_equivalence: null,
      monitoring: null,
    },
  });

  // ── 4. Persistir perfiles matcheados ─────────────────────────────────────
  let updated = 0;
  for (const m of matched) {
    await prisma.drug.update({
      where: { id: m.id },
      data: {
        onset_of_action: m.profile.onset_of_action,
        half_life: m.profile.half_life,
        discontinuation_syndrome: m.profile.discontinuation_syndrome,
        dose_equivalence: m.profile.dose_equivalence,
        monitoring: m.profile.monitoring,
      },
    });
    updated += 1;
    console.log(`  ✓ ${m.generic_name}`);
  }

  // ── 5. Reporte: claves del dataset sin correspondencia en la DB ──────────
  const orphanKeys = Object.keys(PSYCHOTROPIC_PROFILES).filter(
    (k) => !usedKeys.has(k),
  );

  console.log("\n════════════════════════════════════════════════════════");
  console.log("Resultado");
  console.log("════════════════════════════════════════════════════════");
  console.log(`Enriquecidos en DB:            ${updated}`);
  console.log(
    `Cobertura: ${updated}/${drugs.length} psicofármacos tagueados (` +
      `${((updated / Math.max(drugs.length, 1)) * 100).toFixed(0)}%).`,
  );
  if (orphanKeys.length > 0) {
    console.warn(
      `\nADVERTENCIA: ${orphanKeys.length} clave(s) del dataset NO matchearon ` +
        `ningún fármaco tagueado (revisar nombre o tag):`,
    );
    for (const k of orphanKeys) console.warn(`  - "${k}"`);
  }
  console.log("════════════════════════════════════════════════════════\n");
}

main()
  .catch((error: unknown) => {
    console.error("Error en enrich-psychotropics:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
