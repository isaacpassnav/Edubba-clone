/**
 * Servicio del módulo de Fichas de Vacunas — MEDEX.
 *
 * Expone las fichas completas de vacunas (Manual de Inmunizaciones MINSA) como
 * datos de solo lectura. Solo las fichas con review_status = "published" son
 * accesibles vía la API pública.
 *
 * PERFORMANCE:
 *   El listado (GET /api/vaccines) se cachea en memoria con un TTL de 5 minutos,
 *   ya que es data estática que cambia solo cuando el equipo publica nuevas fichas.
 *   El detalle (GET /api/vaccines/:vaccineKey) hace una query directa a BD porque
 *   la cantidad de fichas es pequeña y el costo de cachear por clave no justifica
 *   la complejidad adicional.
 *
 * SEGURIDAD / PRIVACIDAD:
 *   Los campos `internal_notes` y `review_status` son campos INTERNOS de curación
 *   y JAMÁS se incluyen en la respuesta pública. La query de detalle hace un
 *   `select` explícito que excluye esos campos. Igual en el mapRow del listado.
 *   El campo `sections` (Json de Prisma) se castea a `VaccineFichaSection[]`
 *   usando `Array.isArray` como guard de seguridad en runtime (el Json podría ser
 *   null o un tipo distinto si la BD está corrupta; devolvemos [] en ese caso).
 */

import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { VaccineFicha, VaccineFichaListItem, VaccineFichaListResponse, VaccineFichaSection, VaccineByDrugResponse } from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";

// ── Constantes ────────────────────────────────────────────────────────────────

/** TTL del caché del listado en memoria: 5 minutos (la data es estática entre publicaciones). */
const CACHE_TTL_MS = 5 * 60 * 1_000;

// ── Tipos internos ────────────────────────────────────────────────────────────

/**
 * Estructura del caché en memoria del listado de vacunas.
 */
interface FichaListCache {
  /** Datos del listado cacheados. */
  readonly data: VaccineFichaListResponse;
  /** Timestamp Unix (ms) en que se cargó el caché. */
  readonly loadedAt: number;
}

/**
 * Subconjunto de campos de la tabla vaccine_fichas para el LISTADO.
 * Se excluyen explícitamente: `id`, `sections`, `manual_ref`,
 * `internal_notes`, `review_status`, `sort_order`, `created_at`, `updated_at`.
 */
interface FichaListRow {
  vaccine_key: string;
  name: string;
  short_name: string | null;
}

/**
 * Subconjunto de campos de la tabla vaccine_fichas para la resolución por med_drug_id.
 * Solo necesitamos vaccine_key para construir VaccineByDrugResponse.
 */
interface FichaByDrugRow {
  vaccine_key: string;
}

/**
 * Subconjunto de campos de la tabla vaccine_fichas para el DETALLE.
 * Se excluyen explícitamente: `id`, `internal_notes`, `review_status`,
 * `sort_order`, `created_at`, `updated_at`.
 *
 * El campo `sections` llega como `unknown` desde Prisma (JsonValue) y se
 * castea de forma segura con `Array.isArray` en `mapDetailRow`.
 */
interface FichaDetailRow {
  vaccine_key: string;
  name: string;
  short_name: string | null;
  manual_ref: string;
  /** JsonValue de Prisma — se castea a VaccineFichaSection[] con Array.isArray. */
  sections: unknown;
}

// ─────────────────────────────────────────────────────────────────────────────

@Injectable()
export class VaccinesService {
  private readonly logger = new Logger(VaccinesService.name);

  /** Caché en memoria del listado de vacunas publicadas. null = sin caché válida. */
  private fichaListCache: FichaListCache | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Devuelve el listado slim de vacunas publicadas, ordenado por sort_order ASC.
   *
   * Solo expone: `vaccine_key`, `name`, `short_name`.
   * La respuesta se cachea en memoria 5 minutos para garantizar latencia < 200 ms.
   *
   * @returns array de VaccineFichaListItem (solo fichas publicadas)
   */
  async getList(): Promise<VaccineFichaListResponse> {
    const now = Date.now();

    // Caché vigente: devolver sin consultar la BD.
    if (
      this.fichaListCache !== null &&
      now - this.fichaListCache.loadedAt < CACHE_TTL_MS
    ) {
      return this.fichaListCache.data;
    }

    this.logger.log(
      "Recargando listado de fichas de vacunas desde BD (caché expirado o vacío).",
    );

    const rows = await this.prisma.vaccineFicha.findMany({
      where: { review_status: "published" },
      orderBy: { sort_order: "asc" },
      select: {
        vaccine_key: true,
        name: true,
        short_name: true,
      },
    });

    const data: VaccineFichaListResponse = (rows as FichaListRow[]).map(
      (row): VaccineFichaListItem => ({
        vaccine_key: row.vaccine_key,
        name: row.name,
        short_name: row.short_name,
      }),
    );

    this.fichaListCache = { data, loadedAt: now };
    return data;
  }

