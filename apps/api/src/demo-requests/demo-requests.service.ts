/**
 * Servicio del módulo de solicitudes de prueba (demo-requests).
 *
 * Responsabilidades:
 *   1. Insertar un nuevo lead en la tabla `demo_requests`.
 *   2. Enviar aviso al admin (best-effort, sin bloquear la respuesta al cliente).
 *   3. Listar leads para el panel de administración (con filtro opcional de status).
 *   4. Actualizar el status de un lead (ciclo de vida de revisión manual).
 *
 * SEGURIDAD:
 *   - El servicio NO autentica ni autoriza; esa responsabilidad es del controlador
 *     (ThrottlerGuard para el POST público; SupabaseAuthGuard + AdminGuard para
 *     GET y PATCH).
 *   - La respuesta del POST es siempre `{ ok: true }` — no se filtra si un email
 *     ya existe, para no revelar qué emails están en la base de datos.
 *   - email/full_name provienen del body validado por zod NUNCA de queryParams
 *     directos (el controlador ya pasó la validación antes de llamar al servicio).
 *   - No se loguea el email completo (PII) en el logger; solo se registra el id
 *     del lead creado.
 */

import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { DemoRequest, DemoRequestStatus } from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";
import { escapeHtml, sendAdminNotification } from "../common/mail";
import type { CreateDemoRequestDto } from "./demo-requests.dto";

// ---------------------------------------------------------------------------
// Servicio
// ---------------------------------------------------------------------------

@Injectable()
export class DemoRequestsService {
  private readonly logger = new Logger(DemoRequestsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra una nueva solicitud de prueba en la tabla `demo_requests`.
   *
   * Tras el INSERT, dispara un aviso al equipo (best-effort) sin bloquear la
   * respuesta al cliente. Un fallo de correo NUNCA genera un error HTTP.
   *
   * @param dto datos validados del body (email, full_name, profession?, message?)
   * @returns `{ ok: true }` — no filtra datos del lead para no revelar PII
   * @throws InternalServerErrorException propagado por Prisma si la DB no responde
   */
  async create(dto: CreateDemoRequestDto): Promise<{ ok: true }> {
    // Inserción del lead. status omitido: Prisma aplica el default 'pendiente'.
    const lead = await this.prisma.demoRequest.create({
      data: {
        email: dto.email,
        full_name: dto.full_name,
        profession: dto.profession ?? null,
        message: dto.message ?? null,
      },
      // Seleccionamos solo el id para el log; no devolvemos PII en la respuesta.
      select: { id: true },
    });

    this.logger.log(`Solicitud de prueba registrada (id=${lead.id})`);

    // Aviso al equipo (best-effort). Un fallo de Resend no debe impedir que el
    // lead quede guardado en BD. Captura defensiva de cualquier excepción
    // inesperada que sendAdminNotification no absorbiera internamente.
    try {
      await sendAdminNotification({
        subject: "Nueva solicitud de prueba — Edubba",
        text: [
          "Nueva solicitud de prueba recibida",
          "",
          `Nombre:    ${dto.full_name}`,
          `Email:     ${dto.email}`,
          `Profesión: ${dto.profession ?? "(no indicada)"}`,
          `Mensaje:   ${dto.message ?? "(sin mensaje)"}`,
        ].join("\n"),
        html: [
          `<p><strong>Nueva solicitud de prueba — Edubba</strong></p>`,
          `<table cellpadding="4" style="border-collapse:collapse">`,
          `  <tr><td><strong>Nombre</strong></td><td>${escapeHtml(dto.full_name)}</td></tr>`,
          `  <tr><td><strong>Email</strong></td><td>${escapeHtml(dto.email)}</td></tr>`,
          `  <tr><td><strong>Profesión</strong></td><td>${escapeHtml(dto.profession ?? "(no indicada)")}</td></tr>`,
          `  <tr><td><strong>Mensaje</strong></td><td>${escapeHtml(dto.message ?? "(sin mensaje)")}</td></tr>`,
          `</table>`,
          `<p>Revisar en: <a href="https://edubba.io/admin/demo-requests">/admin/demo-requests</a></p>`,
        ].join("\n"),
      });
    } catch (err) {
      // Solo ocurre si sendAdminNotification lanza inesperadamente (no debería:
      // la función ya absorbe internamente). Captura defensiva.
      const msg = err instanceof Error ? err.message : "Error desconocido";
      this.logger.warn(
        `sendAdminNotification lanzó inesperadamente (ignorado): ${msg}`,
      );
    }

    return { ok: true };
  }

  /**
   * Lista las solicitudes de prueba para el panel de administración.
   *
   * Devuelve hasta 200 filas ordenadas por `created_at` DESC. Acepta un filtro
   * opcional por `status`. El límite de 200 es suficiente para la cola inicial;
   * si se necesita paginación en el futuro, se añade cursor aquí.
   *
   * @param status filtro opcional por estado del lead
   * @returns array de solicitudes (todos los campos del lead)
   */
  async list(status?: DemoRequestStatus): Promise<DemoRequest[]> {
    const rows = await this.prisma.demoRequest.findMany({
      where: status !== undefined ? { status } : {},
      orderBy: { created_at: "desc" },
      take: 200,
      select: {
        id: true,
        email: true,
        full_name: true,
        profession: true,
        message: true,
        status: true,
        created_at: true,
      },
    });

    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      full_name: row.full_name,
      profession: row.profession,
      message: row.message,
      // Cast seguro: los únicos valores que entran en la tabla son los 4 del
      // enum DemoRequestStatus, validados por zod en la capa del controlador.
      status: row.status as DemoRequestStatus,
      created_at: row.created_at.toISOString(),
    }));
  }

  /**
   * Actualiza el estado de una solicitud de prueba existente.
   *
   * Verifica la existencia del registro antes del UPDATE para devolver un
   * NotFoundException descriptivo (Prisma P2025 es menos claro).
   *
   * @param id UUID de la solicitud a actualizar (path param)
   * @param status nuevo estado del lead
   * @returns objeto con id y el nuevo status
   * @throws NotFoundException si no existe una solicitud con ese id
   */
  async updateStatus(
    id: string,
    status: DemoRequestStatus,
  ): Promise<{ id: string; status: DemoRequestStatus }> {
    // findUnique primero para 404 explícito (más descriptivo que el P2025 de Prisma).
    const existing = await this.prisma.demoRequest.findUnique({
      where: { id },
      select: { id: true },
    });

    if (existing === null) {
      throw new NotFoundException(
        `No existe una solicitud de prueba con el id "${id}".`,
      );
    }

    const updated = await this.prisma.demoRequest.update({
      where: { id },
      data: { status },
      select: { id: true, status: true },
    });

    return {
      id: updated.id,
      status: updated.status as DemoRequestStatus,
    };
  }
}
