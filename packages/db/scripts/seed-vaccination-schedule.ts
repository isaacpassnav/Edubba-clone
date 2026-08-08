/**
 * Seed del Calendario de Vacunación — Edubba.
 *
 * Lee los 4 JSON verificados en packages/db/scripts/data/ y hace UPSERT
 * idempotente en `vaccine_schedule_entries` por clave natural:
 *   (vaccine_key + life_course + age_label + dose_label + coalesce(target_group, ''))
 *
 * DESIGN:
 *   - No hay @@unique en Prisma para esta combinación porque target_group es
 *     nullable y PostgreSQL trata NULL ≠ NULL en índices UNIQUE, lo que
 *     provocaría duplicados en re-ejecuciones con target_group = NULL.
 *   - La idempotencia se garantiza aquí: findFirst → update o create.
 *   - sort_order se calcula globalmente por life_course ordenando por
 *     (age_min_days ASC NULLS FIRST, dose_number ASC NULLS LAST) dentro de
 *     cada grupo. No hace falta preservar el orden del JSON de origen.
 *   - is_externally_curated tiene valor por defecto false y solo aparece en
 *     vaccination-schedule-external.json.
 *
 * NO ejecuta nada destructivo (sin DELETE, sin truncate).
 *
 * Uso:
 *   cd packages/db
 *   NODE_OPTIONS=--use-system-ca npx tsx scripts/seed-vaccination-schedule.ts
 */

import { PrismaClient } from "@prisma/client";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const prisma = new PrismaClient();

// ── Tipos de los JSON fuente ──────────────────────────────────────────────────

/**
 * Forma de cada entrada en los 4 archivos JSON de origen.
 * Los valores deben coincidir con los enums del schema Prisma.
 */
interface ScheduleEntryRaw {
  vaccine_key: string;
  /** FK blanda a drugs.med_drug_id. Null cuando no hay ficha en el catálogo. */
  med_drug_id: string | null;
  vaccine_label: string;
  /** "prenatal" | "child" | "adolescent" | "young_adult" | "adult" | "older_adult" | "special_risk" */
  life_course: string;
  target_group: string | null;
  age_label: string;
  age_min_days: number | null;
  age_max_days: number | null;
  /** "primary" | "booster" | "single" | "annual" | "catch_up" */
  dose_kind: string;
  dose_number: number | null;
  dose_label: string;
  interval: string | null;
  route: string | null;
  dose_volume: string | null;
  /** PÚBLICO: observaciones de cara al usuario (sin detalle interno). */
  notes: string | null;
  /** INTERNO (equipo + revisor): decisiones de curación, mapeos, tareas. Opcional. */
  internal_notes?: string | null;
  is_conditional: boolean;
  source_ref: string;
  ocr_flags: string[];
  /** Solo presente en external.json. Omitido en los demás → default false. */
  is_externally_curated?: boolean;
  /** "published" | "pending" */
  review_status: string;
}

// ── Validación de valores del enum ───────────────────────────────────────────

/** Valores válidos del enum VaccineLifeCourse según schema Prisma. */
const VALID_LIFE_COURSES = new Set([
  "prenatal",
  "child",
  "adolescent",
  "young_adult",
  "adult",
  "older_adult",
  "special_risk",
]);

/** Valores válidos del enum VaccineDoseKind según schema Prisma. */
const VALID_DOSE_KINDS = new Set([
  "primary",
  "booster",
  "single",
  "annual",
  "catch_up",
]);

/** Valores válidos del enum VaccineScheduleStatus según schema Prisma. */
const VALID_REVIEW_STATUSES = new Set(["pending", "published"]);

/**
 * Orden canónico del ciclo de vida para calcular sort_order de forma coherente
 * con la UI (prenatal primero, special_risk al final).
 */
const LIFE_COURSE_ORDER = [
  "prenatal",
  "child",
  "adolescent",
  "young_adult",
  "adult",
  "older_adult",
  "special_risk",
] as const;

// ── Carga y validación de JSON ───────────────────────────────────────────────

/** Directorio de datos relativo a este script. */
const DATA_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "data",
);

/** Archivos de datos en el orden en que se deben procesar. */
const DATA_FILES = [
  "vaccination-schedule-child.json",
  "vaccination-schedule-adult.json",
  "vaccination-schedule-special.json",
  "vaccination-schedule-external.json",
] as const;

/**
 * Carga y parsea un archivo JSON de datos del calendario.
 *
 * @param filename nombre del archivo (relativo a DATA_DIR)
 * @returns array de entradas crudas del JSON
 * @throws Error si el archivo no existe o no es un array JSON válido
 */
