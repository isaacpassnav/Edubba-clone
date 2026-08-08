/**
 * tag-psychotropics.ts
 *
 * Clasifica los psicofármacos ya presentes en la DB asignando `psychotropic_class`
 * según su código ATC (4.º nivel / 5 chars) y, como fallback, por nombre genérico
 * normalizado para estabilizadores del ánimo (antiepilépticos usados en psiquiatría).
 *
 * ESTRATEGIA DE CLASIFICACIÓN (en orden de prioridad):
 *   1. ATC empieza con "N05AN" → "Estabilizador del ánimo" (litio; va antes de N05A).
 *   2. ATC empieza con "N06A"  → "Antidepresivo".
 *   3. ATC empieza con "N05A"  → "Antipsicótico".
 *   4. ATC empieza con "N05B"  → "Ansiolítico".
 *   5. ATC empieza con "N05C"  → "Hipnótico/Sedante".
 *   6. ATC empieza con "N06B"  → "Psicoestimulante".
 *   7. Nombre genérico normalizado contiene alguno de los términos de la lista
 *      MOOD_STABILIZER_NAMES → "Estabilizador del ánimo" (carbamazepina, lamotrigina,
 *      valproato/valproic/divalproato, oxcarbazepina, y litio como cobertura extra).
 *   8. Sin match → `psychotropic_class = null`.
 *
 * IDEMPOTENCIA:
 *   - Paso 1: resetea psychotropic_class = null en TODOS los fármacos.
 *   - Paso 2: asigna la clase solo a los matcheados.
 *   El script puede ejecutarse N veces sin inconsistencias.
 *
 * Uso:
 *   NODE_OPTIONS=--use-system-ca tsx scripts/tag-psychotropics.ts
 *   (desde packages/db con DATABASE_URL en .env)
 */

import { PrismaClient } from "@prisma/client";

