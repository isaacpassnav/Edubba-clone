/**
 * Servicio del módulo de Feedback / Soporte in-app.
 *
 * Responsabilidades:
 *   1. Insertar un nuevo registro de feedback en la tabla `feedback`.
 *   2. Disparar la notificación por correo (best-effort, sin bloquear el 201).
 *   3. Listar feedback para el panel de administración (hasta 200 filas).
 *   4. Actualizar el estado de un feedback (nuevo → revisado o viceversa).
 *
 * SEGURIDAD:
 *   - user_id y email provienen SIEMPRE del JWT verificado (MedexAuthClaims),
 *     nunca del body del request. Esto previene que un usuario inyecte un
 *     user_id o email que no le pertenece.
 *   - La notificación por correo es best-effort: un fallo de Resend no impide
 *     que el INSERT se complete exitosamente.
 *   - Este servicio no autentica ni autoriza; esa responsabilidad es del
 *     controlador (SupabaseAuthGuard + AdminGuard).
 */

import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { FeedbackStatus, FeedbackType } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { MedexAuthClaims } from "../auth/jwt.util";
import type { CreateFeedbackDto } from "./feedback.dto";
import { notifyNewFeedback } from "./feedback.email";

// ---------------------------------------------------------------------------
// Tipos de retorno
// ---------------------------------------------------------------------------

/**
 * Respuesta mínima devuelta al usuario tras crear un feedback.
 * Evita exponer campos internos (user_agent, email, user_id).
 */
export interface FeedbackReceipt {
  id: string;
  created_at: string;
  status: FeedbackStatus;
}

/**
 * Fila completa de feedback devuelta al admin en el panel de revisión.
 */
export interface FeedbackRow {
  id: string;
  type: FeedbackType;
  rating: number | null;
  message: string | null;
  route: string | null;
  email: string | null;
  user_id: string;
  user_agent: string | null;
  status: FeedbackStatus;
  created_at: string;
}

/**
 * Opciones de filtro para la query de listado del admin.
 */
export interface ListFeedbackOptions {
  /** Filtrar por estado (nuevo | revisado). Opcional. */
  status?: FeedbackStatus;
  /** Filtrar por tipo (bug | sugerencia | rating). Opcional. */
  type?: FeedbackType;
}

// ---------------------------------------------------------------------------
// Servicio
// ---------------------------------------------------------------------------

@Injectable()
export class FeedbackService {
  private readonly logger = new Logger(FeedbackService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra un nuevo feedback del usuario autenticado.
   *
   * user_id y email se toman del JWT (auth), no del body — así el usuario
   * no puede suplantar a otro. El user_agent se pasa como argumento opcional
   * (el controlador lo lee del header `user-agent` de la petición).
   *
   * Tras el INSERT, dispara la notificación por correo de forma best-effort
   * (await dentro de try/catch) sin bloquear la respuesta al cliente.
   *
   * @param auth claims verificados del JWT del usuario
   * @param dto datos validados del body (tipo, rating, mensaje, ruta)
   * @param userAgent valor del header `user-agent` del request (opcional)
   * @returns constancia del feedback (id, created_at ISO, status)
   */
  async create(
    auth: MedexAuthClaims,
    dto: CreateFeedbackDto,
    userAgent?: string,
  ): Promise<FeedbackReceipt> {
    this.logger.log(
      `Registrando feedback tipo=${dto.type} de user=${auth.id}`,
    );

    const feedback = await this.prisma.feedback.create({
      data: {
        type: dto.type as FeedbackType,
        // rating null cuando type !== "rating" (la validación zod ya lo garantiza).
        rating: dto.rating ?? null,
        message: dto.message ?? null,
        route: dto.route ?? null,
        user_id: auth.id,
        email: auth.email,
        user_agent: userAgent ?? null,
        // status omitido: Prisma aplica el default 'nuevo' del schema.
      },
      select: {
        id: true,
        created_at: true,
        status: true,
      },
    });

    // Notificación best-effort: un fallo de correo no debe propagar el error.
    // Usamos await dentro de try/catch para que el logger capture el motivo del
    // fallo, pero la respuesta al cliente ya fue construida antes del catch.
    try {
      await notifyNewFeedback({
        type: dto.type,
        rating: dto.rating,
        message: dto.message,
        route: dto.route,
        authorEmail: auth.email,
        createdAt: feedback.created_at.toISOString(),
      });
    } catch (err) {
      // Esto solo ocurriría si notifyNewFeedback lanza de forma inesperada
      // (no debería: la función ya absorbe internamente). Captura defensiva.
      const msg = err instanceof Error ? err.message : "Error desconocido";
      this.logger.warn(
        `notifyNewFeedback lanzó inesperadamente (ignorado): ${msg}`,
      );
    }

    return {
      id: feedback.id,
      created_at: feedback.created_at.toISOString(),
      status: feedback.status,
    };
  }

  /**
   * Lista los registros de feedback para el panel de administración.
   *
   * Devuelve hasta 200 filas ordenadas por created_at DESC. Soporta filtros
   * opcionales por status y/o type. El límite de 200 es suficiente para el
   * panel: si se necesita paginación en el futuro, se añade cursor aquí.
   *
   * @param opts filtros opcionales (status, type)
   * @returns array de registros de feedback (completos, incluyendo email/user_id)
   */
  async list(opts: ListFeedbackOptions): Promise<FeedbackRow[]> {
    const rows = await this.prisma.feedback.findMany({
      where: {
        ...(opts.status !== undefined ? { status: opts.status } : {}),
        ...(opts.type !== undefined ? { type: opts.type } : {}),
      },
      orderBy: { created_at: "desc" },
      take: 200,
      select: {
        id: true,
        type: true,
        rating: true,
        message: true,
        route: true,
        email: true,
        user_id: true,
        user_agent: true,
        status: true,
        created_at: true,
      },
    });

    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      rating: row.rating,
      message: row.message,
      route: row.route,
      email: row.email,
      user_id: row.user_id,
      user_agent: row.user_agent,
      status: row.status,
      created_at: row.created_at.toISOString(),
    }));
  }

  /**
   * Actualiza el estado de un feedback existente.
   *
   * Solo permite los valores del enum FeedbackStatus (validado en el DTO).
   * Lanza NotFoundException si el id no existe.
   *
   * @param id UUID del feedback a actualizar
   * @param status nuevo estado ('nuevo' | 'revisado')
   * @returns objeto con id y el nuevo status
   * @throws NotFoundException si no existe un feedback con ese id
   */
  async updateStatus(
    id: string,
    status: FeedbackStatus,
  ): Promise<{ id: string; status: FeedbackStatus }> {
    // findUnique primero para devolver un 404 explícito (Prisma lanza P2025 en
    // update sobre registro inexistente, pero el mensaje es menos descriptivo).
    const existing = await this.prisma.feedback.findUnique({
      where: { id },
      select: { id: true },
    });

    if (existing === null) {
      throw new NotFoundException(
        `No existe un feedback con el id "${id}".`,
      );
    }

    const updated = await this.prisma.feedback.update({
      where: { id },
      data: { status },
      select: { id: true, status: true },
    });

    return { id: updated.id, status: updated.status };
  }
}
