/**
 * Controlador del módulo de Diagnósticos CIE-11 (ICD-11) de Edubba.
 *
 * ENDPOINTS:
 *   GET /api/diagnoses/search?q=string  — busca diagnósticos en español
 *   GET /api/diagnoses/:id              — detalle de un diagnóstico por ID de entidad
 *
 * AUTENTICACIÓN:
 *   Requiere Bearer token válido de Supabase (SupabaseAuthGuard).
 *   El módulo de diagnósticos es un recurso de valor: solo usuarios autenticados
 *   pueden consumirlo para proteger la cuota OAuth de la API de la OMS.
 *
 * VALIDACIÓN:
 *   El parámetro `q` se valida inline (trim + longitud).
 *   El parámetro `:id` se valida con regex estricto ^[A-Za-z0-9-]{1,40}$ para
 *   prevenir path-injection y SSRF (el id se interpola en una URL de la OMS).
 *   Si falla → 400 BadRequestException con mensaje claro.
 *
 * RATE LIMITING:
 *   30 req/min por IP — más estricto que el global (100/min) porque cada llamada
 *   consume una llamada a la API externa de la OMS (quota limitada).
 *
 * ERRORES:
 *   - 400 si `q` es demasiado corto/largo o si `:id` no pasa el regex.
 *   - 404 si la entidad no existe en la OMS (solo GET /:id).
 *   - 503 si las credenciales ICD no están configuradas en el entorno.
 *   - 502 si la OMS devuelve un error HTTP.
 */

import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { SENSITIVE_THROTTLE } from "../common/throttle.config";
import { ApiOperation, ApiParam, ApiQuery, ApiTags } from "@nestjs/swagger";
import { BanGuard } from "../auth/ban.guard";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import {
  DiagnosesService,
  type DiagnosisDetail,
  type DiagnosisResult,
} from "./diagnoses.service";

/** Longitud mínima del término de búsqueda (OMS no responde bien a queries de 1 char). */
const Q_MIN_LENGTH = 2;

/** Longitud máxima para prevenir payloads abusivos y respetar límites de la OMS. */
const Q_MAX_LENGTH = 100;

/**
 * Regex del filtro de capítulo CIE-11 (dos dígitos, ej. "06" = salud mental).
 * Se interpola en la URL de la OMS, así que se valida estrictamente.
 */
const CHAPTER_REGEX = /^[0-9]{2}$/;

/**
 * Regex estricto para validar el parámetro :id antes de interpolarlo en la URL de la OMS.
 *
 * SEGURIDAD (anti-SSRF / path-injection):
 *   El id se inserta directamente en `${ICD_API_BASE}/icd/release/11/{release}/mms/{id}`.
 *   Sin esta validación, un atacante podría inyectar `../` o secuencias que
 *   alteren el path de destino de la petición fetch, apuntando a recursos
 *   internos o rutas arbitrarias del servidor de la OMS.
 *   El regex acepta solo caracteres alfanuméricos y guion, con longitud acotada.
 */
const ENTITY_ID_REGEX = /^[A-Za-z0-9-]{1,40}$/;

@ApiTags("diagnoses")
@Controller("diagnoses")
export class DiagnosesController {
  constructor(private readonly diagnosesService: DiagnosesService) {}

