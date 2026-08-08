/**
 * Servicio de Notas de sesión SOAP (EHR-lite Fase 2 Parte 2).
 *
 * Reusa el modelo de seguridad de pacientes:
 *   - Cifra los 4 campos SOAP (AES-256-GCM) antes de persistir; los descifra solo
 *     al leer la nota del owner.
 *   - TODA operación verifica que el PACIENTE pertenece al clínico (owner del JWT)
 *     antes de tocar sus notas (secreto profesional). Paciente/nota ajenos → 404.
 *   - Audita en `patient_access_logs` con meta { entity: "session_note", note_id }.
 *
 * El `diagnosis_code`/`diagnosis_title` (CIE-11) NO se cifran (referencia pública).
 */

import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { Prisma, SessionNoteType, SuicideRiskLevel } from "@prisma/client";
import type {
  CreateSessionNoteInput,
  SessionNoteDetail,
  SessionNoteSummary,
  UpdateSessionNoteInput,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";
import { decryptNullable, encryptNullable } from "./patient-crypto";
import type { AuditContext } from "./patients.service";

@Injectable()
export class SessionNotesService {
  private readonly logger = new Logger(SessionNotesService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Verifica que el paciente exista y pertenezca al clínico; si no, 404 + log.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param audit contexto de auditoría
   * @throws NotFoundException si el paciente no existe o no es del clínico
   */
  private async assertPatientOwned(
    ownerId: string,
    patientId: string,
    audit: AuditContext,
  ): Promise<void> {
    const p = await this.prisma.patient.findUnique({
      where: { id: patientId },
      select: { owner_user_id: true },
    });
    if (p === null || p.owner_user_id !== ownerId) {
      await this.log(patientId, ownerId, "access_denied", audit);
      throw new NotFoundException("Paciente no encontrado.");
    }
  }

  /**
   * Crea una nota de sesión para un paciente del clínico.
   *
   * @param ownerId auth.uid del clínico (del JWT)
   * @param patientId id del paciente dueño de la nota
   * @param dto datos validados de la nota (con al menos un campo SOAP)
   * @param audit contexto de auditoría
   * @returns resumen mínimo de la nota creada
   */
  async create(
    ownerId: string,
    patientId: string,
    dto: CreateSessionNoteInput,
    audit: AuditContext,
  ): Promise<{ id: string; created_at: string }> {
    await this.assertPatientOwned(ownerId, patientId, audit);

    const note = await this.prisma.sessionNote.create({
      data: {
        med_patient_id: patientId,
        owner_user_id: ownerId,
        session_date: new Date(dto.session_date),
        note_type: dto.note_type as SessionNoteType,
        subjective_enc: encryptNullable(dto.subjective),
        objective_enc: encryptNullable(dto.objective),
        assessment_enc: encryptNullable(dto.assessment),
        plan_enc: encryptNullable(dto.plan),
        diagnosis_code: dto.diagnosis_code ?? null,
        diagnosis_title: dto.diagnosis_title ?? null,
        risk_level: dto.risk_level ?? null,
        risk_ideation: dto.risk_ideation ?? null,
        risk_plan: dto.risk_plan ?? null,
        risk_previous_attempt: dto.risk_previous_attempt ?? null,
        risk_notes_enc: encryptNullable(dto.risk_notes),
      },
      select: { id: true, created_at: true },
    });

    await this.log(patientId, ownerId, "create", audit, {
      entity: "session_note",
      note_id: note.id,
    });

    this.logger.log(`Nota de sesión creada: ${note.id} (paciente ${patientId})`);
    return { id: note.id, created_at: note.created_at.toISOString() };
  }

  /**
   * Lista las notas de un paciente del clínico (sin descifrar), por fecha desc.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param includeArchived si `true`, incluye las archivadas
   * @param audit contexto de auditoría
   * @returns resúmenes de notas (sin campos SOAP)
   */
  async list(
    ownerId: string,
    patientId: string,
    includeArchived: boolean,
    audit: AuditContext,
  ): Promise<SessionNoteSummary[]> {
    await this.assertPatientOwned(ownerId, patientId, audit);

    const rows = await this.prisma.sessionNote.findMany({
      where: {
        med_patient_id: patientId,
        owner_user_id: ownerId,
        ...(includeArchived ? {} : { archived_at: null }),
      },
      orderBy: { session_date: "desc" },
      take: 500,
      select: {
        id: true,
        med_patient_id: true,
        session_date: true,
        note_type: true,
        diagnosis_code: true,
        diagnosis_title: true,
        risk_level: true,
        risk_ideation: true,
        risk_plan: true,
        risk_previous_attempt: true,
        archived_at: true,
        created_at: true,
        updated_at: true,
      },
    });

    return rows.map((r) => this.toSummary(r));
  }

  /**
   * Devuelve el detalle (descifrado) de una nota del clínico.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param noteId id de la nota
   * @param audit contexto de auditoría
   * @returns la nota con los campos SOAP descifrados
   * @throws NotFoundException si la nota/paciente no existe o no es del clínico
   */
  async getById(
    ownerId: string,
    patientId: string,
    noteId: string,
    audit: AuditContext,
  ): Promise<SessionNoteDetail> {
    await this.assertPatientOwned(ownerId, patientId, audit);

    const n = await this.prisma.sessionNote.findUnique({
      where: { id: noteId },
      select: {
        id: true,
        med_patient_id: true,
        owner_user_id: true,
        session_date: true,
        note_type: true,
        subjective_enc: true,
        objective_enc: true,
        assessment_enc: true,
        plan_enc: true,
        diagnosis_code: true,
        diagnosis_title: true,
        risk_level: true,
        risk_ideation: true,
        risk_plan: true,
        risk_previous_attempt: true,
        risk_notes_enc: true,
        archived_at: true,
        created_at: true,
        updated_at: true,
      },
    });

    // La nota debe existir, pertenecer al paciente y al clínico.
    if (
      n === null ||
      n.owner_user_id !== ownerId ||
      n.med_patient_id !== patientId
    ) {
      await this.log(patientId, ownerId, "access_denied", audit, {
        entity: "session_note",
        note_id: noteId,
      });
      throw new NotFoundException("Nota no encontrada.");
    }

    await this.log(patientId, ownerId, "view", audit, {
      entity: "session_note",
      note_id: noteId,
    });

    return {
      ...this.toSummary(n),
      subjective: decryptNullable(n.subjective_enc),
      objective: decryptNullable(n.objective_enc),
      assessment: decryptNullable(n.assessment_enc),
      plan: decryptNullable(n.plan_enc),
      risk_notes: decryptNullable(n.risk_notes_enc),
    };
  }

  /**
   * Edita una nota del clínico (re-cifra los campos SOAP que cambian).
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param noteId id de la nota
   * @param dto campos a actualizar (parcial)
   * @param audit contexto de auditoría
   * @returns id y nueva fecha de actualización
   * @throws NotFoundException si la nota no existe o no es del clínico
   */
  async update(
    ownerId: string,
    patientId: string,
    noteId: string,
    dto: UpdateSessionNoteInput,
    audit: AuditContext,
  ): Promise<{ id: string; updated_at: string }> {
    await this.assertNoteOwned(ownerId, patientId, noteId, audit);

    const data: Prisma.SessionNoteUpdateInput = {};
    if (dto.session_date !== undefined) data.session_date = new Date(dto.session_date);
    if (dto.note_type !== undefined) data.note_type = dto.note_type as SessionNoteType;
    if (dto.subjective !== undefined) data.subjective_enc = encryptNullable(dto.subjective);
    if (dto.objective !== undefined) data.objective_enc = encryptNullable(dto.objective);
    if (dto.assessment !== undefined) data.assessment_enc = encryptNullable(dto.assessment);
    if (dto.plan !== undefined) data.plan_enc = encryptNullable(dto.plan);
    if (dto.diagnosis_code !== undefined) data.diagnosis_code = dto.diagnosis_code ?? null;
    if (dto.diagnosis_title !== undefined) data.diagnosis_title = dto.diagnosis_title ?? null;
    if (dto.risk_level !== undefined) data.risk_level = dto.risk_level ?? null;
    if (dto.risk_ideation !== undefined) data.risk_ideation = dto.risk_ideation ?? null;
    if (dto.risk_plan !== undefined) data.risk_plan = dto.risk_plan ?? null;
    if (dto.risk_previous_attempt !== undefined) data.risk_previous_attempt = dto.risk_previous_attempt ?? null;
    if (dto.risk_notes !== undefined) data.risk_notes_enc = encryptNullable(dto.risk_notes);

    const updated = await this.prisma.sessionNote.update({
      where: { id: noteId },
      data,
      select: { id: true, updated_at: true },
    });

    await this.log(patientId, ownerId, "update", audit, {
      entity: "session_note",
      note_id: noteId,
      fields: Object.keys(dto),
    });

    return { id: updated.id, updated_at: updated.updated_at.toISOString() };
  }

  /**
   * Archiva (soft-delete) una nota del clínico.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param noteId id de la nota
   * @param audit contexto de auditoría
   * @returns id y fecha de archivado
   * @throws NotFoundException si la nota no existe o no es del clínico
   */
  async archive(
    ownerId: string,
    patientId: string,
    noteId: string,
    audit: AuditContext,
  ): Promise<{ id: string; archived_at: string }> {
    await this.assertNoteOwned(ownerId, patientId, noteId, audit);

    const archived = await this.prisma.sessionNote.update({
      where: { id: noteId },
      data: { archived_at: new Date() },
      select: { id: true, archived_at: true },
    });

    await this.log(patientId, ownerId, "archive", audit, {
      entity: "session_note",
      note_id: noteId,
    });

    return {
      id: archived.id,
      archived_at: (archived.archived_at as Date).toISOString(),
    };
  }

  /**
   * Verifica que la nota exista, pertenezca al paciente indicado y al clínico.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param noteId id de la nota
   * @param audit contexto de auditoría
   * @throws NotFoundException si no cumple
   */
  private async assertNoteOwned(
    ownerId: string,
    patientId: string,
    noteId: string,
    audit: AuditContext,
  ): Promise<void> {
    const n = await this.prisma.sessionNote.findUnique({
      where: { id: noteId },
      select: { owner_user_id: true, med_patient_id: true },
    });
    if (
      n === null ||
      n.owner_user_id !== ownerId ||
      n.med_patient_id !== patientId
    ) {
      await this.log(patientId, ownerId, "access_denied", audit, {
        entity: "session_note",
        note_id: noteId,
      });
      throw new NotFoundException("Nota no encontrada.");
    }
  }

  /** Mapea una fila a SessionNoteSummary (fechas a ISO). */
  private toSummary(r: {
    id: string;
    med_patient_id: string;
    session_date: Date;
    note_type: SessionNoteType;
    diagnosis_code: string | null;
    diagnosis_title: string | null;
    risk_level: SuicideRiskLevel | null;
    risk_ideation: boolean | null;
    risk_plan: boolean | null;
    risk_previous_attempt: boolean | null;
    archived_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }): SessionNoteSummary {
    return {
      id: r.id,
      med_patient_id: r.med_patient_id,
      session_date: r.session_date.toISOString(),
      note_type: r.note_type,
      diagnosis_code: r.diagnosis_code,
      diagnosis_title: r.diagnosis_title,
      risk_level: r.risk_level,
      risk_ideation: r.risk_ideation,
      risk_plan: r.risk_plan,
      risk_previous_attempt: r.risk_previous_attempt,
      archived_at: r.archived_at?.toISOString() ?? null,
      created_at: r.created_at.toISOString(),
      updated_at: r.updated_at.toISOString(),
    };
  }

  /**
   * Escribe una entrada de auditoría en patient_access_logs (best-effort).
   *
   * @param patientId id del paciente
   * @param actorId auth.uid del actor
   * @param action acción auditada (create|view|update|archive|access_denied)
   * @param audit contexto (ip, user-agent)
   * @param meta detalle NO sensible (entity, note_id, nombres de campos)
   */
  private async log(
    patientId: string,
    actorId: string,
    action: "create" | "view" | "update" | "archive" | "access_denied",
    audit: AuditContext,
    meta?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.prisma.patientAccessLog.create({
        data: {
          med_patient_id: patientId,
          actor_user_id: actorId,
          action,
          ip: audit.ip ?? null,
          user_agent: audit.userAgent ?? null,
          meta: (meta ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`No se pudo escribir auditoría de nota (${action}): ${msg}`);
    }
  }
}
