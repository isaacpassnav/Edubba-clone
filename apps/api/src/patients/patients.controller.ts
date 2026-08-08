/**
 * Controlador del módulo de Pacientes (EHR-lite, Fase 2).
 *
 * TODOS los endpoints requieren:
 *   1. SupabaseAuthGuard — JWT válido (adjunta `medexUser`).
 *   2. MentalHealthModuleGuard — acceso al módulo mental_health (plan + profesión,
 *      o admin/revisor). Defensa en profundidad además del gate de la UI.
 *
 * El `owner_user_id` se toma SIEMPRE de `medexUser.id` (JWT), nunca del body.
 *
 * VALIDACIÓN: body con zod (createPatientSchema / updatePatientSchema). Parse
 * fallido → 400 con el primer issue (patrón de feedback/complaints).
 *
 * RATE LIMIT: 30 req/min por IP (datos sensibles).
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
  CreatePatientInput,
  PatientDetail,
  PatientSummary,
  UpdatePatientInput,
} from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { MentalHealthModuleGuard } from "./patient.guard";
import { PatientsService, type AuditContext } from "./patients.service";
import { createPatientSchema, updatePatientSchema } from "./patients.dto";

/** Longitud máxima del path param `:id` (UUID = 36; 50 es amplio). */
const MAX_ID_LENGTH = 50;

/** Extrae el primer mensaje de error de un ZodError de forma segura. */
function firstZodMessage(err: ZodError): string {
  const issue = err.issues[0];
  return issue !== undefined ? issue.message : "Cuerpo de la petición inválido.";
}

@ApiTags("patients")
@Controller("patients")
@UseGuards(SupabaseAuthGuard, MentalHealthModuleGuard)
@Throttle({ default: { ttl: 60_000, limit: 30 } })
export class PatientsController {
  constructor(private readonly patientsService: PatientsService) {}

  /** Construye el contexto de auditoría desde la petición. */
  private audit(ip: string | undefined, userAgent: string | undefined): AuditContext {
    return { ip: ip ?? undefined, userAgent: userAgent ?? undefined };
  }

  /** Valida un path param `:id` (no vacío y de longitud razonable). */
  private parseId(id: string): string {
    const sanitized = id.trim();
    if (sanitized.length === 0 || sanitized.length > MAX_ID_LENGTH) {
      throw new BadRequestException("El id del paciente no es válido.");
    }
    return sanitized;
  }

  /**
   * Registra un nuevo paciente (con consentimiento informado obligatorio).
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Crea un paciente del clínico autenticado (requiere consentimiento)." })
  async create(
    @Body() body: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; display_alias: string; created_at: string }> {
    const parsed = createPatientSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(firstZodMessage(parsed.error));
    }
    return this.patientsService.create(
      auth.id,
      parsed.data as CreatePatientInput,
      this.audit(ip, userAgent),
    );
  }

  /**
   * Lista los pacientes del clínico (solo campos no sensibles).
   */
  @Get()
  @ApiOperation({ summary: "Lista los pacientes del clínico autenticado." })
  async list(
    @CurrentAuth() auth: MedexAuthClaims,
    @Query("archived") archived: string | undefined,
  ): Promise<PatientSummary[]> {
    const includeArchived = archived === "true" || archived === "1";
    return this.patientsService.list(auth.id, includeArchived);
  }

  /**
   * Devuelve la ficha completa (descifrada) de un paciente del clínico.
   */
  @Get(":id")
  @ApiOperation({ summary: "Obtiene la ficha completa de un paciente del clínico (descifrada)." })
  async getById(
    @Param("id") id: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<PatientDetail> {
    return this.patientsService.getById(
      auth.id,
      this.parseId(id),
      this.audit(ip, userAgent),
    );
  }

  /**
   * Edita campos de un paciente del clínico.
   */
  @Patch(":id")
  @ApiOperation({ summary: "Edita campos de un paciente del clínico." })
  async update(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; updated_at: string }> {
    const parsed = updatePatientSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(firstZodMessage(parsed.error));
    }
    return this.patientsService.update(
      auth.id,
      this.parseId(id),
      parsed.data as UpdatePatientInput,
      this.audit(ip, userAgent),
    );
  }

  /**
   * Archiva (soft-delete) un paciente del clínico.
   */
  @Post(":id/archive")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Archiva (soft-delete) un paciente del clínico." })
  async archive(
    @Param("id") id: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; archived_at: string }> {
    return this.patientsService.archive(
      auth.id,
      this.parseId(id),
      this.audit(ip, userAgent),
    );
  }
}