// Carga packages/db/.env para que Prisma lea DATABASE_URL
process.loadEnvFile(new URL("../.env", import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// Tipos internos del script
// ─────────────────────────────────────────────────────────────────────────────

/** Clase psiquiátrica asignada a un fármaco. */
type PsychotropicClass =
  | "Antidepresivo"
  | "Antipsicótico"
  | "Ansiolítico"
  | "Hipnótico/Sedante"
  | "Psicoestimulante"
  | "Estabilizador del ánimo";

/** Fila mínima leída desde la DB para clasificación. */
interface DrugRow {
  id: string;
  med_drug_id: string;
  generic_name: string;
  atc_code: string | null;
}

/** Resultado de clasificación para un fármaco. */
interface ClassifiedDrug {
  id: string;
  med_drug_id: string;
  generic_name: string;
  atc_code: string | null;
  psychotropic_class: PsychotropicClass;
  /** Método que originó la clasificación (para logging de auditoría). */
  method: "atc" | "name";
}

// ─────────────────────────────────────────────────────────────────────────────
// Reglas ATC (4.º nivel, prefijos de 5 caracteres)
// El orden importa: N05AN (litio) debe ir ANTES que N05A (antipsicóticos).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reglas de clasificación por prefijo ATC.
 * Primera entrada que haga match gana — el orden es la prioridad.
 */
const ATC_RULES: ReadonlyArray<{ prefix: string; psychotropic_class: PsychotropicClass }> = [
  // Litio: N05AN01 (carbonato de litio). DEBE preceder a N05A (antipsicóticos)
  // porque N05AN es un sub-grupo de N05A pero la clase clínica es distinta.
  { prefix: "N05AN", psychotropic_class: "Estabilizador del ánimo" },

  // Antidepresivos: ISRS (N06AB), IRSN (N06AX), tricíclicos (N06AA), IMAO (N06AF), etc.
  { prefix: "N06A", psychotropic_class: "Antidepresivo" },

  // Antipsicóticos (atípicos y típicos): N05AA, N05AB, N05AC, N05AD, N05AE, N05AF,
  // N05AG, N05AH, N05AL, N05AX. Excluye N05AN (litio, ya capturado arriba).
  { prefix: "N05A", psychotropic_class: "Antipsicótico" },

  // Ansiolíticos: benzodiacepinas (N05BA), azapironas como buspirona (N05BE), etc.
  { prefix: "N05B", psychotropic_class: "Ansiolítico" },

  // Hipnóticos/sedantes: benzodiacepinas de acción prolongada (N05CD),
  // Z-drugs (zolpidem N05CF), barbitúricos (N05CA), etc.
  { prefix: "N05C", psychotropic_class: "Hipnótico/Sedante" },

  // Psicoestimulantes: metilfenidato, anfetaminas, cafeína, modafinilo, etc.
  { prefix: "N06B", psychotropic_class: "Psicoestimulante" },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Reglas por nombre genérico — estabilizadores del ánimo adicionales
// (antiepilépticos con uso establecido en psiquiatría que NO tienen ATC N05AN)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Términos de búsqueda (lowercase, sin acentos) para detectar estabilizadores
 * del ánimo por nombre genérico normalizado.
 * Se usan como `contains` sobre el nombre normalizado, lo que permite detectar
 * "ácido valproico", "valproato sódico", "divalproato de sodio", etc.
 */
const MOOD_STABILIZER_NAME_FRAGMENTS: readonly string[] = [
  "litio",          // "Litio", "Carbonato de Litio" — cobertura extra por nombre
  "valproic",       // "Ácido Valproico" → normalizado "valproic"
  "valproato",      // "Valproato Sódico"
  "divalproato",    // "Divalproato de Sodio" (divalproex)
  "carbamazepina",  // "Carbamazepina"
  "lamotrigina",    // "Lamotrigina"
  "oxcarbazepina",  // "Oxcarbazepina"
];

// ─────────────────────────────────────────────────────────────────────────────
// Normalización de texto
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Elimina acentos y diacríticos de un string.
 * Necesario para comparar nombres farmacológicos en español que usan ñ,
 * tildes (á, é, í, ó, ú) con términos normalizados sin acentos.
 *
 * @param str - cadena de entrada
 * @returns cadena sin diacríticos
 */
function removeDiacritics(str: string): string {
  return str.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Normaliza un nombre genérico para comparación:
 * convierte a lowercase, elimina acentos/ñ, hace trim y colapsa espacios múltiples.
 * No elimina guiones (pueden formar parte del INN: "5-fluorouracilo").
 *
 * @param name - nombre genérico tal como está en la DB
 * @returns nombre normalizado listo para comparación
 */
function normalizeName(name: string): string {
  return removeDiacritics(name).toLowerCase().trim().replace(/\s+/g, " ");
}

// ─────────────────────────────────────────────────────────────────────────────
// Lógica de clasificación
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Intenta clasificar un fármaco por su código ATC aplicando las reglas en orden.
 * La primera regla cuyo prefijo haga match gana.
 *
 * @param atcCode - código ATC del fármaco (puede ser null)
 * @returns la clase psiquiátrica si hay match, null si no
 */
function classifyByAtc(atcCode: string | null): PsychotropicClass | null {
  if (atcCode === null || atcCode.trim().length === 0) {
    return null;
  }
  const upper = atcCode.trim().toUpperCase();
  for (const rule of ATC_RULES) {
    if (upper.startsWith(rule.prefix)) {
      return rule.psychotropic_class;
    }
  }
  return null;
}

/**
 * Intenta clasificar un fármaco como estabilizador del ánimo por nombre genérico
 * normalizado (fragmentos de texto).
 *
 * Se usa como fallback cuando el código ATC no está disponible o no cae en los
 * rangos N05A/N06A, principalmente para antiepilépticos usados en psiquiatría
 * cuyo ATC es N03A (antiepilépticos) no N05/N06.
 *
 * @param genericName - nombre genérico del fármaco
 * @returns "Estabilizador del ánimo" si hay match, null si no
 */
function classifyByName(genericName: string): PsychotropicClass | null {
  const norm = normalizeName(genericName);
  for (const fragment of MOOD_STABILIZER_NAME_FRAGMENTS) {
    if (norm.includes(fragment)) {
      return "Estabilizador del ánimo";
    }
  }
  return null;
}

/**
 * Clasifica un fármaco combinando las reglas ATC y por nombre.
 * Orden de prioridad: ATC primero; nombre como fallback para estabilizadores.
 *
 * @param drug - fila mínima del fármaco desde la DB
 * @returns el resultado de clasificación, o null si no es un psicofármaco
 */
function classify(drug: DrugRow): ClassifiedDrug | null {
  // 1. Intentar por ATC (más confiable)
  const byAtc = classifyByAtc(drug.atc_code);
  if (byAtc !== null) {
    return { ...drug, psychotropic_class: byAtc, method: "atc" };
  }

  // 2. Fallback por nombre (solo para estabilizadores del ánimo)
  const byName = classifyByName(drug.generic_name);
  if (byName !== null) {
    return { ...drug, psychotropic_class: byName, method: "name" };
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reporte de resultados
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Imprime en consola el resumen por clase y ejemplos representativos.
 *
 * @param classified - lista de fármacos clasificados
 * @param totalDrugs - total de fármacos en la DB (para calcular cobertura)
 */
function printReport(classified: ClassifiedDrug[], totalDrugs: number): void {
  // Agrupa por clase para el conteo
  const byClass = new Map<PsychotropicClass, ClassifiedDrug[]>();
  for (const drug of classified) {
    const existing = byClass.get(drug.psychotropic_class) ?? [];
    existing.push(drug);
    byClass.set(drug.psychotropic_class, existing);
  }

  console.log("\n════════════════════════════════════════════════════════");
  console.log("MEDEX · Tag Psicofármacos — Resultado Final");
  console.log("════════════════════════════════════════════════════════");
  console.log(`Total fármacos en DB:          ${totalDrugs}`);
  console.log(`Psicofármacos clasificados:    ${classified.length}`);
  console.log(`Sin clasificación (null):      ${totalDrugs - classified.length}`);
  console.log("────────────────────────────────────────────────────────");
  console.log("Conteo por clase:");

  // Orden canónico de presentación
  const ORDER: PsychotropicClass[] = [
    "Antidepresivo",
    "Antipsicótico",
    "Ansiolítico",
    "Hipnótico/Sedante",
    "Psicoestimulante",
    "Estabilizador del ánimo",
  ];

  for (const cls of ORDER) {
    const items = byClass.get(cls) ?? [];
    const byAtc = items.filter((d) => d.method === "atc").length;
    const byName = items.filter((d) => d.method === "name").length;
    console.log(
      `  ${cls.padEnd(26)} ${String(items.length).padStart(3)} fármacos` +
        `  (ATC: ${byAtc}, nombre: ${byName})`,
    );
    // Hasta 4 ejemplos representativos por clase
    const examples = items.slice(0, 4).map((d) => d.generic_name);
    if (examples.length > 0) {
      console.log(`      Ejemplos: ${examples.join(", ")}`);
    }
  }

  console.log("════════════════════════════════════════════════════════\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// Script principal
// ─────────────────────────────────────────────────────────────────────────────

const prisma = new PrismaClient();

/**
 * Punto de entrada principal del script.
 *
 * Flujo:
 *   1. Lee todos los fármacos (id, med_drug_id, generic_name, atc_code).
 *   2. Clasifica cada uno usando ATC y, en fallback, nombre genérico.
 *   3. Resetea psychotropic_class = null en TODOS (idempotencia).
 *   4. Asigna la clase a los fármacos clasificados usando updateMany por clase
 *      (agrupa los ids para minimizar el número de queries).
 *   5. Imprime el reporte de conteo y ejemplos.
 */
async function main(): Promise<void> {
  console.log("\nMEDEX · Tag Psicofármacos");
  console.log("─────────────────────────────────────────────────────────");

  // ── 1. Leer todos los fármacos ──────────────────────────────────────────
  console.log("Leyendo fármacos de la DB...");
  const drugs: DrugRow[] = await prisma.drug.findMany({
    select: {
      id: true,
      med_drug_id: true,
      generic_name: true,
      atc_code: true,
    },
    orderBy: { generic_name: "asc" },
  });
  const totalDrugs = drugs.length;
  console.log(`Total fármacos leídos: ${totalDrugs}`);

  // ── 2. Clasificar ───────────────────────────────────────────────────────
  console.log("Clasificando psicofármacos...");
  const classified: ClassifiedDrug[] = [];
  for (const drug of drugs) {
    const result = classify(drug);
    if (result !== null) {
      classified.push(result);
    }
  }
  console.log(`Psicofármacos identificados: ${classified.length}`);

  // ── 3. Reset completo (garantiza idempotencia) ──────────────────────────
  console.log("Reseteando psychotropic_class = null en todos los fármacos...");
  await prisma.drug.updateMany({
    data: { psychotropic_class: null },
  });

  // ── 4. Asignar clasificaciones en batch (una query por clase) ───────────
  // Agrupar por clase para minimizar queries: una sola updateMany por clase
  // en lugar de N updates individuales.
  const byClass = new Map<PsychotropicClass, string[]>();
  for (const drug of classified) {
    const ids = byClass.get(drug.psychotropic_class) ?? [];
    ids.push(drug.id);
    byClass.set(drug.psychotropic_class, ids);
  }

  let updated = 0;
  for (const [cls, ids] of byClass.entries()) {
    const result = await prisma.drug.updateMany({
      where: { id: { in: ids } },
      data: { psychotropic_class: cls },
    });
    updated += result.count;
    console.log(`  "${cls}": ${result.count} fármacos actualizados`);
  }

  console.log(`\nTotal actualizados en DB: ${updated}`);

  // ── 5. Verificación post-update ─────────────────────────────────────────
  const countTagged = await prisma.drug.count({
    where: { psychotropic_class: { not: null } },
  });
  if (countTagged !== classified.length) {
    console.warn(
      `ADVERTENCIA: Se clasificaron ${classified.length} en memoria pero ` +
        `la DB muestra ${countTagged} con psychotropic_class != null.`,
    );
  }

  // ── 6. Reporte final ────────────────────────────────────────────────────
  printReport(classified, totalDrugs);
}

main()
  .catch((error: unknown) => {
    console.error("Error en tag-psychotropics:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
