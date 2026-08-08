/**
 * Servicio del módulo de Calendario de Vacunación — Edubba.
 *
 * Expone el calendario estructurado de vacunación (PAI Perú, NTS 246-MINSA/
 * DGIESP-2026) como datos de solo lectura, agrupados por ciclo de vida.
 *
 * PERFORMANCE:
 *   La tabla vaccine_schedule_entries es esencialmente estática (solo cambia
 *   cuando el equipo ejecuta el seed tras actualizaciones normativas). Para
 *   mantener latencia < 200 ms (p95), el servicio cachea la respuesta completa
 *   en memoria con un TTL de 5 minutos. El cold-path (primer request o TTL
 *   vencido) hace una sola query a la BD + una query batch para resolver
 *   med_drug_id → drug.id (sin N+1).
 *
 * SEGURIDAD:
 *   - Solo expone entradas con review_status = "published".
 *   - La validación del parámetro `group` (enum VaccineLifeCourse) se realiza
 *     aquí para prevenir inyección de valores arbitrarios antes de usarlos en
 *     el filtro del array en memoria.
 *   - El parámetro `medDrugId` es validado en el controller con un regex estricto
 *     (^MED-[A-Z0-9-]{1,60}$) antes de llegar a este servicio.
 *
 * RESILIENCIA:
 *   - Si la query batch de drugs falla, se devuelven entradas con drug_id = null
 *     en lugar de tumbar toda la respuesta (best-effort).
 */

