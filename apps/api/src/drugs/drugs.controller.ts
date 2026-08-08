/**
 * Controlador de medicamentos.
 *
 * Todos los endpoints requieren autenticación (SupabaseAuthGuard).
 * El endpoint de búsqueda aplica cuota diaria a TODOS los planes:
 *   - El límite varía por plan y si el email está en la allowlist demo.
 *   - 429 si el usuario supera su límite diario; el body incluye el límite REAL.
 * Búsquedas con `q` vacío no cuentan contra la cuota.
 */

import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Ip,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { SENSITIVE_THROTTLE } from "../common/throttle.config";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type {
  Country,
  Drug,
  DrugSearchFilters,
  DrugSearchResponse,
  InteractionCheckResponse,
  PsychotropicsResponse,
} from "@medex/types";
import { canAccessModule } from "@medex/types";
import { BanGuard } from "../auth/ban.guard";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { UsersService } from "../users/users.service";
import { DrugsService } from "./drugs.service";

/** Límite inferior y superior de fármacos admitidos por chequeo de interacciones. */
const MIN_INTERACTION_IDS = 2;
const MAX_INTERACTION_IDS = 5;

/** Longitud máxima del término de búsqueda (anti-DoS sobre pg_trgm). */
const MAX_QUERY_LENGTH = 100;

/**
 * Cuerpo de POST /api/drugs/interactions.
 * `drug_ids` debe contener entre 2 y 5 UUID de fármacos (validado en runtime).
 */
interface CheckInteractionsDto {
  drug_ids: string[];
}

/**
 * Valida y normaliza el cuerpo del chequeo de interacciones.
 *
 * Comprueba que `drug_ids` sea un array de 2-5 strings no vacíos. No verifica
 * la existencia de los fármacos (eso lo resuelve la consulta: los ids sin fila
 * simplemente no producen pares).
 *
 * @param body cuerpo crudo recibido en la petición
 * @returns la lista de ids saneada (trim, sin vacíos)
 * @throws BadRequestException si el cuerpo no cumple las restricciones
 */
function parseInteractionBody(body: CheckInteractionsDto | undefined): string[] {
  const rawIds = body?.drug_ids;
  if (!Array.isArray(rawIds)) {
    throw new BadRequestException(
      "El cuerpo debe incluir 'drug_ids' como un arreglo de strings.",
    );
  }

  // Solo strings no vacíos y de largo razonable; trim para ids con espacios.
  // Límite de 128 chars por id: previene payloads maliciosos y está bien por
  // encima del máximo real (los ids de Edubba son del tipo "drg-clonazepam").
  const ids = rawIds
    .filter((id): id is string => typeof id === "string")
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && id.length <= 128);

  if (
    ids.length < MIN_INTERACTION_IDS ||
    ids.length > MAX_INTERACTION_IDS
  ) {
    throw new BadRequestException(
      `Se requieren entre ${MIN_INTERACTION_IDS} y ${MAX_INTERACTION_IDS} 'drug_ids' válidos (recibidos: ${ids.length}).`,
    );
  }

  return ids;
}

/** Países LATAM válidos para el parámetro `country` (debe coincidir con el enum Country). */
const VALID_COUNTRIES: readonly Country[] = ["PE", "AR", "CO", "MX"];

/**
 * Valida que un valor sea un `Country` soportado.
 * @param value valor crudo recibido en el query string
 * @returns el país tipado
 * @throws BadRequestException si el valor no es un país soportado
 */
function parseCountry(value: string): Country {
  if (!(VALID_COUNTRIES as readonly string[]).includes(value)) {
    throw new BadRequestException(
      `country inválido: "${value}". Valores permitidos: ${VALID_COUNTRIES.join(", ")}.`,
    );
  }
  return value as Country;
}

/**
 * Convierte el valor crudo de un query-string a booleano para los filtros de búsqueda.
 *
 * Acepta "true" o "1" como `true`; cualquier otro valor (incluyendo `undefined`,
 * "false", "0", cadenas vacías) se interpreta como `false` (filtro inactivo).
 * Esto evita que valores inesperados activen silenciosamente un filtro.
 *
 * @param value valor crudo recibido en el query string (puede ser `undefined`)
 * @returns `true` si el filtro debe activarse, `false` en caso contrario
 */
function parseBooleanFilter(value: string | undefined): boolean {
  return value === "true" || value === "1";
}

@ApiTags("drugs")
@Controller("drugs")
// BanGuard después de SupabaseAuthGuard: el orden importa (auth primero, ban después).
// BanGuard lee req.medexUser que SupabaseAuthGuard establece en la petición.
@UseGuards(SupabaseAuthGuard, BanGuard)
export class DrugsController {
  constructor(
    private readonly drugsService: DrugsService,
    private readonly usersService: UsersService,
  ) {}

