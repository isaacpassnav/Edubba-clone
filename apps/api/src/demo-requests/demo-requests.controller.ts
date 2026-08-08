/**
 * Controlador del módulo de solicitudes de prueba (demo-requests).
 *
 * ENDPOINTS:
 *   POST   /api/demo-requests      — PÚBLICO (sin auth). Captura un lead.
 *   GET    /api/demo-requests      — admin. Lista solicitudes con filtro opcional.
 *   PATCH  /api/demo-requests/:id  — admin. Actualiza el status de un lead.
 *
 * AUTENTICACIÓN Y AUTORIZACIÓN:
 *   - POST es PÚBLICO (sin SupabaseAuthGuard) porque el formulario se muestra a
 *     visitantes que aún no tienen cuenta. Misma razón que /api/complaints.
 *   - GET y PATCH requieren SupabaseAuthGuard + AdminGuard (is_admin = true en BD).
 *
 * RATE LIMITING:
 *   POST aplica un throttle estricto de 5 req/min por IP. Es más restrictivo que
 *   complaints (10/min) porque el formulario de demo es un objetivo común para
 *   spam de leads falsos; 5 envíos legítimos por minuto desde la misma IP
 *   es ya un caso extremo.
 *
 * VALIDACIÓN:
 *   El body de POST y PATCH se parsea con zod. Si el parse falla, se lanza
 *   BadRequestException con el primer error descriptivo (patrón del proyecto).
 *
 * RESPUESTA DEL POST:
 *   Siempre `{ ok: true }` — no se filtra el id ni datos del lead para no
 *   revelar si un email ya estaba registrado.
 */

import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
import { ZodError } from "zod";
import type { DemoRequest, DemoRequestStatus } from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { AdminGuard } from "../admin/admin.guards";
import {
  createDemoRequestSchema,
  updateDemoRequestStatusSchema,
} from "./demo-requests.dto";
import { DemoRequestsService } from "./demo-requests.service";

/** Valores válidos de DemoRequestStatus para el filtro de la query. */
const VALID_STATUSES: readonly DemoRequestStatus[] = [
  "pendiente",
  "contactado",
  "aprobado",
  "rechazado",
];

@ApiTags("demo-requests")
@Controller("demo-requests")
export class DemoRequestsController {
  constructor(private readonly demoRequestsService: DemoRequestsService) {}

  /**
   * Registra una nueva solicitud de prueba (formulario público "Solicita tu prueba").
   *
   * Endpoint PÚBLICO (sin autenticación). El body se valida con zod; si la
   * validación falla → 400 con el primer mensaje descriptivo. Si el registro es
   * exitoso → 201 `{ ok: true }` (no devuelve datos del lead por privacidad).
   *
   * Rate limit: 5 req/min por IP. Más estricto que /complaints (10/min) porque
   * un formulario de captación de leads es un objetivo frecuente de spam automatizado.
   *
   * @param body body crudo de la petición (validado con zod internamente)
   * @returns `{ ok: true }` si el lead fue registrado correctamente
   * @throws BadRequestException si el body no pasa la validación zod
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiOperation({
    summary:
      "Captura un lead del formulario 'Solicita tu prueba'. Endpoint público. " +
      "Responde { ok: true } sin exponer datos del lead.",
  })
  async create(@Body() body: unknown): Promise<{ ok: true }> {
    const parsed = createDemoRequestSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = (parsed.error as ZodError).issues[0];
      const message =
        firstIssue !== undefined
          ? firstIssue.message
          : "El cuerpo de la petición no es válido.";
      throw new BadRequestException(message);
    }

    return this.demoRequestsService.create(parsed.data);
  }

  /**
   * Lista las solicitudes de prueba para el panel de administración.
   *
   * Acepta el query param opcional `?status=` para filtrar por estado. Valores
   * no reconocidos se ignoran (devuelve todo sin filtrar), para no romper el panel
   * ante un typo en el front. Solo accesible para super admins (AdminGuard).
   *
   * @param status filtro opcional por estado del lead
   * @returns array de solicitudes de prueba (todos los campos)
   */
  @Get()
  @UseGuards(SupabaseAuthGuard, AdminGuard)
  @ApiOperation({
    summary:
      "Lista las solicitudes de prueba. Solo accesible para super admins.",
  })
  async list(
    @Query("status") status: string | undefined,
  ): Promise<DemoRequest[]> {
    // Filtramos el query param contra los valores válidos. Un valor inesperado
    // (ej. typo del front) no lanza 400: simplemente se omite el filtro y se
    // devuelve todo. Mismo patrón que feedback.controller.ts.
    const statusFilter =
      status !== undefined && VALID_STATUSES.includes(status as DemoRequestStatus)
        ? (status as DemoRequestStatus)
        : undefined;

    return this.demoRequestsService.list(statusFilter);
  }

  /**
   * Actualiza el status de una solicitud de prueba.
   *
   * El body debe contener `{ status: "pendiente" | "contactado" | "aprobado" | "rechazado" }`.
   * Si el id no existe → 404. Si el body es inválido → 400.
   * Solo accesible para super admins (AdminGuard).
   *
   * @param id UUID del lead a actualizar (path param)
   * @param body body crudo con el nuevo estado (validado con zod)
   * @returns objeto con id y el nuevo status
   * @throws BadRequestException si el body no es válido
   * @throws NotFoundException si no existe un lead con ese id
   */
  @Patch(":id")
  @UseGuards(SupabaseAuthGuard, AdminGuard)
  @ApiOperation({
    summary:
      "Actualiza el estado de una solicitud de prueba. Solo admins.",
  })
  async updateStatus(
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<{ id: string; status: DemoRequestStatus }> {
    const parsed = updateDemoRequestStatusSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = (parsed.error as ZodError).issues[0];
      const message =
        firstIssue !== undefined
          ? firstIssue.message
          : "El campo 'status' debe ser 'pendiente', 'contactado', 'aprobado' o 'rechazado'.";
      throw new BadRequestException(message);
    }

    return this.demoRequestsService.updateStatus(id, parsed.data.status);
  }
}