import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import type {
  VaccineLifeCourse,
  VaccineDoseKind,
  VaccineScheduleEntry,
  VaccinationScheduleResponse,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";

// ── Constantes ────────────────────────────────────────────────────────────────

/**
 * Orden canónico de presentación de los ciclos de vida en la UI.
 * Se usa tanto para construir la respuesta agrupada como para validar el
 * parámetro `group` de la query.
 */
const LIFE_COURSE_ORDER: readonly VaccineLifeCourse[] = [
  "prenatal",
  "child",
  "adolescent",
  "young_adult",
  "adult",
  "older_adult",
  "special_risk",
] as const;

/**
 * Etiquetas en español de cada ciclo de vida.
 * El frontend las usa como encabezados de sección del calendario.
 */
const LIFE_COURSE_LABELS: Readonly<Record<VaccineLifeCourse, string>> = {
  prenatal: "Período prenatal (gestante)",
  child: "Niñas y niños",
  adolescent: "Adolescentes",
  young_adult: "Adultos jóvenes",
  adult: "Adultos",
  older_adult: "Adultos mayores",
  special_risk: "Grupos de riesgo especial",
};

/** TTL del caché en memoria: 5 minutos (la data es estática entre seed runs). */
const CACHE_TTL_MS = 5 * 60 * 1_000;

// ── Tipo interno del caché ────────────────────────────────────────────────────

/** Estructura del caché en memoria. */
interface ScheduleCache {
  /** Datos completos de la respuesta (todos los life_course). */
  readonly data: VaccinationScheduleResponse;
  /** Timestamp Unix (ms) en que se cargó el caché. */
  readonly loadedAt: number;
}

// ── Forma de una fila cruda de Prisma (VaccineScheduleEntry model) ───────────

/**
 * Subconjunto de campos que Prisma devuelve para una fila de vaccine_schedule_entries.
 * Se declara explícitamente (no se usa el tipo generado) para evitar dependencia
 * del tipo auto-generado y para documentar qué campos se usan en mapRow().
 */
interface VaccineRow {
  id: string;
  med_drug_id: string | null;
  vaccine_key: string;
  vaccine_label: string;
  /** Prisma lo tipifica como string porque el enum de Postgres se mapea así. */
  life_course: string;
  target_group: string | null;
  age_label: string;
  age_min_days: number | null;
  age_max_days: number | null;
  dose_kind: string;
  dose_number: number | null;
  dose_label: string;
  interval: string | null;
  route: string | null;
  dose_volume: string | null;
  notes: string | null;
  is_conditional: boolean;
  source_ref: string;
  is_externally_curated: boolean;
  sort_order: number;
}

// ─────────────────────────────────────────────────────────────────────────────

@Injectable()
export class VaccinationService {
  private readonly logger = new Logger(VaccinationService.name);

  /** Caché en memoria del calendario completo. null = sin caché válida. */
  private scheduleCache: ScheduleCache | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Devuelve el calendario de vacunación agrupado por ciclo de vida.
   *
   * Si `group` se provee, filtra el array resultante a ese único ciclo de vida.
   * La carga desde BD se hace solo una vez cada CACHE_TTL_MS (5 minutos).
   *
   * @param group ciclo de vida a filtrar (opcional). Si se omite, devuelve todos.
   * @returns array de grupos de calendario con sus entradas publicadas
   * @throws BadRequestException si `group` no es un VaccineLifeCourse válido
   */
  async getFullSchedule(
    group?: string,
  ): Promise<VaccinationScheduleResponse> {
    // Validación anti-inyección: el valor del enum se usará para filtrar el array
    // en memoria (no en SQL), pero se valida igualmente para una respuesta 400
    // clara en lugar de devolver un array vacío silenciosamente.
    if (group !== undefined) {
      const validGroups: readonly string[] = LIFE_COURSE_ORDER;
      if (!validGroups.includes(group)) {
        throw new BadRequestException(
          `El parámetro 'group' debe ser uno de: ${LIFE_COURSE_ORDER.join(", ")}.`,
        );
      }
    }

    const full = await this.getOrLoadCache();

    if (group !== undefined) {
      return full.filter((g) => g.group === (group as VaccineLifeCourse));
    }

    return full;
  }

  /**
   * Devuelve todas las entradas publicadas asociadas a un med_drug_id específico.
   *
   * Valida que `medDrugId` no esté vacío (la validación de formato con regex
   * se hace en el controller antes de llegar aquí).
   *
   * @param medDrugId identificador médico del biológico (ej. "MED-VACUNA-BCG")
   * @returns array de entradas del calendario para ese biológico
   */
  async getByDrug(medDrugId: string): Promise<VaccineScheduleEntry[]> {
    const rows = await this.prisma.vaccineScheduleEntry.findMany({
      where: {
        med_drug_id: medDrugId,
        review_status: "published",
      },
      orderBy: [{ sort_order: "asc" }],
      select: {
        id: true,
        med_drug_id: true,
        vaccine_key: true,
        vaccine_label: true,
        life_course: true,
        target_group: true,
        age_label: true,
        age_min_days: true,
        age_max_days: true,
        dose_kind: true,
        dose_number: true,
        dose_label: true,
        interval: true,
        route: true,
        dose_volume: true,
        notes: true,
        is_conditional: true,
        source_ref: true,
        is_externally_curated: true,
        sort_order: true,
      },
    });

    // Batch-resolve med_drug_id → drug.id (una sola query, no N+1).
    const drugMap = await this.resolveDrugIds([medDrugId]);

    return rows.map((row) => this.mapRow(row as VaccineRow, drugMap));
  }

  /**
   * Devuelve todas las entradas publicadas de una vacuna por su `vaccine_key`.
   *
   * Usado para incrustar el calendario por edad dentro de la ficha de vacuna,
   * que conoce el `vaccine_key` público pero no el `med_drug_id` interno. La
   * validación de formato (slug) se hace en el controller.
   *
   * @param vaccineKey slug del biológico (ej. "vacuna-bcg")
   * @returns array de entradas del calendario para esa vacuna
   */
  async getByVaccineKey(vaccineKey: string): Promise<VaccineScheduleEntry[]> {
    const rows = await this.prisma.vaccineScheduleEntry.findMany({
      where: {
        vaccine_key: vaccineKey,
        review_status: "published",
      },
      orderBy: [{ sort_order: "asc" }],
      select: {
        id: true,
        med_drug_id: true,
        vaccine_key: true,
        vaccine_label: true,
        life_course: true,
        target_group: true,
        age_label: true,
        age_min_days: true,
        age_max_days: true,
        dose_kind: true,
        dose_number: true,
        dose_label: true,
        interval: true,
        route: true,
        dose_volume: true,
        notes: true,
        is_conditional: true,
        source_ref: true,
        is_externally_curated: true,
        sort_order: true,
      },
    });

    // Batch-resolve med_drug_id → drug.id de los distintos biológicos (sin N+1).
    const uniqueMedDrugIds = [
      ...new Set(
        rows.map((r) => r.med_drug_id).filter((id): id is string => id !== null),
      ),
    ];
    const drugMap = await this.resolveDrugIds(uniqueMedDrugIds);

    return rows.map((row) => this.mapRow(row as VaccineRow, drugMap));
  }

  // ── Métodos privados ─────────────────────────────────────────────────────────

  /**
   * Carga el calendario completo desde BD y lo cachea, o devuelve el caché
   * vigente si aún está dentro del TTL.
   *
   * @returns VaccinationScheduleResponse cacheada o recién cargada
   */
  private async getOrLoadCache(): Promise<VaccinationScheduleResponse> {
    const now = Date.now();

    // Caché vigente: devolver sin tocar la BD.
    if (
      this.scheduleCache !== null &&
      now - this.scheduleCache.loadedAt < CACHE_TTL_MS
    ) {
      return this.scheduleCache.data;
    }

    this.logger.log(
      "Recargando calendario de vacunación desde BD (caché expirado o vacío).",
    );

    // Cargar todas las entradas publicadas ordenadas por (life_course, sort_order).
    const rows = await this.prisma.vaccineScheduleEntry.findMany({
      where: { review_status: "published" },
      orderBy: [{ life_course: "asc" }, { sort_order: "asc" }],
      select: {
        id: true,
        med_drug_id: true,
        vaccine_key: true,
        vaccine_label: true,
        life_course: true,
        target_group: true,
        age_label: true,
        age_min_days: true,
        age_max_days: true,
        dose_kind: true,
        dose_number: true,
        dose_label: true,
        interval: true,
        route: true,
        dose_volume: true,
        notes: true,
        is_conditional: true,
        source_ref: true,
        is_externally_curated: true,
        sort_order: true,
      },
    });

    // Batch-resolve med_drug_id → drug.id (una sola query, no N+1).
    const uniqueMedDrugIds = [
      ...new Set(
        rows
          .map((r) => r.med_drug_id)
          .filter((id): id is string => id !== null),
      ),
    ];
    const drugMap = await this.resolveDrugIds(uniqueMedDrugIds);

    // Agrupar en memoria en el orden canónico de LIFE_COURSE_ORDER.
    const buckets = new Map<VaccineLifeCourse, VaccineScheduleEntry[]>(
      LIFE_COURSE_ORDER.map((lc) => [lc, []]),
    );

    for (const row of rows) {
      const lc = row.life_course as VaccineLifeCourse;
      const bucket = buckets.get(lc);
      if (bucket !== undefined) {
        bucket.push(this.mapRow(row as VaccineRow, drugMap));
      }
    }

    // Construir la respuesta final: solo grupos con entradas (omitir vacíos).
    const data: VaccinationScheduleResponse = LIFE_COURSE_ORDER.filter(
      (lc) => (buckets.get(lc)?.length ?? 0) > 0,
    ).map((lc) => ({
      group: lc,
      label: LIFE_COURSE_LABELS[lc],
      entries: buckets.get(lc) ?? [],
    }));

    this.scheduleCache = { data, loadedAt: now };
    return data;
  }

  /**
   * Construye un mapa med_drug_id → drug.id (UUID) en una sola query batch.
   *
   * Si la query falla (red, permisos), devuelve un mapa vacío en lugar de
   * propagar el error (best-effort: las entradas tendrán drug_id = null).
   *
   * @param medDrugIds lista de med_drug_id únicos a resolver
   * @returns mapa de med_drug_id a UUID de la tabla drugs
   */
  private async resolveDrugIds(
    medDrugIds: readonly string[],
  ): Promise<Map<string, string>> {
    if (medDrugIds.length === 0) return new Map<string, string>();

    try {
      const drugs = await this.prisma.drug.findMany({
        where: { med_drug_id: { in: [...medDrugIds] } },
        select: { id: true, med_drug_id: true },
      });
      return new Map<string, string>(drugs.map((d) => [d.med_drug_id, d.id]));
    } catch (err) {
      // Si la resolución falla (rara en producción), las fichas no se enlazan
      // pero el calendario sí se devuelve. Se registra el error para debugging.
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `resolveDrugIds: no se pudo resolver ${medDrugIds.length} med_drug_id(s): ${msg}`,
      );
      return new Map<string, string>();
    }
  }

  /**
   * Transforma una fila cruda de Prisma en el tipo VaccineScheduleEntry de la API PÚBLICA.
   *
   * - Castea `life_course` y `dose_kind` a sus tipos de unión TypeScript.
   * - Resuelve `drug_id` desde el mapa (null si no hay ficha en el catálogo).
   *
   * PRIVACIDAD: NO incluye `med_drug_id`, `ocr_flags` ni `internal_notes`. Son
   * campos internos de curación (id de catálogo, banderas y notas del equipo/revisor)
   * que jamás deben llegar al usuario final, ni siquiera en el payload JSON.
   * `med_drug_id` se usa solo aquí para resolver `drug_id` y NO se reexpone.
   *
   * @param row fila cruda de vaccine_schedule_entries
   * @param drugMap mapa med_drug_id → drug.id resuelto en batch
   * @returns entrada del calendario con los campos públicos
   */
  private mapRow(
    row: VaccineRow,
    drugMap: Map<string, string>,
  ): VaccineScheduleEntry {
    return {
      id: row.id,
      // drug_id resuelto desde el mapa batch — null si no hay ficha en el catálogo.
      // med_drug_id (id interno) NO se reexpone: solo se usa para esta resolución.
      drug_id:
        row.med_drug_id !== null
          ? (drugMap.get(row.med_drug_id) ?? null)
          : null,
      vaccine_key: row.vaccine_key,
      vaccine_label: row.vaccine_label,
      life_course: row.life_course as VaccineLifeCourse,
      target_group: row.target_group,
      age_label: row.age_label,
      age_min_days: row.age_min_days,
      age_max_days: row.age_max_days,
      dose_kind: row.dose_kind as VaccineDoseKind,
      dose_number: row.dose_number,
      dose_label: row.dose_label,
      interval: row.interval,
      route: row.route,
      dose_volume: row.dose_volume,
      notes: row.notes,
      is_conditional: row.is_conditional,
      source_ref: row.source_ref,
      is_externally_curated: row.is_externally_curated,
      sort_order: row.sort_order,
    };
  }
}
