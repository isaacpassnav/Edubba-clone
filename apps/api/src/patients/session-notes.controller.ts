/**
 * Controlador de Notas de sesión SOAP (EHR-lite Fase 2 Parte 2).
 *
 * Rutas anidadas bajo el paciente: `/api/patients/:patientId/notes[...]`.
 * Mismos guards que pacientes: SupabaseAuthGuard + MentalHealthModuleGuard.
 * El owner se toma del JWT; el servicio valida que el paciente y la nota
 * pertenezcan al clínico. Validación de body con zod.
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
  CreateSessionNoteInput,
  SessionNoteDetail,
  SessionNoteSummary,
  UpdateSessionNoteInput,
} from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { MentalHealthModuleGuard } from "./patient.guard";
import { SessionNotesService } from "./session-notes.service";
import type { AuditContext } from "./patients.service";
import {
  createSessionNoteSchema,
  updateSessionNoteSchema,
} from "./session-notes.dto";

/** Longitud máxima de los path params de id. */
const MAX_ID_LENGTH = 50;

/** Primer mensaje de un ZodError. */
function firstZodMessage(err: ZodError): string {
  const issue = err.issues[0];
  return issue !== undefined ? issue.message : "Cuerpo de la petición inválido.";
}

@ApiTags("session-notes")
@Controller("patients/:patientId/notes")
@UseGuards(SupabaseAuthGuard, MentalHealthModuleGuard)
@Throttle({ default: { ttl: 60_000, limit: 30 } })
export class SessionNotesController {
  constructor(private readonly notesService: SessionNotesService) {}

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

  /** Crea una nota de sesión para el paciente. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Crea una nota de sesión SOAP para el paciente." })
  async create(
    @Param("patientId") patientId: string,
    @Body() body: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; created_at: string }> {
    const parsed = createSessionNoteSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(firstZodMessage(parsed.error));
    }
    return this.notesService.create(
      auth.id,
      this.parseId(patientId, "del paciente"),
      parsed.data as CreateSessionNoteInput,
      this.audit(ip, userAgent),
    );
  }

  /** Lista las notas del paciente (sin descifrar). */
  @Get()
  @ApiOperation({ summary: "Lista las notas de sesión del paciente." })
  async list(
    @Param("patientId") patientId: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Query("archived") archived: string | undefined,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<SessionNoteSummary[]> {
    const includeArchived = archived === "true" || archived === "1";
    return this.notesService.list(
      auth.id,
      this.parseId(patientId, "del paciente"),
      includeArchived,
      this.audit(ip, userAgent),
    );
  }

  /** Devuelve el detalle (descifrado) de una nota. */
  @Get(":noteId")
  @ApiOperation({ summary: "Obtiene el detalle (SOAP descifrado) de una nota." })
  async getById(
    @Param("patientId") patientId: string,
    @Param("noteId") noteId: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<SessionNoteDetail> {
    return this.notesService.getById(
      auth.id,
      this.parseId(patientId, "del paciente"),
      this.parseId(noteId, "de la nota"),
      this.audit(ip, userAgent),
    );
  }

  /** Edita una nota. */
  @Patch(":noteId")
  @ApiOperation({ summary: "Edita una nota de sesión." })
  async update(
    @Param("patientId") patientId: string,
    @Param("noteId") noteId: string,
    @Body() body: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; updated_at: string }> {
    const parsed = updateSessionNoteSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(firstZodMessage(parsed.error));
    }
    return this.notesService.update(
      auth.id,
      this.parseId(patientId, "del paciente"),
      this.parseId(noteId, "de la nota"),
      parsed.data as UpdateSessionNoteInput,
      this.audit(ip, userAgent),
    );
  }

  /** Archiva (soft-delete) una nota. */
  @Post(":noteId/archive")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Archiva (soft-delete) una nota de sesión." })
  async archive(
    @Param("patientId") patientId: string,
    @Param("noteId") noteId: string,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ): Promise<{ id: string; archived_at: string }> {
    return this.notesService.archive(
      auth.id,
      this.parseId(patientId, "del paciente"),
      this.parseId(noteId, "de la nota"),
      this.audit(ip, userAgent),
    );
  }
}
