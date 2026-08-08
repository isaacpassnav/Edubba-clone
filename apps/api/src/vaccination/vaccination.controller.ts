/**
 * Controlador del módulo de Calendario de Vacunación — Edubba.
 *
 * ENDPOINTS (solo lectura):
 *   GET /api/vaccination-schedule
 *     → Devuelve el calendario completo agrupado por ciclo de vida (prenatal →
 *       child → adolescent → young_adult → adult → older_adult → special_risk).
 *
 *   GET /api/vaccination-schedule?group=child
 *     → Filtra el calendario a un único ciclo de vida. Valida `group` contra
 *       la lista de VaccineLifeCourse antes de usarlo (anti-inyección).
 *
 *   GET /api/vaccination-schedule/by-drug/:medDrugId
 *     → Todas las entradas publicadas de una vacuna identificada por su
 *       med_drug_id. Valida el parámetro con regex estricto ^MED-[A-Z0-9-]{1,60}$
 *       antes de usarlo en la query (igual que ENTITY_ID_REGEX en diagnoses).
 *
 * AUTENTICACIÓN:
 *   Requiere Bearer token válido de Supabase (SupabaseAuthGuard + BanGuard).
 *   El calendario es un recurso de valor que solo usuarios activos pueden consumir.
 *
 * RATE LIMITING:
 *   SENSITIVE_THROTTLE (burst/minute/hour) — los mismos límites que diagnoses
 *   y drugs/search. El calendario es data estática (cacheada en el servicio),
 *   pero se protege igualmente para evitar scraping masivo.
 *
 * VALIDACIONES:
 *   - `group`: validado contra VALID_GROUPS (union literal de VaccineLifeCourse).
 *     El servicio también valida, pero el controller devuelve 400 con un mensaje
 *     claro antes de llegar al servicio.
 *   - `medDrugId`: validado con MED_DRUG_ID_REGEX. Si falla → 400 explícito.
 *     El regex restringe a letras mayúsculas, números y guiones tras el prefijo
 *     "MED-", lo que previene path-injection y carga de valores arbitrarios.
 *
 * ERRORES:
 *   - 400 si `group` no es un VaccineLifeCourse válido.
 *   - 400 si `medDrugId` no pasa el regex.
 *   - 401 si el token está ausente o es inválido (SupabaseAuthGuard).
 *   - 403 si la cuenta está baneada (BanGuard).
 *   - 429 si se supera el rate limit.
 */

import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiParam, ApiQuery, ApiTags } from "@nestjs/swagger";
import { SENSITIVE_THROTTLE } from "../common/throttle.config";
import { BanGuard } from "../auth/ban.guard";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import type {
  VaccinationScheduleResponse,
  VaccineScheduleEntry,
} from "@medex/types";
import { VaccinationService } from "./vaccination.service";

/**
 * Regex estricto para validar el parámetro :medDrugId.
 *
 * SEGURIDAD (anti-inyección):
 *   El valor se pasa como argumento de filtro a la query Prisma (en el WHERE),
 *   no se interpola en SQL crudo. Sin embargo, se valida igualmente para:
 *   1. Prevenir la carga de valores arbitrarios en el índice med_drug_id.
 *   2. Garantizar que el formato sea el correcto (prefijo MED- + slug en
 *      mayúsculas) y devolver 400 claro ante valores malformados.
 *
 * Acepta: "MED-VACUNA-BCG", "MED-VACUNA-COVID19", etc.
 * Rechaza: "../admin", "'; DROP TABLE--", valores sin prefijo "MED-".
 */
const MED_DRUG_ID_REGEX = /^MED-[A-Z0-9-]{1,60}$/;

/** Regex de slug para `:vaccineKey` (ej. "vacuna-bcg"): minúsculas, dígitos y guiones. */
const VACCINE_KEY_REGEX = /^[a-z0-9-]{1,60}$/;

/**
 * Set de ciclos de vida válidos para el parámetro `?group=`.
 * Refleja el enum VaccineLifeCourse; se declara aquí como constante para evitar
 * importar el tipo y tener que iterarlo en runtime.
 */
const VALID_GROUPS = new Set<string>([
  "prenatal",
  "child",
  "adolescent",
  "young_adult",
  "adult",
  "older_adult",
  "special_risk",
]);

@ApiTags("vaccination-schedule")
@Controller("vaccination-schedule")
export class VaccinationController {
  constructor(private readonly vaccinationService: VaccinationService) {}

