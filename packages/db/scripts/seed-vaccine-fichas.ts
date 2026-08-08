/**
 * Seed de las fichas de vacunas (módulo "Vacunas") — Edubba.
 *
 * Lee los JSON en packages/db/scripts/data/vaccine-fichas/ y hace UPSERT
 * idempotente en `vaccine_fichas` por clave natural `vaccine_key`.
 *
 * Cada archivo = una vacuna con sus secciones (estructura del Manual de
 * Inmunizaciones del MINSA, NTS 246, apartado 6). El JSON de secciones se guarda
 * tal cual en la columna JSONB `sections` (modelo flexible).
 *
 * NO ejecuta nada destructivo (sin DELETE/truncate).
 *
 * Uso:
 *   cd packages/db
 *   NODE_OPTIONS=--use-system-ca npx tsx scripts/seed-vaccine-fichas.ts
 */

import { PrismaClient, type Prisma } from "@prisma/client";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const prisma = new PrismaClient();

/** Forma mínima de una ficha en los JSON de origen (validación básica). */
interface FichaRaw {
  vaccine_key: string;
  name: string;
  short_name?: string | null;
  /** Id del biológico en el catálogo de fármacos (ej. "MED-VACUNA-BCG"). Opcional. */
  med_drug_id?: string | null;
  manual_ref: string;
  review_status?: string;
  sort_order?: number;
  internal_notes?: string | null;
  sections: unknown[];
}

/** Estados de revisión válidos (espejo del enum VaccineScheduleStatus). */
const VALID_STATUSES = new Set(["pending", "published"]);

/** Directorio de datos relativo a este script. */
const DATA_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "data",
  "vaccine-fichas",
);

/**
 * Valida los campos requeridos de una ficha cruda.
 * @param ficha ficha cruda del JSON
 * @param file nombre del archivo (para mensajes de error)
 * @throws Error si algún campo requerido falta o es inválido
 */
function validateFicha(ficha: FichaRaw, file: string): void {
  const p = `${file}`;
  if (!ficha.vaccine_key || typeof ficha.vaccine_key !== "string") {
    throw new Error(`${p}: 'vaccine_key' requerido (string).`);
  }
  if (!ficha.name || typeof ficha.name !== "string") {
    throw new Error(`${p}: 'name' requerido (string).`);
  }
  if (!ficha.manual_ref || typeof ficha.manual_ref !== "string") {
    throw new Error(`${p}: 'manual_ref' requerido (string).`);
  }
  if (!Array.isArray(ficha.sections)) {
    throw new Error(`${p}: 'sections' debe ser un arreglo.`);
  }
  if (
    ficha.review_status !== undefined &&
    !VALID_STATUSES.has(ficha.review_status)
  ) {
    throw new Error(
      `${p}: 'review_status' inválido: "${ficha.review_status}". Válidos: ${[...VALID_STATUSES].join(", ")}.`,
    );
  }
}

/**
 * Punto de entrada: carga, valida y hace UPSERT de todas las fichas.
 * Idempotente por `vaccine_key`.
 */
async function main(): Promise<void> {
  // eslint-disable-next-line no-console
  console.log("=== Seed: Fichas de Vacunas ===");

  if (!fs.existsSync(DATA_DIR)) {
    throw new Error(`Directorio de datos no encontrado: ${DATA_DIR}`);
  }

  const files = fs
    .readdirSync(DATA_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

  if (files.length === 0) {
    // eslint-disable-next-line no-console
    console.log("No hay fichas JSON que cargar.");
    return;
  }

  let created = 0;
  let updated = 0;

  for (const file of files) {
    const raw: unknown = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, file), "utf-8"),
    );
    const ficha = raw as FichaRaw;
    validateFicha(ficha, file);

    const data = {
      name: ficha.name,
      short_name: ficha.short_name ?? null,
      med_drug_id: ficha.med_drug_id ?? null,
      manual_ref: ficha.manual_ref,
      // El JSON de secciones se persiste tal cual (JSONB).
      sections: ficha.sections as unknown as Prisma.InputJsonValue,
      internal_notes: ficha.internal_notes ?? null,
      review_status: (ficha.review_status ?? "pending") as
        | "pending"
        | "published",
      sort_order: ficha.sort_order ?? 0,
    };

    const existing = await prisma.vaccineFicha.findUnique({
      where: { vaccine_key: ficha.vaccine_key },
      select: { id: true },
    });

    if (existing !== null) {
      await prisma.vaccineFicha.update({
        where: { vaccine_key: ficha.vaccine_key },
        data,
      });
      updated++;
      // eslint-disable-next-line no-console
      console.log(`  actualizada: ${ficha.vaccine_key} (${file})`);
    } else {
      await prisma.vaccineFicha.create({
        data: { vaccine_key: ficha.vaccine_key, ...data },
      });
      created++;
      // eslint-disable-next-line no-console
      console.log(`  creada: ${ficha.vaccine_key} (${file})`);
    }
  }

  // eslint-disable-next-line no-console
  console.log(`\nResultado: ${created} creadas, ${updated} actualizadas.`);
}

main()
  .catch((err: unknown) => {
    // eslint-disable-next-line no-console
    console.error(
      "Fallo en seed-vaccine-fichas:",
      err instanceof Error ? err.message : err,
    );
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
