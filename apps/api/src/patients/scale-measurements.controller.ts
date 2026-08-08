/**
 * Controlador de Mediciones de escalas (EHR-lite Fase 2 Parte 3 — seguimiento).
 *
 * Rutas anidadas: `/api/patients/:patientId/measurements[...]`.
 * Mismos guards que pacientes: SupabaseAuthGuard + MentalHealthModuleGuard.
 * El owner sale del JWT; el servicio valida ownership del paciente y la medición.
 */

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ZodError } from "zod";
import type {
  CreateScaleMeasurementInput,
  ScaleMeasurementDetail,
  ScaleMeasurementSummary,
  UpdateScaleMeasurementInput,
} from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { MentalHealthModuleGuard } from "./patient.guard";
import { ScaleMeasurementsService } from "./scale-measurements.service";
import type { AuditContext } from "./patients.service";
import {
  createScaleMeasurementSchema,
  updateScaleMeasurementSchema,
} from "./scale-measurements.dto";

/** Longitud máxima de los path params de id. */
const MAX_ID_LENGTH = 50;
/** Longitud máxima del filtro de escala en query. */
const MAX_SCALE_FILTER = 60;

/** Primer mensaje de un ZodError. */
function firstZodMessage(err: ZodError): string {
  const issue = err.issues[0];
  return issue !== undefined ? issue.message : "Cuerpo de la petición inválido.";
}

@ApiTags("scale-measurements")
@Controller("patients/:patientId/measurements")
@UseGuards(SupabaseAuthGuard, MentalHealthModuleGuard)
@Throttle({ default: { ttl: 60_000, limit: 30 } })
export class ScaleMeasurementsController {
  constructor(private readonly service: ScaleMeasurementsService) {}

  /** Construye el contexto de auditoría desde la petición. */
  private audit(ip: string | undefined, userAgent: string | undefined): AuditContext {
    return { ip: ip ?? undefined, userAgent: userAgent ?? undefined };
  }

  /** Valida un path param de id. */
  private parseId(id: string, label: string): string {
    const s = id.trim();
    if (s.length === 0 || s.length > MAX_ID_LENGTH) {
      throw new BadRequestException(`El id ${label} no es válido.`);
    }
    return s;
  }

  /** Registra una medición para el paciente. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Registra una medición de escala para el paciente." })
  async create(
    @Param("patientId") patientId: string,
    @Body() body: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; created_at: string }> {
    const parsed = createScaleMeasurementSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(firstZodMessage(parsed.error));
    }
    return this.service.create(
      auth.id,
      this.parseId(patientId, "del paciente"),
      parsed.data as CreateScaleMeasurementInput,
      this.audit(ip, userAgent),
    );
  }

  /** Lista las mediciones del paciente (filtro opcional por escala). */
  @Get()
  @ApiOperation({ summary: "Lista las mediciones del paciente (para graficar evolución)." })
  async list(
    @Param("patientId") patientId: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Query("scale") scale: string | undefined,
    @Query("archived") archived: string | undefined,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<ScaleMeasurementSummary[]> {
    const includeArchived = archived === "true" || archived === "1";
    // Sanea el filtro de escala (string corto o undefined).
    const scaleFilter =
      typeof scale === "string" && scale.trim().length > 0 && scale.length <= MAX_SCALE_FILTER
        ? scale.trim()
        : undefined;
    return this.service.list(
      auth.id,
      this.parseId(patientId, "del paciente"),
      scaleFilter,
      includeArchived,
      this.audit(ip, userAgent),
    );
  }

  /** Devuelve el detalle (con nota descifrada) de una medición. */
  @Get(":measurementId")
  @ApiOperation({ summary: "Obtiene el detalle de una medición (nota descifrada)." })
  async getById(
    @Param("patientId") patientId: string,
    @Param("measurementId") measurementId: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<ScaleMeasurementDetail> {
    return this.service.getById(
      auth.id,
      this.parseId(patientId, "del paciente"),
      this.parseId(measurementId, "de la medición"),
      this.audit(ip, userAgent),
    );
  }

  /** Edita una medición. */
  @Patch(":measurementId")
  @ApiOperation({ summary: "Edita una medición de escala." })
  async update(
    @Param("patientId") patientId: string,
    @Param("measurementId") measurementId: string,
    @Body() body: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; updated_at: string }> {
    const parsed = updateScaleMeasurementSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(firstZodMessage(parsed.error));
    }
    return this.service.update(
      auth.id,
      this.parseId(patientId, "del paciente"),
      this.parseId(measurementId, "de la medición"),
      parsed.data as UpdateScaleMeasurementInput,
      this.audit(ip, userAgent),
    );
  }

  /** Archiva (soft-delete) una medición. */
  @Post(":measurementId/archive")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Archiva (soft-delete) una medición." })
  async archive(
    @Param("patientId") patientId: string,
    @Param("measurementId") measurementId: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; archived_at: string }> {
    return this.service.archive(
      auth.id,
      this.parseId(patientId, "del paciente"),
      this.parseId(measurementId, "de la medición"),
      this.audit(ip, userAgent),
    );
  }
}