  /**
   * Busca diagnósticos CIE-11 en español.
   *
   * Delega en DiagnosesService.search() tras validar el parámetro `q`.
   * Si el servicio indica que las credenciales ICD no están configuradas
   * (ServiceUnavailableException), lo retransmite como 503 con mensaje
   * amigable para el frontend.
   *
   * @param q término de búsqueda (2–100 caracteres)
   * @returns array de DiagnosisResult normalizado (máx. 20 ítems)
   * @throws BadRequestException 400 si `q` no cumple la longitud requerida
   * @throws ServiceUnavailableException 503 si el módulo no está configurado
   */
  @Get("search")
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Busca diagnósticos CIE-11 (OMS) en español. Requiere autenticación.",
  })
  @ApiQuery({
    name: "q",
    description: "Término de búsqueda (2–100 caracteres)",
    required: true,
    type: String,
  })
  @ApiQuery({
    name: "chapter",
    description: 'Filtro opcional por capítulo CIE-11 (dos dígitos, ej. "06" = salud mental).',
    required: false,
    type: String,
  })
  async search(
    @Query("q") q: unknown,
    @Query("chapter") chapter: unknown,
  ): Promise<DiagnosisResult[]> {
    // Coerción segura: q puede ser undefined si el query param no se envió.
    const raw = typeof q === "string" ? q.trim() : "";

    if (raw.length < Q_MIN_LENGTH) {
      throw new BadRequestException(
        `El parámetro 'q' debe tener al menos ${Q_MIN_LENGTH} caracteres.`,
      );
    }

    if (raw.length > Q_MAX_LENGTH) {
      throw new BadRequestException(
        `El parámetro 'q' no puede superar los ${Q_MAX_LENGTH} caracteres.`,
      );
    }

    // Filtro de capítulo: opcional. Si viene, debe ser dos dígitos (anti-inyección).
    let chapterFilter: string | undefined;
    if (typeof chapter === "string" && chapter.length > 0) {
      if (!CHAPTER_REGEX.test(chapter)) {
        throw new BadRequestException(
          "El parámetro 'chapter' debe ser un número de capítulo de dos dígitos (ej. '06').",
        );
      }
      chapterFilter = chapter;
    }

    try {
      return await this.diagnosesService.search(raw, chapterFilter);
    } catch (err) {
      // ServiceUnavailableException viene del servicio cuando faltan credenciales ICD.
      // La re-lanzamos con el mensaje canónico del contrato de la API.
      if (err instanceof ServiceUnavailableException) {
        throw new ServiceUnavailableException(
          "El módulo de diagnósticos (CIE-11) aún no está configurado.",
        );
      }
      // Cualquier otro HttpException (Bad Gateway, Internal Server Error, etc.)
      // se deja pasar sin modificar — NestJS la serializa correctamente.
      throw err;
    }
  }

  /**
   * Obtiene el detalle enriquecido de un diagnóstico CIE-11 por su ID de entidad.
   *
   * El `id` es el segmento numérico final del URI canónico de la OMS, que el
   * endpoint de búsqueda ya devuelve en el campo `id` de cada resultado.
   *
   * La respuesta incluye: classKind, sinónimos (synonyms), términos incluidos
   * (includes, deduplicados de inclusion[] e indexTerm con foundationReference),
   * excluidos (excludes), entidad padre resuelta (parent), hijos directos
   * (children, máx. 12 resueltos en paralelo) y ejes de postcoordinación
   * (specifiers). La resolución de parent/children es best-effort: si un fetch
   * individual falla, ese ítem se omite sin cancelar la respuesta completa.
   *
   * SEGURIDAD: el id se valida con ENTITY_ID_REGEX antes de usarlo para
   * prevenir path-injection y SSRF (el valor se interpola en una URL externa).
   *
   * @param id ID de la entidad ICD-11 (segmento numérico del URI de la OMS)
   * @returns DiagnosisDetail enriquecido (ver interfaz para el shape completo)
   * @throws BadRequestException 400 si el id no cumple el patrón permitido
   * @throws NotFoundException 404 si la entidad no existe en la OMS
   * @throws ServiceUnavailableException 503 si el módulo no está configurado
   */
  @Get(":id")
  @UseGuards(SupabaseAuthGuard, BanGuard)
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Detalle enriquecido de un diagnóstico CIE-11: sinónimos, incluidos, excluidos, padre, hijos y postcoordinación. Requiere autenticación.",
  })
  @ApiParam({
    name: "id",
    description:
      "ID numérico de la entidad ICD-11 (segmento final del URI canónico de la OMS, ej. 1234567890)",
    required: true,
    type: String,
  })
  async getById(@Param("id") id: unknown): Promise<DiagnosisDetail> {
    // Coerción segura: NestJS tipifica @Param como string, pero usamos unknown
    // para forzar la validación explícita y evitar asumir el tipo en tiempo de compilación.
    const rawId = typeof id === "string" ? id.trim() : "";

    // Validación anti-SSRF/path-injection: solo alfanuméricos y guion, max 40 chars.
    if (!ENTITY_ID_REGEX.test(rawId)) {
      throw new BadRequestException(
        "El id de la entidad solo puede contener letras, números y guiones (máx. 40 caracteres).",
      );
    }

    try {
      return await this.diagnosesService.getById(rawId);
    } catch (err) {
      if (err instanceof ServiceUnavailableException) {
        throw new ServiceUnavailableException(
          "El módulo de diagnósticos (CIE-11) aún no está configurado.",
        );
      }
      // NotFoundException (404 de la OMS) se deja pasar sin modificar.
      // Cualquier otro HttpException también se propaga tal cual.
      if (err instanceof NotFoundException) {
        throw err;
      }
      throw err;
    }
  }
}
