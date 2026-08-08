/**
 * Controlador del módulo de Fichas de Vacunas — MEDEX.
 *
 * ENDPOINTS (solo lectura):
 *   GET /api/vaccines
 *     → Listado slim de vacunas publicadas ({vaccine_key, name, short_name}),
 *       ordenado por sort_order ASC.
 *
 *   GET /api/vaccines/:vaccineKey
 *     → Ficha completa de una vacuna (vaccine_key, name, short_name, manual_ref,
 *       sections). Solo si review_status = "published"; de lo contrario 404.
 *
 * AUTENTICACIÓN:
 *   Requiere Bearer token válido de Supabase (SupabaseAuthGuard + BanGuard).
 *   Las fichas de vacunas son recursos de valor (Manual MINSA curado) que solo
 *   usuarios activos pueden consultar.
 *
 * RATE LIMITING:
 *   SENSITIVE_THROTTLE (burst/minute/hour) — los mismos límites que diagnoses,
 *   drugs/search y vaccination-schedule. Previene scraping masivo.
 *
 * VALIDACIONES:
 *   - `:vaccineKey`: validado con VACCINE_KEY_REGEX (^[a-z0-9-]{1,60}$).
 *     Si no cumple → 400 BadRequestException con mensaje descriptivo.
 *     El regex previene path-injection y carga de valores malformados antes
 *     de que el valor llegue a Prisma.
 *
 * PRIVACIDAD:
 *   Ningún endpoint expone `internal_notes` ni `review_status`. Esos campos
 *   son internos de curación y solo los ve el equipo/revisor en /admin.
 *
 * ERRORES:
 *   - 400 si `:vaccineKey` no pasa el regex.
 *   - 401 si el token está ausente o es inválido (SupabaseAuthGuard).
 *   - 403 si la cuenta está baneada (BanGuard).
 *   - 404 si la vacuna no existe o no está publicada (NotFoundException del servicio).
 *   - 429 si se supera el rate limit.
 */

import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiParam, ApiTags } from "@nestjs/swagger";
import { SENSITIVE_THROTTLE } from "../common/throttle.config";
import { BanGuard } from "../auth/ban.guard";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import type { VaccineFicha, VaccineFichaListResponse, VaccineByDrugResponse } from "@medex/types";
import { VaccinesService } from "./vaccines.service";

/**
 * Regex estricto para validar el parámetro :vaccineKey.
 *
 * SEGURIDAD (anti-inyección):
 *   El valor se pasa como filtro a la query Prisma (campo WHERE), no se interpola
 *   en SQL crudo. Sin embargo, se valida igualmente para:
 *   1. Prevenir la carga de valores arbitrarios con caracteres fuera del slug.
 *   2. Garantizar el formato correcto (solo minúsculas, dígitos y guiones) y
 *      devolver 400 claro ante valores malformados.
 *
 * Acepta: "vacuna-bcg", "vacuna-covid19-arnm", "hepatitis-b"
 * Rechaza: "../admin", "'; DROP TABLE--", "VacunaBCG" (mayúsculas), cadenas > 60 chars.
 */
const VACCINE_KEY_REGEX = /^[a-z0-9-]{1,60}$/;

/**
 * Regex estricto para validar el parámetro :medDrugId.
 *
 * SEGURIDAD (anti-inyección):
 *   El valor se pasa como filtro a la query Prisma (campo WHERE), no se interpola
 *   en SQL crudo. Se valida para:
 *   1. Prevenir la carga de valores arbitrarios en el índice med_drug_id.
 *   2. Garantizar el formato correcto (prefijo MED- + slug en mayúsculas) y
 *      devolver 400 claro ante valores malformados.
 *
 * Acepta: "MED-VACUNA-BCG", "MED-VACUNA-COVID19", etc.
 * Rechaza: "../admin", "'; DROP TABLE--", valores sin prefijo "MED-".
 */
const MED_DRUG_ID_REGEX = /^MED-[A-Z0-9-]{1,60}$/;

@ApiTags("vaccines")
@Controller("vaccines")
export class VaccinesController {
  constructor(private readonly vaccinesService: VaccinesService) {}

