/**
 * import-review-batch.ts
 *
 * Importa un lote de fichas médicas curadas al sistema de revisión de MEDEX.
 * Lee un archivo JSON con fichas ya traducidas/curadas y hace UPSERT en la tabla
 * `drug_reviews` con status = 'pending'.
 *
 * FORMATO DEL JSON DE ENTRADA:
 *   Array de objetos con la siguiente forma:
 *   {
 *     "id": "<drug.id>",
 *     "generic_name": "<nombre_genérico>",  // solo para el reporte; no se persiste aquí
 *     "psychotropic_class": "<clase|null>",  // solo para el reporte
 *     "source_en": { ...DrugFichaContent en inglés },
 *     "curated_es": { ...DrugFichaContent curado en español },
 *     "review": {
 *       "flags": ["alerta 1", "alerta 2"]  // alertas del bot médico
 *     }
 *   }
 *
 * UPSERT SEMÁNTICA:
 *   - Si NO existe una fila para drug_id → INSERT con status = 'pending'.
 *   - Si YA existe → UPDATE de source_en, proposed, reviewer_flags. NO toca
 *     suggestion ni reviewer_action/note (preserva el trabajo previo del revisor).
 *     Status queda en 'pending' si ya era pending.
 *
 * IDEMPOTENTE:
 *   Re-ejecutar con el mismo archivo es seguro; actualiza los datos sin duplicar.
 *
 * Variables de entorno:
 *   DATABASE_URL → requerida (Prisma).
 *
 * Uso:
 *   NODE_OPTIONS=--use-system-ca tsx scripts/import-review-batch.ts \
 *     --file revision-medica-tanda1.json
 *
 *   Si --file no se especifica, usa packages/db/revision-medica-tanda1.json.
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import type { DrugFichaContent } from "@medex/types";

// ── Tipos del JSON de entrada ─────────────────────────────────────────────────

/**
 * Estructura de cada item en el JSON de entrada del lote de revisión.
 */
interface ReviewBatchItem {
  /** UUID del fármaco en la tabla `drugs` (PK). */
  id: string;
  /** Nombre genérico (solo para reporte; no se persiste en drug_reviews). */
  generic_name: string;
  /** Clase psiquiátrica o null (solo para reporte). */
  psychotropic_class: string | null;
  /** Ficha fuente en inglés (FDA/OpenFDA). */
  source_en: DrugFichaContent;
  /** Ficha curada en español (resultado de la traducción + revisión IA). */
  curated_es: DrugFichaContent;
  /** Metadata de revisión del bot médico. */
  review: {
    /** Alertas del bot: mismatch, datos no verificados, omisiones, etc. */
    flags: string[];
  };
}

// ── Validación básica de items ────────────────────────────────────────────────

/**
 * Valida que un item del batch tiene los campos mínimos requeridos.
 * Evita insertar filas con ids nulos o contenido vacío que romperían constraints.
 *
 * @param item item a validar (tipo unknown para la lectura desde JSON)
 * @param index índice en el array para mensajes de error
 * @returns el item tipado como ReviewBatchItem
 * @throws Error si el item no cumple los requisitos mínimos
 */
function validateItem(item: unknown, index: number): ReviewBatchItem {
  if (typeof item !== "object" || item === null) {
    throw new Error(`Item [${index}]: no es un objeto.`);
  }
  const obj = item as Record<string, unknown>;

  if (typeof obj["id"] !== "string" || obj["id"].trim().length === 0) {
    throw new Error(`Item [${index}]: campo 'id' requerido (string no vacío).`);
  }
  if (typeof obj["generic_name"] !== "string") {
    throw new Error(`Item [${index}]: campo 'generic_name' requerido.`);
  }
  if (typeof obj["source_en"] !== "object" || obj["source_en"] === null) {
    throw new Error(`Item [${index}] (${String(obj["generic_name"])}): 'source_en' requerido.`);
  }
  if (typeof obj["curated_es"] !== "object" || obj["curated_es"] === null) {
    throw new Error(`Item [${index}] (${String(obj["generic_name"])}): 'curated_es' requerido.`);
  }
  if (typeof obj["review"] !== "object" || obj["review"] === null) {
    throw new Error(`Item [${index}] (${String(obj["generic_name"])}): 'review' requerido.`);
  }

  const review = obj["review"] as Record<string, unknown>;
  if (!Array.isArray(review["flags"])) {
    throw new Error(`Item [${index}] (${String(obj["generic_name"])}): 'review.flags' debe ser un array.`);
  }

  return obj as unknown as ReviewBatchItem;
}

