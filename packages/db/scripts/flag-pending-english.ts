/**
 * flag-pending-english.ts
 *
 * Detecta fármacos cuya ficha está en inglés y los marca como `review_status = 'pending'`
 * en la tabla `drugs`, usando una heurística léxica de marcadores EN vs ES.
 *
 * HEURÍSTICA (EN/ES):
 *   Se evalúan los campos de texto libre: mechanism, indications[], contraindications[],
 *   posology e interactions_text. Se cuentan marcadores típicos del inglés
 *   (palabras funcionales, conectores médicos en EN) y del español. Si el ratio
 *   de marcadores EN supera el umbral (ENGLISH_THRESHOLD), se considera inglés.
 *
 * IDEMPOTENCIA:
 *   - Solo actúa sobre fármacos con review_status = 'published' (no toca pending/rejected).
 *   - Re-ejecutar no duplica cambios ni produce efectos secundarios.
 *   - No toca `drug_reviews` (eso lo hace import-review-batch.ts).
 *
 * Uso (desde packages/db, con DATABASE_URL en .env):
 *   NODE_OPTIONS=--use-system-ca tsx scripts/flag-pending-english.ts
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient } from "@prisma/client";

/** Umbral de ratio marcadores EN / (EN + ES) para clasificar como inglés. */
const ENGLISH_THRESHOLD = 0.55;

/**
 * Marcadores léxicos de texto en inglés.
 * Palabras funcionales y términos médicos frecuentes en documentación EN.
 */
const ENGLISH_MARKERS: readonly RegExp[] = [
  /\bthe\b/i,
  /\band\b/i,
  /\bor\b/i,
  /\bof\b/i,
  /\bwith\b/i,
  /\bin\b/i,
  /\bfor\b/i,
  /\bto\b/i,
  /\bis\b/i,
  /\bare\b/i,
  /\bhas\b/i,
  /\bhave\b/i,
  /\bmay\b/i,
  /\bshould\b/i,
  /\bshould not\b/i,
  /\bpatients\b/i,
  /\btreatment\b/i,
  /\bdosage\b/i,
  /\btherapy\b/i,
  /\badministration\b/i,
  /\bindicated\b/i,
  /\bcontraindicated\b/i,
  /\binteraction\b/i,
  /\bnot recommended\b/i,
  /\bside effects\b/i,
  /\badverse effects\b/i,
];

/**
 * Marcadores léxicos de texto en español.
 * Palabras funcionales y términos médicos frecuentes en documentación ES.
 */
const SPANISH_MARKERS: readonly RegExp[] = [
  /\bel\b/i,
  /\bla\b/i,
  /\blos\b/i,
  /\blas\b/i,
  /\bde\b/i,
  /\bdel\b/i,
  /\ben\b/i,
  /\bcon\b/i,
  /\bpara\b/i,
  /\bpor\b/i,
  /\bno\b/i,
  /\bse\b/i,
  /\bes\b/i,
  /\bson\b/i,
  /\buna?\b/i,
  /\btratamiento\b/i,
  /\bdosificación\b/i,
  /\badministración\b/i,
  /\bindicado\b/i,
  /\bcontraindicado\b/i,
  /\binteracción\b/i,
  /\bpacientes\b/i,
  /\bno se recomienda\b/i,
  /\befectos adversos\b/i,
  /\bposología\b/i,
];

/**
 * Extrae el texto a analizar de los campos de un fármaco.
 *
 * Combina mechanism, indications, contraindications, posology e interactions_text.
 * Los arrays se unen con espacio para tratarlos como bloque de texto unificado.
 *
 * @param drug fila de fármaco con los campos de texto
 * @returns cadena de texto combinada (puede ser vacía)
 */
function extractText(drug: {
  mechanism: string | null;
  indications: string[];
  contraindications: string[];
  posology: string | null;
  interactions_text: string | null;
}): string {
  const parts: string[] = [];
  if (drug.mechanism) parts.push(drug.mechanism);
  if (drug.indications.length > 0) parts.push(drug.indications.join(" "));
  if (drug.contraindications.length > 0) parts.push(drug.contraindications.join(" "));
  if (drug.posology) parts.push(drug.posology);
  if (drug.interactions_text) parts.push(drug.interactions_text);
  return parts.join(" ");
}

/**
 * Cuenta cuántos marcadores de una lista aparecen en el texto.
 *
 * @param text texto a analizar
 * @param markers lista de expresiones regulares a buscar
 * @returns número de marcadores que hacen match (al menos una vez cada uno)
 */
function countMarkers(text: string, markers: readonly RegExp[]): number {
  return markers.filter((m) => m.test(text)).length;
}

/**
 * Determina si un texto está predominantemente en inglés.
 *
 * @param text texto a analizar
 * @returns true si el ratio de marcadores EN supera ENGLISH_THRESHOLD
 */
function isEnglish(text: string): boolean {
  if (text.trim().length < 50) {
    // Texto muy corto: no hay suficiente evidencia → no marcar.
    return false;
  }
  const enCount = countMarkers(text, ENGLISH_MARKERS);
  const esCount = countMarkers(text, SPANISH_MARKERS);
  const total = enCount + esCount;
  if (total === 0) return false;
  return enCount / total > ENGLISH_THRESHOLD;
}

/**
 * Script principal: detecta fármacos en inglés y los marca como pending.
 */
async function main(): Promise<void> {
  const prisma = new PrismaClient();

  try {
    console.log("[flag-pending-english] Iniciando análisis de fichas...");

    // Solo evaluamos los fármacos actualmente publicados.
    // Los pending/rejected ya están fuera del catálogo público y no se retocan.
    const drugs = await prisma.drug.findMany({
      where: { review_status: "published" },
      select: {
        id: true,
        generic_name: true,
        mechanism: true,
        indications: true,
        contraindications: true,
        posology: true,
        interactions_text: true,
      },
    });

    console.log(`[flag-pending-english] Fármacos published a evaluar: ${drugs.length}`);

    const toFlag: string[] = [];

    for (const drug of drugs) {
      const text = extractText(drug);
      if (isEnglish(text)) {
        toFlag.push(drug.id);
        console.log(`  [EN detectado] ${drug.generic_name} (${drug.id})`);
      }
    }

    if (toFlag.length === 0) {
      console.log("[flag-pending-english] No se detectaron fármacos en inglés.");
      return;
    }

    // Marcar como pending en lote.
    const result = await prisma.drug.updateMany({
      where: { id: { in: toFlag } },
      data: { review_status: "pending" },
    });

    console.log(
      `[flag-pending-english] Marcados como pending: ${result.count} de ${toFlag.length} detectados.`,
    );
    console.log("[flag-pending-english] Completado.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("[flag-pending-english] Error fatal:", err);
  process.exit(1);
});