  /**
   * Busca medicamentos por término libre (pg_trgm + array search) con filtros opcionales.
   * Aplica cuota diaria a TODOS los planes; el límite varía por plan y demo allowlist.
   * Búsquedas con q vacío no cuentan (retornan 400 antes).
   * Los filtros NO afectan la cuota — es la misma unidad de búsqueda.
   *
   * Rate limit multi-ventana (más estricto que el global, keyed por usuario):
   *   burst:  THROTTLE_BURST_LIMIT  req/s   (default 6)
   *   minute: THROTTLE_MINUTE_LIMIT req/min (default 40)
   *   hour:   THROTTLE_HOUR_LIMIT   req/hr  (default 600)
   * El endpoint de búsqueda es el más costoso (pg_trgm + DB) y el más
   * atractivo para scraping del catálogo farmacológico (~1098 fármacos).
   *
   * @param q término de búsqueda (requerido)
   * @param country país opcional (PE/AR/CO/MX) para el log anónimo
   * @param essential filtro opcional: "true"/"1" para solo esenciales OMS
   * @param nti filtro opcional: "true"/"1" para solo margen terapéutico estrecho
   * @param psychotropic filtro opcional: "true"/"1" para solo psicofármacos
   * @param auth claims del usuario autenticado (inyectados por guard)
   * @returns resultados, total y tiempo de query en ms
   * @throws BadRequestException si `q` falta/está vacío o `country` es inválido
   * @throws HttpException 429 si el usuario demo superó su cuota diaria
   */
  @Get("search")
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Busca medicamentos por nombre genérico, marca, ATC, RxNorm, DIGEMID o indicación. " +
      "Soporta filtros opcionales: essential, nti, psychotropic.",
  })
  async search(
    @Query("q") q: string | undefined,
    @Query("country") country: string | undefined,
    @Query("essential") essential: string | undefined,
    @Query("nti") nti: string | undefined,
    @Query("psychotropic") psychotropic: string | undefined,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
  ): Promise<DrugSearchResponse> {
    if (q === undefined || q.trim().length === 0) {
      throw new BadRequestException(
        "El parámetro de búsqueda 'q' es requerido y no puede estar vacío.",
      );
    }
    // Cap de longitud: evita queries pg_trgm costosas con payloads gigantes (DoS).
    if (q.trim().length > MAX_QUERY_LENGTH) {
      throw new BadRequestException(
        `El término de búsqueda no puede superar los ${MAX_QUERY_LENGTH} caracteres.`,
      );
    }

    const parsedCountry =
      country !== undefined && country.length > 0
        ? parseCountry(country)
        : undefined;

    // Convierte los query-params de filtro a booleanos tipados.
    // parseBooleanFilter solo activa el filtro con "true"/"1"; evita falsos positivos
    // por valores inesperados (p. ej. "yes", "", undefined → false = inactivo).
    const filters: DrugSearchFilters = {
      essential: parseBooleanFilter(essential),
      nti: parseBooleanFilter(nti),
      psychotropic: parseBooleanFilter(psychotropic),
    };

    // Provisiona el usuario (upsert) y obtiene su plan actual.
    const user = await this.usersService.ensureUser(auth);

    // Cuota atómica: incremento y verificación del límite en una sola query SQL
    // (ON CONFLICT + WHERE), eliminando la race condition TOCTOU del patrón
    // check-then-increment con dos queries separadas.
    // El límite varía por plan y demo allowlist; tryConsumeSearch lo resuelve
    // internamente y lo devuelve en `limit` para construir el 429 con el valor REAL.
    // ANTI-SCRAPING DEMO POR IP: para cuentas demo, la cuota se contabiliza por
    // (cuenta demo + IP) usando `ip`. Para cuentas normales el parámetro se ignora.
    // `ip` proviene de Express (req.ip), resuelto según TRUST_PROXY (ver main.ts).
    const {
      allowed,
      used,
      limit,
      renewals,
      renewalsMax,
    } = await this.usersService.tryConsumeSearch(
      user.id,
      user.plan,
      user.trial_ends_at,
      user.email,
      ip,
    );
    if (!allowed) {
      // CAPTCHA step-up: si Turnstile está configurado y aún quedan renovaciones,
      // el frontend puede ofrecer un desafío para renovar la cuota en vez de cortar.
      const captchaAvailable =
        this.usersService.isCaptchaConfigured() && renewals < renewalsMax;
      const message = captchaAvailable
        ? `Alcanzaste tu límite de ${limit} búsquedas. Verifica que eres humano para seguir buscando.`
        : `Alcanzaste tu límite diario de ${limit} búsquedas. Actualiza tu plan para aumentar tu cuota.`;
      throw new HttpException(
        {
          error: "quota_exceeded",
          message,
          limit,
          used,
          captcha: {
            available: this.usersService.isCaptchaConfigured(),
            renewals_used: renewals,
            renewals_max: renewalsMax,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return this.drugsService.search(q, parsedCountry, filters);
  }

  /**
   * Verifica las interacciones farmacológicas entre 2 y 5 fármacos.
   * No cuenta contra cuota.
   *
   * Rate limit multi-ventana (keyed por usuario) — igual que search:
   *   burst:  THROTTLE_BURST_LIMIT  req/s   (default 6)
   *   minute: THROTTLE_MINUTE_LIMIT req/min (default 40)
   *   hour:   THROTTLE_HOUR_LIMIT   req/hr  (default 600)
   * Múltiples joins en DB; sensible a scraping de pares de interacciones.
   *
   * @param body cuerpo con `drug_ids` (entre 2 y 5 ids de fármacos)
   * @returns pares con interacción detectada y su resumen
   * @throws BadRequestException si `drug_ids` no es un arreglo de 2-5 ids válidos
   */
  @Post("interactions")
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Verifica interacciones entre 2-5 fármacos (por id) y devuelve los pares con su severidad y manejo.",
  })
  async checkInteractions(
    @Body() body: CheckInteractionsDto,
  ): Promise<InteractionCheckResponse> {
    const drugIds = parseInteractionBody(body);
    return this.drugsService.checkInteractions(drugIds);
  }

  /**
   * Lista los psicofármacos clasificados en la DB (módulo mental_health).
   *
   * GATING DE MÓDULO (defensa en profundidad):
   * - Autentica al usuario vía SupabaseAuthGuard (token JWT).
   * - Provisiona el usuario con `ensureUser` para obtener su plan y profesión.
   * - Verifica acceso con `canAccessModule(plan, profession, "mental_health")`.
   *   Solo plan Pro/Super con profesión psychologist/physician/nurse tiene acceso.
   *   Plan demo → 403. Plan pro con profesión incompatible → 403.
   *
   * SEGURIDAD — por qué el endpoint aplica el check aunque el frontend también lo haga:
   * El frontend solo oculta el menú, pero el endpoint es la fuente de verdad. Sin
   * este check un usuario demo podría llamar directamente al endpoint con su JWT
   * válido y obtener los datos. El gating en la API es la barrera de autoridad.
   *
   * No cuenta contra cuota (no es una búsqueda de texto; es un listado de referencia).
   *
   * @param auth claims del usuario autenticado (inyectados por guard)
   * @returns lista slim de psicofármacos ordenada por clase y nombre genérico
   * @throws ForbiddenException si el usuario no tiene acceso al módulo mental_health
   */
  @Get("psychotropics")
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Lista los psicofármacos clasificados (módulo mental_health). Requiere plan Pro/Super con profesión compatible.",
  })
  async listPsychotropics(
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<PsychotropicsResponse> {
    // Provisiona el usuario para obtener plan y profesión actualizados desde la DB.
    // No usamos solo los claims del JWT porque el plan puede haber cambiado desde
    // que se emitió el token (ej. upgrade a Pro sin volver a hacer login).
    const user = await this.usersService.ensureUser(auth);

    // GATING TRIAL-AWARE: se usa el plan EFECTIVO para respetar que un trial activo
    // tiene acceso total (= ilimitado). Se importa effectivePlan de @medex/types.
    // El plan del usuario viene como enum Prisma ("trial"|"estudiante"|"profesional"|"ilimitado"),
    // que coincide con el tipo Plan de @medex/types. La profesión puede ser null.
    // canAccessModule espera `Profession | null` de @medex/types — el enum Prisma
    // comparte los mismos valores literales, así que el cast es seguro.
    const { effectivePlan: getEffective } = await import("@medex/types");
    const trialEndsAtIso = user.trial_ends_at?.toISOString() ?? null;
    const effectivePlanValue = getEffective(
      user.plan as import("@medex/types").Plan,
      trialEndsAtIso,
      Date.now(),
    );
    const canAccess = canAccessModule(
      effectivePlanValue,
      user.profession as import("@medex/types").Profession | null,
      "mental_health",
    );

    if (!canAccess) {
      throw new ForbiddenException(
        "El módulo de salud mental requiere plan profesional o ilimitado con profesión compatible " +
          "(psicólogo, médico o enfermero). Actualiza tu plan para acceder.",
      );
    }

    return this.drugsService.listPsychotropics();
  }

  /**
   * Devuelve la ficha completa de un medicamento por id.
   * No cuenta contra cuota.
   *
   * Nota: los ids de Edubba NO son UUID — son strings del tipo "drg-clonazepam".
   * Por eso se valida que sea un string no vacío de largo razonable (≤ 128 chars)
   * en lugar de usar ParseUUIDPipe (que rechazaría todos los ids válidos).
   *
   * @param id id del medicamento (ej. "drg-clonazepam")
   * @returns el medicamento solicitado
   * @throws BadRequestException si el id está vacío o supera 128 caracteres
   * @throws NotFoundException si no existe
   */
  @Get(":id")
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({ summary: "Obtiene la ficha completa de un medicamento por su id." })
  async findById(@Param("id") id: string): Promise<Drug> {
    const sanitized = id.trim();
    if (sanitized.length === 0 || sanitized.length > 128) {
      throw new BadRequestException(
        "El parámetro 'id' debe ser un string no vacío de hasta 128 caracteres.",
      );
    }
    return this.drugsService.findById(sanitized);
  }
}