  /**
   * Devuelve el listado de vacunas publicadas (versión slim).
   *
   * Cada elemento contiene solo: vaccine_key, name, short_name.
   * Los campos internos (internal_notes, review_status) nunca se incluyen.
   * La data se cachea en el servicio con TTL de 5 minutos.
   *
   * @returns VaccineFichaListResponse — array de {vaccine_key, name, short_name}
   */
  @Get()
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Listado de fichas de vacunas publicadas (slim). Requiere autenticación.",
  })
  async getList(): Promise<VaccineFichaListResponse> {
    return this.vaccinesService.getList();
  }

  /**
   * Resuelve un biológico del catálogo de fármacos a su ficha de vacuna publicada.
   *
   * Permite al frontend redirigir desde /medicamento/[id] de una vacuna a
   * /vacunas/[key]. El parámetro `:medDrugId` se valida con MED_DRUG_ID_REGEX
   * antes de usarlo en la query (anti-inyección / valores malformados → 400 explícito).
   *
   * ORDEN DE RUTAS: esta ruta (`by-drug/:medDrugId`) se declara ANTES de
   * `/:vaccineKey` porque la cadena literal "by-drug" coincide con el regex
   * `^[a-z0-9-]{1,60}$` de vaccineKey. Al declarar la ruta específica primero,
   * NestJS la resuelve como path literal y no la captura como /:vaccineKey.
   *
   * @param medDrugId identificador médico del biológico (ej. "MED-VACUNA-BCG")
   * @returns VaccineByDrugResponse con el vaccine_key de la ficha publicada
   * @throws BadRequestException 400 si medDrugId no pasa el regex
   * @throws NotFoundException 404 si no existe una ficha publicada para ese med_drug_id
   */
  @Get("by-drug/:medDrugId")
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Resuelve un med_drug_id a su ficha de vacuna publicada (vaccine_key). Requiere autenticación.",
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
  ): Promise<VaccineByDrugResponse> {
    // Coerción segura con validación explícita de tipo y formato.
    const rawId = typeof medDrugId === "string" ? medDrugId.trim() : "";

    if (!MED_DRUG_ID_REGEX.test(rawId)) {
      throw new BadRequestException(
        "El parámetro 'medDrugId' debe tener el formato MED-[A-Z0-9-]{1,60} (ej. MED-VACUNA-BCG).",
      );
    }

    const result = await this.vaccinesService.getByDrug(rawId);

    if (result === null) {
      throw new NotFoundException(
        `No se encontró una ficha de vacuna publicada para el biológico '${rawId}'.`,
      );
    }

    return result;
  }

  /**
   * Devuelve la ficha completa de una vacuna identificada por su slug.
   *
   * El parámetro `:vaccineKey` se valida con VACCINE_KEY_REGEX antes de usarlo
   * en la query (anti-inyección / valores malformados → 400 explícito).
   * Si la vacuna no existe o no está publicada, el servicio lanza NotFoundException (404).
   * Los campos internos (internal_notes, review_status) nunca se incluyen.
   *
   * @param vaccineKey slug del biológico (ej. "vacuna-bcg")
   * @returns VaccineFicha — ficha pública con vaccine_key, name, short_name, manual_ref, sections
   * @throws BadRequestException 400 si vaccineKey no pasa el regex
   * @throws NotFoundException 404 si la vacuna no existe o no está publicada
   */
  @Get(":vaccineKey")
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Ficha completa de una vacuna publicada por su slug. Requiere autenticación.",
  })
  @ApiParam({
    name: "vaccineKey",
    description:
      "Slug del biológico (formato ^[a-z0-9-]{1,60}$, ej. vacuna-bcg).",
    required: true,
    type: String,
  })
  async getFicha(
    @Param("vaccineKey") vaccineKey: unknown,
  ): Promise<VaccineFicha> {
    // Coerción segura con validación explícita de tipo y formato.
    const rawKey = typeof vaccineKey === "string" ? vaccineKey.trim() : "";

    if (!VACCINE_KEY_REGEX.test(rawKey)) {
      throw new BadRequestException(
        "El parámetro 'vaccineKey' debe tener el formato ^[a-z0-9-]{1,60}$ (solo minúsculas, dígitos y guiones, máx 60 caracteres; ej. vacuna-bcg).",
      );
    }

    return this.vaccinesService.getFicha(rawKey);
  }
}
