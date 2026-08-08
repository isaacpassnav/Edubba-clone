/**
 * Servicio de Mediciones de escalas (EHR-lite Fase 2 Parte 3 — seguimiento).
 *
 * Reusa el modelo de seguridad de pacientes/notas:
 *   - TODA operación verifica que el PACIENTE pertenece al clínico (404 cruzado).
 *   - SOLO la `note` se cifra (AES-256-GCM); score/scale_id/severity/measured_at
 *     quedan en claro (estructurados, para graficar/ordenar).
 *   - Audita en `patient_access_logs` con meta { entity: "scale_measurement" }.
 */

import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type {
  CreateScaleMeasurementInput,
  ScaleMeasurementDetail,
  ScaleMeasurementSummary,
  UpdateScaleMeasurementInput,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";
import { decryptNullable, encryptNullable } from "./patient-crypto";
import type { AuditContext } from "./patients.service";

@Injectable()
export class ScaleMeasurementsService {
  private readonly logger = new Logger(ScaleMeasurementsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Verifica que el paciente exista y sea del clínico; si no, 404 + log.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param audit contexto de auditoría
   * @throws NotFoundException si no existe o no es del clínico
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
   * Registra una medición de escala para un paciente del clínico.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param dto datos validados de la medición
   * @param audit contexto de auditoría
   * @returns resumen mínimo de la medición creada
   */
  async create(
    ownerId: string,
    patientId: string,
    dto: CreateScaleMeasurementInput,
    audit: AuditContext,
  ): Promise<{ id: string; created_at: string }> {
    await this.assertPatientOwned(ownerId, patientId, audit);

    const m = await this.prisma.scaleMeasurement.create({
      data: {
        med_patient_id: patientId,
        owner_user_id: ownerId,
        scale_id: dto.scale_id,
        scale_name: dto.scale_name ?? null,
        score: dto.score,
        max_score: dto.max_score ?? null,
        severity: dto.severity ?? null,
        measured_at: new Date(dto.measured_at),
        note_enc: encryptNullable(dto.note),
      },
      select: { id: true, created_at: true },
    });

    await this.log(patientId, ownerId, "create", audit, {
      entity: "scale_measurement",
      measurement_id: m.id,
      scale_id: dto.scale_id,
    });

    this.logger.log(`Medición creada: ${m.id} (paciente ${patientId}, ${dto.scale_id})`);
    return { id: m.id, created_at: m.created_at.toISOString() };
  }

  /**
   * Lista las mediciones de un paciente del clínico (sin descifrar la nota),
   * ordenadas por fecha ascendente (para graficar evolución).
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param scaleId filtro opcional por escala (para la gráfica de una escala)
   * @param includeArchived si `true`, incluye las archivadas
   * @param audit contexto de auditoría
   * @returns resúmenes de mediciones (sin la nota)
   */
  async list(
    ownerId: string,
    patientId: string,
    scaleId: string | undefined,
    includeArchived: boolean,
    audit: AuditContext,
  ): Promise<ScaleMeasurementSummary[]> {
    await this.assertPatientOwned(ownerId, patientId, audit);

    const rows = await this.prisma.scaleMeasurement.findMany({
      where: {
        med_patient_id: patientId,
        owner_user_id: ownerId,
        ...(scaleId !== undefined ? { scale_id: scaleId } : {}),
        ...(includeArchived ? {} : { archived_at: null }),
      },
      orderBy: { measured_at: "asc" },
      take: 1000,
      select: {
        id: true,
        med_patient_id: true,
        scale_id: true,
        scale_name: true,
        score: true,
        max_score: true,
        severity: true,
        measured_at: true,
        archived_at: true,
        created_at: true,
        updated_at: true,
      },
    });

    return rows.map((r) => this.toSummary(r));
  }

  /**
   * Devuelve el detalle (con la nota descifrada) de una medición del clínico.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param measurementId id de la medición
   * @param audit contexto de auditoría
   * @returns la medición con la nota descifrada
   * @throws NotFoundException si no existe o no es del clínico
   */
  async getById(
    ownerId: string,
    patientId: string,
    measurementId: string,
    audit: AuditContext,
  ): Promise<ScaleMeasurementDetail> {
    await this.assertPatientOwned(ownerId, patientId, audit);

    const m = await this.prisma.scaleMeasurement.findUnique({
      where: { id: measurementId },
      select: {
        id: true,
        med_patient_id: true,
        owner_user_id: true,
        scale_id: true,
        scale_name: true,
        score: true,
        max_score: true,
        severity: true,
        measured_at: true,
        note_enc: true,
        archived_at: true,
        created_at: true,
        updated_at: true,
      },
    });

    if (
      m === null ||
      m.owner_user_id !== ownerId ||
      m.med_patient_id !== patientId
    ) {
      await this.log(patientId, ownerId, "access_denied", audit, {
        entity: "scale_measurement",
        measurement_id: measurementId,
      });
      throw new NotFoundException("Medición no encontrada.");
    }

    await this.log(patientId, ownerId, "view", audit, {
      entity: "scale_measurement",
      measurement_id: measurementId,
    });

    return {
      ...this.toSummary(m),
      note: decryptNullable(m.note_enc),
    };
  }

  /**
   * Edita una medición del clínico (re-cifra la nota si cambia).
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param measurementId id de la medición
   * @param dto campos a actualizar (parcial)
   * @param audit contexto de auditoría
   * @returns id y nueva fecha de actualización
   * @throws NotFoundException si no existe o no es del clínico
   */
  async update(
    ownerId: string,
    patientId: string,
    measurementId: string,
    dto: UpdateScaleMeasurementInput,
    audit: AuditContext,
  ): Promise<{ id: string; updated_at: string }> {
    await this.assertMeasurementOwned(ownerId, patientId, measurementId, audit);

    const data: Prisma.ScaleMeasurementUpdateInput = {};
    if (dto.scale_id !== undefined) data.scale_id = dto.scale_id;
    if (dto.scale_name !== undefined) data.scale_name = dto.scale_name ?? null;
    if (dto.score !== undefined) data.score = dto.score;
    if (dto.max_score !== undefined) data.max_score = dto.max_score ?? null;
    if (dto.severity !== undefined) data.severity = dto.severity ?? null;
    if (dto.measured_at !== undefined) data.measured_at = new Date(dto.measured_at);
    if (dto.note !== undefined) data.note_enc = encryptNullable(dto.note);

    const updated = await this.prisma.scaleMeasurement.update({
      where: { id: measurementId },
      data,
      select: { id: true, updated_at: true },
    });

    await this.log(patientId, ownerId, "update", audit, {
      entity: "scale_measurement",
      measurement_id: measurementId,
      fields: Object.keys(dto),
    });

    return { id: updated.id, updated_at: updated.updated_at.toISOString() };
  }

  /**
   * Archiva (soft-delete) una medición del clínico.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param measurementId id de la medición
   * @param audit contexto de auditoría
   * @returns id y fecha de archivado
   * @throws NotFoundException si no existe o no es del clínico
   */
  async archive(
    ownerId: string,
    patientId: string,
    measurementId: string,
    audit: AuditContext,
  ): Promise<{ id: string; archived_at: string }> {
    await this.assertMeasurementOwned(ownerId, patientId, measurementId, audit);

    const archived = await this.prisma.scaleMeasurement.update({
      where: { id: measurementId },
      data: { archived_at: new Date() },
      select: { id: true, archived_at: true },
    });

    await this.log(patientId, ownerId, "archive", audit, {
      entity: "scale_measurement",
      measurement_id: measurementId,
    });

    return {
      id: archived.id,
      archived_at: (archived.archived_at as Date).toISOString(),
    };
  }

  /**
   * Verifica que la medición exista, sea del paciente indicado y del clínico.
   *
   * @param ownerId auth.uid del clínico
   * @param patientId id del paciente
   * @param measurementId id de la medición
   * @param audit contexto de auditoría
   * @throws NotFoundException si no cumple
   */
  private async assertMeasurementOwned(
    ownerId: string,
    patientId: string,
    measurementId: string,
    audit: AuditContext,
  ): Promise<void> {
    const m = await this.prisma.scaleMeasurement.findUnique({
      where: { id: measurementId },
      select: { owner_user_id: true, med_patient_id: true },
    });
    if (
      m === null ||
      m.owner_user_id !== ownerId ||
      m.med_patient_id !== patientId
    ) {
      await this.log(patientId, ownerId, "access_denied", audit, {
        entity: "scale_measurement",
        measurement_id: measurementId,
      });
      throw new NotFoundException("Medición no encontrada.");
    }
  }

  /** Mapea una fila a ScaleMeasurementSummary (fechas a ISO). */
  private toSummary(r: {
    id: string;
    med_patient_id: string;
    scale_id: string;
    scale_name: string | null;
    score: number;
    max_score: number | null;
    severity: string | null;
    measured_at: Date;
    archived_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }): ScaleMeasurementSummary {
    return {
      id: r.id,
      med_patient_id: r.med_patient_id,
      scale_id: r.scale_id,
      scale_name: r.scale_name,
      score: r.score,
      max_score: r.max_score,
      severity: r.severity,
      measured_at: r.measured_at.toISOString(),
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
   * @param action acción auditada
   * @param audit contexto (ip, user-agent)
   * @param meta detalle NO sensible (entity, measurement_id, scale_id, campos)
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
      this.logger.warn(`No se pudo escribir auditoría de medición (${action}): ${msg}`);
    }
  }
}