function loadJson(filename: string): ScheduleEntryRaw[] {
  const filePath = path.join(DATA_DIR, filename);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Archivo de datos no encontrado: ${filePath}`);
  }

  const raw: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"));

  if (!Array.isArray(raw)) {
    throw new Error(`El archivo ${filename} no contiene un array JSON válido.`);
  }

  return raw as ScheduleEntryRaw[];
}

/**
 * Valida una entrada cruda del JSON contra los enums del schema Prisma.
 *
 * @param entry entrada cruda a validar
 * @param index posición en el archivo (para mensajes de error)
 * @param filename nombre del archivo de origen (para mensajes de error)
 * @throws Error si algún campo no pasa la validación
 */
function validateEntry(
  entry: ScheduleEntryRaw,
  index: number,
  filename: string,
): void {
  const prefix = `${filename}[${index}] (vaccine_key="${entry.vaccine_key}")`;

  if (!entry.vaccine_key || typeof entry.vaccine_key !== "string") {
    throw new Error(`${prefix}: 'vaccine_key' es requerido y debe ser string.`);
  }

  if (!VALID_LIFE_COURSES.has(entry.life_course)) {
    throw new Error(
      `${prefix}: 'life_course' inválido: "${entry.life_course}". ` +
        `Valores válidos: ${[...VALID_LIFE_COURSES].join(", ")}.`,
    );
  }

  if (!VALID_DOSE_KINDS.has(entry.dose_kind)) {
    throw new Error(
      `${prefix}: 'dose_kind' inválido: "${entry.dose_kind}". ` +
        `Valores válidos: ${[...VALID_DOSE_KINDS].join(", ")}.`,
    );
  }

  if (!VALID_REVIEW_STATUSES.has(entry.review_status)) {
    throw new Error(
      `${prefix}: 'review_status' inválido: "${entry.review_status}". ` +
        `Valores válidos: ${[...VALID_REVIEW_STATUSES].join(", ")}.`,
    );
  }

  if (!entry.vaccine_label || typeof entry.vaccine_label !== "string") {
    throw new Error(`${prefix}: 'vaccine_label' es requerido y debe ser string.`);
  }

  if (!entry.age_label || typeof entry.age_label !== "string") {
    throw new Error(`${prefix}: 'age_label' es requerido y debe ser string.`);
  }

  if (!entry.dose_label || typeof entry.dose_label !== "string") {
    throw new Error(`${prefix}: 'dose_label' es requerido y debe ser string.`);
  }

  if (!entry.source_ref || typeof entry.source_ref !== "string") {
    throw new Error(`${prefix}: 'source_ref' es requerido y debe ser string.`);
  }
}

// ── Cálculo de sort_order ─────────────────────────────────────────────────────

/**
 * Calcula el sort_order de cada entrada dentro de su life_course.
 *
 * Criterio de ordenación dentro de cada grupo:
 *   1. age_min_days ASC NULLS FIRST (prenatal siempre al inicio del grupo)
 *   2. dose_number ASC NULLS LAST (dosis 1, 2, 3… antes de las sin número)
 *
 * La función modifica el campo `sort_order` de cada entrada in-place y devuelve
 * el array modificado.
 *
 * @param entries todas las entradas combinadas de los 4 archivos
 * @returns el mismo array con sort_order calculado
 */
function computeSortOrders(entries: ScheduleEntryRaw[]): ScheduleEntryRaw[] {
  // Agrupar por life_course
  const byLifeCourse = new Map<string, ScheduleEntryRaw[]>();
  for (const lc of LIFE_COURSE_ORDER) {
    byLifeCourse.set(lc, []);
  }
  for (const entry of entries) {
    const group = byLifeCourse.get(entry.life_course);
    if (group !== undefined) {
      group.push(entry);
    }
  }

  // Ordenar cada grupo y asignar sort_order 1-basado
  for (const [, group] of byLifeCourse) {
    group.sort((a, b) => {
      // age_min_days: nulls primero (prenatal, sin rango de días)
      const aMin = a.age_min_days ?? -1;
      const bMin = b.age_min_days ?? -1;
      if (aMin !== bMin) return aMin - bMin;

      // dose_number: nulls al final
      const aNum = a.dose_number ?? Number.MAX_SAFE_INTEGER;
      const bNum = b.dose_number ?? Number.MAX_SAFE_INTEGER;
      return aNum - bNum;
    });

    group.forEach((entry, idx) => {
      // sort_order comienza en 1 para distinguir del default 0 (sin procesar)
      (entry as ScheduleEntryRaw & { _sort_order: number })._sort_order =
        idx + 1;
    });
  }

  // Transferir _sort_order calculado al campo sort_order de la entrada
  return entries.map((entry) => {
    const withOrder = entry as ScheduleEntryRaw & { _sort_order?: number };
    return {
      ...entry,
      _sort_order: withOrder._sort_order ?? 0,
    };
  });
}

// ── Punto de entrada ─────────────────────────────────────────────────────────

/**
 * Punto de entrada del seed: carga, valida y hace UPSERT de todas las entradas.
 *
 * Reporta al final:
 *   - Conteo de entradas insertadas y actualizadas.
 *   - Cobertura de med_drug_id: cuántas tienen ficha vs. cuántas no.
 *
 * Idempotente: ejecutar varias veces produce el mismo estado en la BD.
 */
async function main(): Promise<void> {
  // eslint-disable-next-line no-console
  console.log("=== Seed: Calendario de Vacunación ===");

  // 1. Cargar y combinar todos los JSON
  const allEntries: ScheduleEntryRaw[] = [];
  for (const filename of DATA_FILES) {
    // eslint-disable-next-line no-console
    console.log(`  Cargando ${filename}…`);
    const entries = loadJson(filename);
    entries.forEach((entry, idx) => validateEntry(entry, idx, filename));
    allEntries.push(...entries);
    // eslint-disable-next-line no-console
    console.log(`    → ${entries.length} entradas cargadas.`);
  }

  // eslint-disable-next-line no-console
  console.log(`\nTotal de entradas: ${allEntries.length}.`);

  // 2. Calcular sort_order
  const entriesWithOrder = computeSortOrders(allEntries) as Array<
    ScheduleEntryRaw & { _sort_order: number }
  >;

  // 3. UPSERT idempotente por clave natural
  let created = 0;
  let updated = 0;

  for (const entry of entriesWithOrder) {
    const sortOrder = (entry as ScheduleEntryRaw & { _sort_order?: number })._sort_order ?? 0;

    // Datos a persistir (sin el campo temporal _sort_order)
    const data = {
      med_drug_id: entry.med_drug_id ?? null,
      vaccine_label: entry.vaccine_label,
      life_course: entry.life_course as
        | "prenatal"
        | "child"
        | "adolescent"
        | "young_adult"
        | "adult"
        | "older_adult"
        | "special_risk",
      target_group: entry.target_group ?? null,
      age_min_days: entry.age_min_days ?? null,
      age_max_days: entry.age_max_days ?? null,
      dose_kind: entry.dose_kind as
        | "primary"
        | "booster"
        | "single"
        | "annual"
        | "catch_up",
      dose_number: entry.dose_number ?? null,
      interval: entry.interval ?? null,
      route: entry.route ?? null,
      dose_volume: entry.dose_volume ?? null,
      notes: entry.notes ?? null,
      internal_notes: entry.internal_notes ?? null,
      is_conditional: entry.is_conditional,
      source_ref: entry.source_ref,
      ocr_flags: entry.ocr_flags,
      is_externally_curated: entry.is_externally_curated ?? false,
      review_status: entry.review_status as "pending" | "published",
      sort_order: sortOrder,
    };

    // Búsqueda por clave natural (coalesce de target_group a string vacío)
    const existing = await prisma.vaccineScheduleEntry.findFirst({
      where: {
        vaccine_key: entry.vaccine_key,
        life_course: data.life_course,
        age_label: entry.age_label,
        dose_label: entry.dose_label,
        target_group:
          entry.target_group !== null
            ? entry.target_group
            : null,
      },
      select: { id: true },
    });

    if (existing !== null) {
      await prisma.vaccineScheduleEntry.update({
        where: { id: existing.id },
        data,
      });
      updated++;
    } else {
      await prisma.vaccineScheduleEntry.create({
        data: {
          vaccine_key: entry.vaccine_key,
          age_label: entry.age_label,
          dose_label: entry.dose_label,
          ...data,
        },
      });
      created++;
    }
  }

  // 4. Reporte final
  // eslint-disable-next-line no-console
  console.log(
    `\nResultado: ${created} creadas, ${updated} actualizadas (total ${created + updated}).`,
  );

  // Cobertura de med_drug_id
  const conFicha = allEntries.filter((e) => e.med_drug_id !== null).length;
  const sinFicha = allEntries.filter((e) => e.med_drug_id === null).length;
  // eslint-disable-next-line no-console
  console.log(
    `\nCobertura med_drug_id: ${conFicha} con ficha, ${sinFicha} sin ficha ` +
      `(${Math.round((conFicha / allEntries.length) * 100)}% vinculadas).`,
  );

  // Breakdown por life_course
  // eslint-disable-next-line no-console
  console.log("\nEntradas por etapa del ciclo de vida:");
  for (const lc of LIFE_COURSE_ORDER) {
    const count = allEntries.filter((e) => e.life_course === lc).length;
    if (count > 0) {
      // eslint-disable-next-line no-console
      console.log(`  ${lc}: ${count}`);
    }
  }
}

main()
  .catch((err: unknown) => {
    // eslint-disable-next-line no-console
    console.error(
      "Fallo en seed-vaccination-schedule:",
      err instanceof Error ? err.message : err,
    );
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