  /**
   * Devuelve la ficha completa de una vacuna identificada por su vaccine_key.
   *
   * Solo se devuelven fichas con review_status = "published". Si no existe la
   * ficha o no está publicada, se lanza NotFoundException (404).
   *
   * PRIVACIDAD: la respuesta pública excluye `internal_notes`, `review_status`,
   * `id`, `sort_order`, `created_at` y `updated_at`. El `select` de Prisma es
   * explícito para no filtrar por error.
   *
   * @param vaccineKey slug del biológico (ej. "vacuna-bcg")
   * @returns VaccineFicha con los campos públicos (sin internal_notes ni review_status)
   * @throws NotFoundException 404 si la ficha no existe o no está publicada
   */
  async getFicha(vaccineKey: string): Promise<VaccineFicha> {
    const row = await this.prisma.vaccineFicha.findFirst({
      where: {
        vaccine_key: vaccineKey,
        review_status: "published",
      },
      select: {
        vaccine_key: true,
        name: true,
        short_name: true,
        manual_ref: true,
        sections: true,
        // internal_notes y review_status EXCLUIDOS intencionalmente (privacidad).
      },
    });

    if (row === null) {
      throw new NotFoundException(
        `No se encontró una ficha publicada para la vacuna '${vaccineKey}'.`,
      );
    }

    return this.mapDetailRow(row as FichaDetailRow);
  }

  /**
   * Resuelve un biológico del catálogo de fármacos a su ficha de vacuna publicada.
   *
   * Busca en VaccineFicha la primera fila con ese med_drug_id y review_status
   * = "published". Devuelve `{ vaccine_key }` cuando existe; null cuando no hay
   * ninguna ficha publicada para ese biológico.
   *
   * La validación del formato de `medDrugId` (regex MED_DRUG_ID_REGEX) la realiza
   * el controller antes de llamar a este método; aquí el valor ya es confiable.
   *
   * @param medDrugId identificador médico del biológico (ej. "MED-VACUNA-BCG")
   * @returns VaccineByDrugResponse con el vaccine_key, o null si no existe/no está publicada
   */
  async getByDrug(medDrugId: string): Promise<VaccineByDrugResponse | null> {
    const row = await this.prisma.vaccineFicha.findFirst({
      where: {
        med_drug_id: medDrugId,
        review_status: "published",
      },
      select: {
        vaccine_key: true,
      },
    });

    if (row === null) {
      return null;
    }

    // Cast seguro: el select garantiza que vaccine_key es string.
    const typedRow = row as FichaByDrugRow;
    return { vaccine_key: typedRow.vaccine_key };
  }

  // ── Métodos privados ──────────────────────────────────────────────────────

  /**
   * Transforma una fila de detalle de Prisma en el tipo público VaccineFicha.
   *
   * CAST SEGURO de sections:
   *   `sections` llega como `JsonValue` de Prisma (puede ser null, número, objeto, etc.
   *   si la BD está corrupta). Se usa `Array.isArray` como guard runtime: si no es un
   *   array, se devuelve `[]` en lugar de propagar un error inesperado.
   *
   * @param row fila de detalle de vaccine_fichas
   * @returns VaccineFicha pública (sin internal_notes, review_status)
   */
  private mapDetailRow(row: FichaDetailRow): VaccineFicha {
    // Guard de seguridad: Array.isArray previene crashes si sections es null o no-array.
    const sections: VaccineFichaSection[] = Array.isArray(row.sections)
      ? (row.sections as VaccineFichaSection[])
      : [];

    return {
      vaccine_key: row.vaccine_key,
      name: row.name,
      short_name: row.short_name,
      manual_ref: row.manual_ref,
      sections,
    };
  }
}