  /**
   * Devuelve el calendario de vacunación completo (o filtrado por ciclo de vida).
   *
   * La respuesta es un array de grupos en orden canónico. Si `group` se provee,
   * devuelve un array de un solo elemento (el grupo solicitado) o un array vacío
   * si el grupo no tiene entradas publicadas.
   *
   * La data se cachea en el servicio con un TTL de 5 minutos para garantizar
   * latencia < 200 ms en el p95 sin repetir la query a la BD.
   *
   * @param group filtro opcional de ciclo de vida (ej. "child")
   * @returns VaccinationScheduleResponse — array de grupos con sus entradas
   * @throws BadRequestException 400 si `group` no es un VaccineLifeCourse válido
   */
  @Get()
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Calendario de vacunación PAI Perú agrupado por ciclo de vida. Requiere autenticación.",
  })
  @ApiQuery({
    name: "group",
    description:
      "Filtro por ciclo de vida (prenatal | child | adolescent | young_adult | adult | older_adult | special_risk). Si se omite, devuelve todos los grupos.",
    required: false,
    type: String,
  })
  async getSchedule(
    @Query("group") group: unknown,
  ): Promise<VaccinationScheduleResponse> {
    // Coerción segura: el decorador tipifica como string, pero usamos unknown
    // para validar explícitamente y no asumir el tipo en tiempo de compilación.
    let groupFilter: string | undefined;

    if (typeof group === "string" && group.length > 0) {
      if (!VALID_GROUPS.has(group)) {
        throw new BadRequestException(
          `El parámetro 'group' debe ser uno de: ${[...VALID_GROUPS].join(", ")}.`,
        );
      }
      groupFilter = group;
    }

    return this.vaccinationService.getFullSchedule(groupFilter);
  }

  /**
   * Devuelve todas las entradas publicadas de una vacuna por su med_drug_id.
   *
   * El parámetro `:medDrugId` se valida con MED_DRUG_ID_REGEX antes de usarlo
   * en la query (anti-inyección / valores malformados → 400 explícito).
   *
   * NOTA: esta ruta debe ir ANTES de cualquier ruta `/:id` en el controller
   * para que NestJS no la capture como un id genérico. Se logra declarando
   * el path "by-drug/:medDrugId" de forma literal (no hay conflicto aquí
   * porque no existe ruta `/:id` en este controller).
   *
   * @param medDrugId identificador médico del biológico (ej. "MED-VACUNA-BCG")
   * @returns array de VaccineScheduleEntry para ese biológico (puede ser vacío)
   * @throws BadRequestException 400 si medDrugId no pasa el regex
   */
  @Get("by-drug/:medDrugId")
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Entradas del calendario para una vacuna específica, identificada por med_drug_id. Requiere autenticación.",
  })
  @ApiParam({
    name: "medDrugId",
    description:
      "Identificador médico del biológico (formato MED-[A-Z0-9-]{1,60}, ej. MED-VACUNA-BCG).",
    required: true,
    type: String,
  })
  async getByDrug(
    @Param("medDrugId") medDrugId: unknown,
  ): Promise<VaccineScheduleEntry[]> {
    // Coerción segura con validación explícita de tipo y formato.
    const rawId = typeof medDrugId === "string" ? medDrugId.trim() : "";

    if (!MED_DRUG_ID_REGEX.test(rawId)) {
      throw new BadRequestException(
        "El parámetro 'medDrugId' debe tener el formato MED-[A-Z0-9-]{1,60} (ej. MED-VACUNA-BCG).",
      );
    }

    return this.vaccinationService.getByDrug(rawId);
  }

  /**
   * Devuelve todas las entradas publicadas de una vacuna por su `vaccine_key`.
   *
   * Sirve para incrustar el calendario por edad DENTRO de la ficha de vacuna
   * (/vacunas/[key]), que conoce el `vaccine_key` público pero no el med_drug_id
   * interno. El parámetro se valida con un regex de slug antes de la query.
   *
   * @param vaccineKey slug del biológico (ej. "vacuna-bcg")
   * @returns array de VaccineScheduleEntry para esa vacuna (puede ser vacío)
   * @throws BadRequestException 400 si vaccineKey no pasa el regex de slug
   */
  @Get("by-vaccine/:vaccineKey")
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Entradas del calendario para una vacuna, identificada por su vaccine_key (slug). Requiere autenticación.",
  })
  @ApiParam({
    name: "vaccineKey",
    description: "Slug del biológico (formato [a-z0-9-]{1,60}, ej. vacuna-bcg).",
    required: true,
    type: String,
  })
  async getByVaccine(
    @Param("vaccineKey") vaccineKey: unknown,
  ): Promise<VaccineScheduleEntry[]> {
    const rawKey = typeof vaccineKey === "string" ? vaccineKey.trim() : "";

    if (!VACCINE_KEY_REGEX.test(rawKey)) {
      throw new BadRequestException(
        "El parámetro 'vaccineKey' debe tener el formato [a-z0-9-]{1,60} (ej. vacuna-bcg).",
      );
    }

    return this.vaccinationService.getByVaccineKey(rawKey);
  }
}
