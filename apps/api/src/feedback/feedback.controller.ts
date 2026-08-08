/**
 * Controlador del módulo de Feedback / Soporte in-app.
 *
 * ENDPOINTS:
 *   POST   /api/feedback        — usuario autenticado envía feedback (bug/sugerencia/rating).
 *   GET    /api/feedback        — admin lista todos los feedbacks (con filtros opcionales).
 *   PATCH  /api/feedback/:id    — admin actualiza el estado de un feedback.
 *
 * AUTENTICACIÓN Y AUTORIZACIÓN:
 *   - POST requiere SupabaseAuthGuard (JWT válido de cualquier usuario).
 *   - GET y PATCH requieren SupabaseAuthGuard + AdminGuard (is_admin = true en BD).
 *
 * VALIDACIÓN:
 *   El body de POST y PATCH se parsea con zod. Si el parse falla, se lanza
 *   BadRequestException con el primer error descriptivo (mismo patrón que
 *   complaints.controller.ts).
 *
 * RATE LIMITING:
 *   POST aplica un throttle moderado (20 req/min por IP). Es más permisivo que
 *   complaints (10/min) porque feedback incluye interacciones frecuentes como
 *   ratings rápidos después de usar una calculadora.
 */

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FeedbackStatus, FeedbackType } from "@prisma/client";
import { ZodError } from "zod";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { AdminGuard } from "../admin/admin.guards";
import {
  createFeedbackSchema,
  updateFeedbackStatusSchema,
} from "./feedback.dto";
import { FeedbackService } from "./feedback.service";
import type { FeedbackReceipt, FeedbackRow } from "./feedback.service";

@ApiTags("feedback")
@Controller("feedback")
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) {}

  /**
   * Registra un nuevo feedback del usuario autenticado.
   *
   * El body se valida con zod (createFeedbackSchema). Si la validación
   * falla → 400 con el primer mensaje descriptivo de zod. Si el registro
   * es exitoso → 201 con { id, created_at, status }.
   *
   * La notificación por correo es best-effort: un fallo de Resend nunca
   * genera un error HTTP al cliente.
   *
   * Rate limit: 20 req/min por IP (más permisivo que /complaints porque
   * los ratings son interacciones frecuentes tras uso de módulos).
   *
   * @param auth claims del JWT del usuario autenticado (inyectados por @CurrentAuth)
   * @param body body crudo de la petición (validado con zod internamente)
   * @param userAgent valor del header User-Agent (para diagnosticar bugs)
   * @returns constancia del feedback registrado (id, created_at, status)
   * @throws BadRequestException si el body no pasa la validación zod
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SupabaseAuthGuard)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOperation({
    summary:
      "Registra un nuevo feedback (bug/sugerencia/rating) del usuario autenticado.",
  })
  async create(
    @CurrentAuth() auth: MedexAuthClaims,
    @Body() body: unknown,
    @Headers("user-agent") userAgent: string | undefined,
  ): Promise<FeedbackReceipt> {
    const parsed = createFeedbackSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = (parsed.error as ZodError).issues[0];
      const message =
        firstIssue !== undefined
          ? firstIssue.message
          : "El cuerpo de la petición no es válido.";
      throw new BadRequestException(message);
    }

    return this.feedbackService.create(auth, parsed.data, userAgent);
  }

  /**
   * Lista los feedbacks para el panel de administración.
   *
   * Devuelve hasta 200 registros ordenados por created_at DESC. Acepta
   * query params opcionales `status` y `type` para filtrar. Valores inválidos
   * en los filtros se ignoran silenciosamente (no se filtran, devuelve todo).
   *
   * Solo accesible para super admins (AdminGuard verifica is_admin en BD).
   *
   * @param status filtro opcional por estado ('nuevo' | 'revisado')
   * @param type filtro opcional por tipo ('bug' | 'sugerencia' | 'rating')
   * @returns array de feedbacks completos (con email, user_id, user_agent)
   */
  @Get()
  @UseGuards(SupabaseAuthGuard, AdminGuard)
  @ApiOperation({
    summary:
      "Lista los feedbacks de la plataforma. Solo accesible para super admins.",
  })
  async list(
    @Query("status") status: string | undefined,
    @Query("type") type: string | undefined,
  ): Promise<FeedbackRow[]> {
    // Validamos los query params con los enums válidos.
    // Valores inesperados se omiten del filtro (no lanzamos 400 para no romper
    // el panel si hay un typo en el front: simplemente devuelve todo).
    const validStatuses: FeedbackStatus[] = ["nuevo", "revisado"];
    const validTypes: FeedbackType[] = ["bug", "sugerencia", "rating"];

    const statusFilter =
      status !== undefined && validStatuses.includes(status as FeedbackStatus)
        ? (status as FeedbackStatus)
        : undefined;

    const typeFilter =
      type !== undefined && validTypes.includes(type as FeedbackType)
        ? (type as FeedbackType)
        : undefined;

    return this.feedbackService.list({
      status: statusFilter,
      type: typeFilter,
    });
  }

  /**
   * Actualiza el estado de un feedback (nuevo → revisado o viceversa).
   *
   * El body debe contener `{ status: "nuevo" | "revisado" }`.
   * Si el id no existe → 404. Si el body es inválido → 400.
   * Solo accesible para super admins (AdminGuard).
   *
   * @param id UUID del feedback a actualizar (path param)
   * @param body body crudo con el nuevo estado (validado con zod)
   * @returns objeto con id y el nuevo status
   * @throws BadRequestException si el body no es válido
   * @throws NotFoundException si no existe un feedback con ese id
   */
  @Patch(":id")
  @UseGuards(SupabaseAuthGuard, AdminGuard)
  @ApiOperation({
    summary:
      "Actualiza el estado de un feedback (nuevo/revisado). Solo admins.",
  })
  async updateStatus(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<{ id: string; status: FeedbackStatus }> {
    const parsed = updateFeedbackStatusSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = (parsed.error as ZodError).issues[0];
      const message =
        firstIssue !== undefined
          ? firstIssue.message
          : "El campo 'status' debe ser 'nuevo' o 'revisado'.";
      throw new BadRequestException(message);
    }

    return this.feedbackService.updateStatus(id, parsed.data.status);
  }
}