/**
 * Lee y parsea el archivo de batch JSON.
 *
 * @param filePath ruta absoluta al archivo JSON
 * @returns array de items validados
 * @throws Error si el archivo no existe, no es JSON válido o el contenido no es un array
 */
function readBatchFile(filePath: string): ReviewBatchItem[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Archivo de batch no encontrado: ${filePath}`);
  }

  const raw = fs.readFileSync(filePath, "utf-8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (err) {
    throw new Error(`No se pudo parsear el JSON: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error("El archivo JSON debe ser un array de objetos.");
  }

  return parsed.map((item, i) => validateItem(item, i));
}

/**
 * Resuelve la ruta del archivo de batch desde los argumentos CLI o el default.
 *
 * @returns ruta absoluta al archivo de batch
 */
function resolveBatchFilePath(): string {
  const fileArgIndex = process.argv.indexOf("--file");
  if (fileArgIndex !== -1 && fileArgIndex + 1 < process.argv.length) {
    const arg = process.argv[fileArgIndex + 1];
    if (arg !== undefined && arg.trim().length > 0) {
      return path.resolve(arg);
    }
  }
  // Default: busca en el directorio de packages/db.
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "revision-medica-tanda1.json");
}

/**
 * Script principal: UPSERT de fichas en drug_reviews.
 */
async function main(): Promise<void> {
  const filePath = resolveBatchFilePath();
  console.log(`[import-review-batch] Leyendo batch desde: ${filePath}`);

  const items = readBatchFile(filePath);
  console.log(`[import-review-batch] Items en el batch: ${items.length}`);

  const prisma = new PrismaClient();
  let imported = 0;
  let updated = 0;
  let errored = 0;

  try {
    for (const item of items) {
      try {
        // Verificar que el drug_id existe en la tabla drugs antes del UPSERT.
        const drugExists = await prisma.drug.findUnique({
          where: { id: item.id },
          select: { id: true },
        });

        if (drugExists === null) {
          console.warn(
            `  [SKIP] drug_id "${item.id}" (${item.generic_name}) no existe en la tabla drugs.`,
          );
          errored += 1;
          continue;
        }

        // Verificar si ya existe una revisión para este fármaco.
        const existing = await prisma.drugReview.findUnique({
          where: { drug_id: item.id },
          select: { id: true },
        });

        if (existing === null) {
          // INSERT: no existe revisión previa.
          await prisma.drugReview.create({
            data: {
              drug_id: item.id,
              source_en: item.source_en as object,
              proposed: item.curated_es as object,
              reviewer_flags: item.review.flags,
              status: "pending",
            },
          });
          // Asegurar que el fármaco también esté marcado como pending.
          await prisma.drug.update({
            where: { id: item.id },
            data: { review_status: "pending" },
          });
          console.log(`  [INSERT] ${item.generic_name} (${item.id})`);
          imported += 1;
        } else {
          // UPDATE: actualizar source_en, proposed y flags. Preservar suggestion y revisor.
          await prisma.drugReview.update({
            where: { drug_id: item.id },
            data: {
              source_en: item.source_en as object,
              proposed: item.curated_es as object,
              reviewer_flags: item.review.flags,
              // No se toca: suggestion, reviewer_action, reviewer_note, reviewer_at,
              // reviewer_id, decided_at, decided_by. Se preserva el trabajo del revisor.
            },
          });
          console.log(`  [UPDATE] ${item.generic_name} (${item.id})`);
          updated += 1;
        }
      } catch (err) {
        console.error(
          `  [ERROR] ${item.generic_name} (${item.id}): ${err instanceof Error ? err.message : String(err)}`,
        );
        errored += 1;
      }
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(`
[import-review-batch] Resumen:
  Insertados: ${imported}
  Actualizados: ${updated}
  Errores:     ${errored}
  Total:       ${items.length}
`);
}

main().catch((err: unknown) => {
  console.error("[import-review-batch] Error fatal:", err);
  process.exit(1);
});
