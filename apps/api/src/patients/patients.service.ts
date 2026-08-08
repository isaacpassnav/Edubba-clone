/**
 * Servicio del módulo de Pacientes (EHR-lite, Fase 2).
 *
 * Responsabilidades:
 *   1. CRUD de pacientes del clínico autenticado (owner): crear, listar, ver,
 *      editar, archivar (soft-delete).
 *   2. Cifrar los campos personales (AES-256-GCM) antes de persistir y
 *      descifrarlos SOLO al leer la ficha del owner.
 *   3. Registrar el consentimiento informado en la misma transacción que la
 *      creación (Ley N° 29733: no hay paciente sin consentimiento).
 *   4. Escribir el log de auditoría inmutable de cada operación.
 *
 * SEGURIDAD:
 *   - `owner_user_id` proviene SIEMPRE del JWT verificado, nunca del body.
 *   - TODA query filtra por `owner_user_id` (secreto profesional). Un :id de
 *     otro clínico devuelve 404 (no 403: no se revela su existencia) y deja un
 *     log `access_denied`.
 *   - La autorización (auth + módulo mental_health) la aplican los guards del
 *     controlador; este servicio asume un usuario ya autorizado.
 */

import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Prisma, PatientSex } from "@prisma/client";
import type {
  ConsentMethod,
  CreatePatientInput,
  PatientDetail,
  PatientSummary,
  UpdatePatientInput,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";
import {
  decryptNullable,
  encryptNullable,
} from "./patient-crypto";

/** Contexto de auditoría tomado de la petición (IP, user-agent). */
export interface AuditContext {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class PatientsService {
  private readonly logger = new Logger(PatientsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Crea un paciente + su consentimiento + logs de auditoría en UNA transacción.
   *
   * @param ownerId auth.uid del clínico dueño (del JWT)
   * @param dto datos validados del paciente, incluyendo el bloque `consent`
   * @param audit contexto de auditoría (ip, user-agent)
   * @returns resumen mínimo del paciente creado
   */
  async create(
    ownerId: string,
    dto: CreatePatientInput,
    audit: AuditContext,
  ): Promise<{ id: string; display_alias: string; created_at: string }> {
    // Hash del texto consentido: prueba de qué versión aceptó (no el texto en claro).
    const consentHash = createHash("sha256")
      .update(dto.consent.consent_version)
      .digest("hex");

    const created = await this.prisma.$transaction(async (tx) => {
      const patient = await tx.patient.create({
        data: {
          owner_user_id: ownerId,
          display_alias: dto.display_alias,
          full_name_enc: encryptNullable(dto.full_name),
          birth_date_enc: encryptNullable(dto.birth_date),
          allergies_enc: encryptNullable(dto.allergies),
          chronic_conditions_enc: encryptNullable(dto.chronic_conditions),
          active_medication_enc: encryptNullable(dto.active_medication),
          notes_enc: encryptNullable(dto.notes),
          sex: (dto.sex ?? null) as PatientSex | null,
        },
        select: { id: true, display_alias: true, created_at: true },
      });

      await tx.patientConsent.create({
        data: {
          med_patient_id: patient.id,
          owner_user_id: ownerId,
          consent_version: dto.consent.consent_version,
          consent_text_hash: consentHash,
          method: dto.consent.method as ConsentMethod,
        },
      });

      await tx.patientAccessLog.createMany({
        data: [
          { med_patient_id: patient.id, actor_user_id: ownerId, action: "create", ip: audit.ip ?? null, user_agent: audit.userAgent ?? null },
          { med_patient_id: patient.id, actor_user_id: ownerId, action: "consent_grant", ip: audit.ip ?? null, user_agent: audit.userAgent ?? null },
        ],
      });

      return patient;
    });

    this.logger.log(`Paciente creado: ${created.id} (owner ${ownerId})`);
    return {
      id: created.id,
      display_alias: created.display_alias,
      created_at: created.created_at.toISOString(),
    };
  }

  /**
   * Lista los pacientes del clínico (sin descifrar — solo campos en claro).
   *
   * @param ownerId auth.uid del clínico
   * @param includeArchived si `true`, incluye los archivados; por defecto solo activos
   * @returns array de resúmenes ordenados por actualización descendente
   */
  async list(ownerId: string, includeArchived: boolean): Promise<PatientSummary[]> {
    const rows = await this.prisma.patient.findMany({
      where: {
        owner_user_id: ownerId,
        ...(includeArchived ? {} : { archived_at: null }),
      },
      orderBy: { updated_at: "desc" },
      take: 500,
      select: {
        id: true,
        display_alias: true,
        sex: true,
        archived_at: true,
        created_at: true,
        updated_at: true,
        _count: { select: { consents: true } },
      },
    });

    return rows.map((r) => ({
      id: r.id,
      display_alias: r.display_alias,
      sex: r.sex,
      archived_at: r.archived_at?.toISOString() ?? null,
      created_at: r.created_at.toISOString(),
      updated_at: r.updated_at.toISOString(),
      has_consent: r._count.consents > 0,
    }));
  }

  /**
   * Devuelve la ficha completa de un paciente (descifrada) si pertenece al clínico.
   *
   * Si el paciente no existe o es de otro clínico, registra `access_denied` y
   * lanza 404 (no se revela la existencia de pacientes ajenos).
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param audit contexto de auditoría
   * @returns la ficha con los campos sensibles ya descifrados
   * @throws NotFoundException si no existe o no es del clínico
   */
  async getById(
    ownerId: string,
    patientId: string,
    audit: AuditContext,
  ): Promise<PatientDetail> {
    const p = await this.prisma.patient.findUnique({
      where: { id: patientId },
      select: {
        id: true,
        owner_user_id: true,
        display_alias: true,
        full_name_enc: true,
        birth_date_enc: true,
        allergies_enc: true,
        chronic_conditions_enc: true,
        active_medication_enc: true,
        notes_enc: true,
        sex: true,
        archived_at: true,
        created_at: true,
        updated_at: true,
        _count: { select: { consents: true } },
      },
    });

    // No existe, o pertenece a otro clínico → 404 + log de acceso denegado.
    if (p === null || p.owner_user_id !== ownerId) {
      await this.logAccess(patientId, ownerId, "access_denied", audit);
      throw new NotFoundException("Paciente no encontrado.");
    }

    await this.logAccess(patientId, ownerId, "view", audit);

    return {
      id: p.id,
      display_alias: p.display_alias,
      sex: p.sex,
      archived_at: p.archived_at?.toISOString() ?? null,
      created_at: p.created_at.toISOString(),
      updated_at: p.updated_at.toISOString(),
      has_consent: p._count.consents > 0,
      full_name: decryptNullable(p.full_name_enc),
      birth_date: decryptNullable(p.birth_date_enc),
      allergies: decryptNullable(p.allergies_enc),
      chronic_conditions: decryptNullable(p.chronic_conditions_enc),
      active_medication: decryptNullable(p.active_medication_enc),
      notes: decryptNullable(p.notes_enc),
    };
  }

  /**
   * Edita campos de un paciente del clínico (re-cifra los que cambian).
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param dto campos a actualizar (parcial)
   * @param audit contexto de auditoría
   * @returns id y nueva fecha de actualización
   * @throws NotFoundException si no existe o no es del clínico
   */
  async update(
    ownerId: string,
    patientId: string,
    dto: UpdatePatientInput,
    audit: AuditContext,
  ): Promise<{ id: string; updated_at: string }> {
    await this.assertOwned(ownerId, patientId, audit);

    // Construir el set solo con los campos presentes (cifrando los sensibles).
    const data: Prisma.PatientUpdateInput = {};
    if (dto.display_alias !== undefined) data.display_alias = dto.display_alias;
    if (dto.sex !== undefined) data.sex = (dto.sex ?? null) as PatientSex | null;
    if (dto.full_name !== undefined) data.full_name_enc = encryptNullable(dto.full_name);
    if (dto.birth_date !== undefined) data.birth_date_enc = encryptNullable(dto.birth_date);
    if (dto.allergies !== undefined) data.allergies_enc = encryptNullable(dto.allergies);
    if (dto.chronic_conditions !== undefined) data.chronic_conditions_enc = encryptNullable(dto.chronic_conditions);
    if (dto.active_medication !== undefined) data.active_medication_enc = encryptNullable(dto.active_medication);
    if (dto.notes !== undefined) data.notes_enc = encryptNullable(dto.notes);

    const updated = await this.prisma.patient.update({
      where: { id: patientId },
      data,
      select: { id: true, updated_at: true },
    });

    // meta = NOMBRES de campos editados (nunca valores).
    await this.logAccess(patientId, ownerId, "update", audit, {
      fields: Object.keys(dto),
    });

    return { id: updated.id, updated_at: updated.updated_at.toISOString() };
  }

  /**
   * Archiva (soft-delete) un paciente del clínico. Idempotente.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param audit contexto de auditoría
   * @returns id y fecha de archivado
   * @throws NotFoundException si no existe o no es del clínico
   */
  async archive(
    ownerId: string,
    patientId: string,
    audit: AuditContext,
  ): Promise<{ id: string; archived_at: string }> {
    await this.assertOwned(ownerId, patientId, audit);

    const archived = await this.prisma.patient.update({
      where: { id: patientId },
      data: { archived_at: new Date() },
      select: { id: true, archived_at: true },
    });

    await this.logAccess(patientId, ownerId, "archive", audit);

    return {
      id: archived.id,
      // archived_at no es null tras el update.
      archived_at: (archived.archived_at as Date).toISOString(),
    };
  }

  /**
   * Verifica que el paciente exista y pertenezca al clínico; si no, 404 + log.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param audit contexto de auditoría
   * @throws NotFoundException si no existe o no es del clínico
   */
  private async assertOwned(
    ownerId: string,
    patientId: string,
    audit: AuditContext,
  ): Promise<void> {
    const p = await this.prisma.patient.findUnique({
      where: { id: patientId },
      select: { owner_user_id: true },
    });
    if (p === null || p.owner_user_id !== ownerId) {
      await this.logAccess(patientId, ownerId, "access_denied", audit);
      throw new NotFoundException("Paciente no encontrado.");
    }
  }

  /**
   * Escribe una entrada de auditoría (best-effort: un fallo no rompe la operación).
   *
   * @param patientId id del paciente
   * @param actorId auth.uid del actor
   * @param action acción auditada
   * @param audit contexto (ip, user-agent)
   * @param meta detalle NO sensible opcional (ej. nombres de campos)
   */
  private async logAccess(
    patientId: string,
    actorId: string,
    action: "create" | "view" | "update" | "archive" | "consent_grant" | "consent_revoke" | "access_denied",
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
      this.logger.warn(`No se pudo escribir el log de auditoría (${action}): ${msg}`);
    }
  }
}
