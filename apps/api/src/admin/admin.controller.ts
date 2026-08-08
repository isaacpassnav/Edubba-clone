/**
 * AdminController — endpoints del panel de revisión de fichas.
 *
 * Todos los endpoints requieren autenticación (SupabaseAuthGuard) como
 * primera capa. La segunda capa de autorización son los guards de rol:
 *   - ReviewerGuard: is_admin OR is_reviewer.
 *   - AdminGuard: is_admin únicamente.
 *
 * VALIDACIÓN DE BODY con zod (no class-validator):
 *   POR QUÉ zod en lugar de class-validator:
 *   La [seguridad-hardening] del proyecto documenta un gotcha con class-validator
 *   en NestJS: los decoradores de validación se ignoran silenciosamente si
 *   ValidationPipe no está habilitado globalmente Y si el DTO no usa @Type() para
 *   transformar tipos primitivos. Con zod, la validación es explícita y falla
 *   en tiempo de ejecución con un error descriptivo sin depender de la pipe global.
 *
 * PREFIJO DE RUTA: /api/admin (definido en AppModule / bootstrap).
 * Los endpoints de este controller se montan en /admin/* relativo al prefijo.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import type {
  DrugReviewDetail,
  DrugReviewItem,
  PublishReviewRequest,
  ReviewerSuggestionRequest,
  VaccineReviewResponse,
} from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { AdminGuard } from "./admin.guards";
import { ReviewerGuard } from "./admin.guards";
import { AdminService } from "./admin.service";

// ── Schemas zod de validación de request bodies ───────────────────────────────

/**
 * Schema zod para DrugFichaContent (contenido editable de una ficha).
 * Refleja la interfaz de @medex/types sin importar la interfaz como valor
 * (las interfaces TS no existen en runtime).
 */
const fichaContentSchema = z.object({
  mechanism: z.string().nullable(),
  indications: z.array(z.string()),
  contraindications: z.array(z.string()),
  adverse_effects: z.array(
    z.object({
      description: z.string(),
      classification: z.enum(["common", "rare", "serious"]),
    }),
  ),
  posology: z.string().nullable(),
  interactions_text: z.string().nullable(),
  pregnancy_category: z.string().nullable(),
  lactation_safety: z.string().nullable(),
  // Modelo ESTRUCTURADO (CIMA) — opcional. El editor del revisor lo envía para
  // que el staging quede en el MISMO formato que producción.
  adverse_effect_groups: z
    .array(
      z.object({
        system: z.string(),
        effects: z.array(
          z.object({
            description: z.string(),
            frequency: z.enum([
              "muy_frecuente",
              "frecuente",
              "poco_frecuente",
              "rara",
              "muy_rara",
              "desconocida",
            ]),
            serious: z.boolean(),
          }),
        ),
      }),
    )
    .nullable()
    .optional(),
  posology_sections: z
    .array(z.object({ population: z.string(), text: z.string() }))
    .nullable()
    .optional(),
  pregnancy: z.string().nullable().optional(),
  lactation: z.string().nullable().optional(),
});

/**
 * Schema zod para ReviewerSuggestionRequest.
 * El médico revisor guarda su borrador + veredicto + nota.
 */
const reviewerSuggestionSchema = z.object({
  suggestion: fichaContentSchema.nullable(),
  action: z.enum(["approved", "changes", "rejected"]),
  note: z.string().nullable(),
});

/**
 * Schema zod para PublishReviewRequest.
 * El super admin elige qué versión publicar.
 * Cuando source='custom', content es requerido.
 */
const publishReviewSchema = z
  .object({
    source: z.enum(["proposed", "suggestion", "custom"]),
    content: fichaContentSchema.optional(),
  })
  .refine(
    (data) => data.source !== "custom" || data.content !== undefined,
    {
      message: "El campo 'content' es requerido cuando source='custom'.",
      path: ["content"],
    },
  );

// ── Función helper de validación zod ─────────────────────────────────────────

/**
 * Valida un body raw con un schema zod y lanza UnprocessableEntityException
 * con los errores formateados si la validación falla.
 *
 * POR QUÉ UnprocessableEntityException (422) en lugar de BadRequestException (400):
 * El body llegó con el content-type correcto y fue parseado por NestJS (400 es
 * para JSON malformado). El 422 indica que la semántica del contenido es inválida.
 *
 * @param schema schema zod a usar para la validación
 * @param body body raw recibido en el endpoint
 * @returns el body validado y tipado por zod
 * @throws UnprocessableEntityException si la validación falla
 */
function validateBody<T>(schema: z.ZodSchema<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const errors = result.error.errors
      .map((e) => `${e.path.join(".")}: ${e.message}`)
      .join("; ");
    throw new UnprocessableEntityException(
      `Validación del body fallida: ${errors}`,
    );
  }
  return result.data;
}

// ── Controller ────────────────────────────────────────────────────────────────

@ApiTags("admin")
@Controller("admin")
@UseGuards(SupabaseAuthGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  /**
   * Lista fichas en revisión del catálogo.
   *
   * Accesible para admins y revisores (ReviewerGuard).
   * El filtro `?status=pending` (default más útil) muestra las fichas pendientes.
   * Sin filtro, devuelve todas las revisiones (pending + published + rejected).
   *
   * @param status filtro opcional de status (pending|published|rejected)
   * @returns lista de DrugReviewItem ordenada por created_at DESC
   * @throws UnprocessableEntityException si status tiene un valor inválido
   */
  @Get("reviews")
  @UseGuards(ReviewerGuard)
  @ApiOperation({
    summary:
      "Lista fichas en revisión. Accesible para admins y revisores médicos. " +
      "Filtro opcional: ?status=pending|published|rejected",
  })
  async listReviews(
    @Query("status") status: string | undefined,
  ): Promise<DrugReviewItem[]> {
    return this.adminService.listReviews(status);
  }

  /**
   * Lista el calendario de vacunación para la vista del revisor/admin.
   *
   * Devuelve TODAS las entradas (published + pending) agrupadas por ciclo de vida,
   * incluyendo los campos INTERNOS de curación (med_drug_id, internal_notes,
   * ocr_flags, review_status) que el endpoint público NO expone.
   *
   * Accesible para admins y revisores (ReviewerGuard).
   *
   * @returns grupos del calendario con sus entradas y campos internos
   */
  @Get("vaccination-schedule")
  @UseGuards(ReviewerGuard)
  @ApiOperation({
    summary:
      "Calendario de vacunación para revisión: incluye notas internas, ocr_flags y med_drug_id. " +
      "Accesible para admins y revisores médicos.",
  })
  async listVaccinationSchedule(): Promise<VaccineReviewResponse> {
    return this.adminService.listVaccinationScheduleForReview();
  }

  /**
   * Devuelve el detalle completo de una revisión.
   *
   * Incluye source_en (texto en inglés original), proposed (curación ES),
   * suggestion (borrador del revisor), reviewer_flags y veredicto.
   * El admin usa este panel para comparar y decidir qué publicar.
   *
   * @param drugId UUID del fármaco
   * @returns DrugReviewDetail con todo el contenido de la revisión
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  @Get("reviews/:drugId")
  @UseGuards(ReviewerGuard)
  @ApiOperation({
    summary:
      "Detalle completo de una revisión: source_en, proposed, suggestion, flags y veredicto.",
  })
  async getReview(
    @Param("drugId") drugId: string,
  ): Promise<DrugReviewDetail> {
    const sanitized = drugId.trim();
    if (sanitized.length === 0 || sanitized.length > 128) {
      throw new NotFoundException(
        "El parámetro 'drugId' debe ser un string no vacío de hasta 128 caracteres.",
      );
    }
    return this.adminService.getReview(sanitized);
  }

  /**
   * Guarda el borrador de cambios del médico revisor.
   *
   * El revisor puede guardar su versión editada de la ficha (suggestion),
   * junto con su veredicto (approved|changes|rejected) y una nota para el admin.
   * Este endpoint NO publica ni cambia el review_status del fármaco.
   *
   * Accesible para admins y revisores (ReviewerGuard).
   *
   * @param drugId UUID del fármaco
   * @param body ReviewerSuggestionRequest (validado con zod)
   * @param auth claims del usuario autenticado (para obtener reviewer_id)
   * @throws UnprocessableEntityException si el body es inválido
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  @Put("reviews/:drugId/suggestion")
  @UseGuards(ReviewerGuard)
  @ApiOperation({
    summary:
      "Guarda el borrador del médico revisor (suggestion + veredicto + nota). NO publica.",
  })
  async saveSuggestion(
    @Param("drugId") drugId: string,
    @Body() rawBody: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<{ ok: boolean }> {
    const sanitized = drugId.trim();
    if (sanitized.length === 0 || sanitized.length > 128) {
      throw new NotFoundException(
        "El parámetro 'drugId' debe ser un string no vacío de hasta 128 caracteres.",
      );
    }

    const body = validateBody<ReviewerSuggestionRequest>(
      reviewerSuggestionSchema,
      rawBody,
    );

    await this.adminService.saveSuggestion(sanitized, auth.id, body);
    return { ok: true };
  }

  /**
   * Revierte la sugerencia del médico revisor dejando la ficha sin marca.
   *
   * Limpia suggestion, reviewer_action, reviewer_note, reviewer_at y reviewer_id.
   * NO toca proposed, source_en, status ni campos de decisión del admin.
   * Útil cuando el revisor quiere deshacer su intervención y dejar la ficha
   * en estado neutro para una revisión posterior.
   *
   * Accesible para admins y revisores (ReviewerGuard).
   *
   * @param drugId UUID del fármaco cuya sugerencia se revierte
   * @returns DrugReviewDetail actualizado (campos reviewer en null)
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  @Delete("reviews/:drugId/suggestion")
  @UseGuards(ReviewerGuard)
  @ApiOperation({
    summary:
      "Revierte la sugerencia del revisor: limpia suggestion, acción y nota. NO toca proposed ni status.",
  })
  async revertSuggestion(
    @Param("drugId") drugId: string,
  ): Promise<DrugReviewDetail> {
    const sanitized = drugId.trim();
    if (sanitized.length === 0 || sanitized.length > 128) {
      throw new NotFoundException(
        "El parámetro 'drugId' debe ser un string no vacío de hasta 128 caracteres.",
      );
    }

    return this.adminService.revertSuggestion(sanitized);
  }

  /**
   * Publica una ficha: aplica el contenido curado al fármaco y lo hace visible.
   *
   * Solo accesible para super admins (AdminGuard).
   * El admin elige qué versión publicar:
   *   - "proposed" → versión curada por IA/bot.
   *   - "suggestion" → borrador del médico revisor.
   *   - "custom" → edición propia del admin (requiere field 'content').
   *
   * La transacción actualiza Drug + DrugReview atómicamente.
   *
   * @param drugId UUID del fármaco
   * @param rawBody PublishReviewRequest (validado con zod)
   * @param auth claims del usuario autenticado (para obtener decided_by)
   * @throws UnprocessableEntityException si el body es inválido o suggestion=null y source='suggestion'
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  @Post("reviews/:drugId/publish")
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      "Publica una ficha: aplica el contenido elegido al Drug y lo hace visible públicamente. Solo super admin.",
  })
  async publishReview(
    @Param("drugId") drugId: string,
    @Body() rawBody: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<{ ok: boolean }> {
    const sanitized = drugId.trim();
    if (sanitized.length === 0 || sanitized.length > 128) {
      throw new NotFoundException(
        "El parámetro 'drugId' debe ser un string no vacío de hasta 128 caracteres.",
      );
    }

    const body = validateBody<PublishReviewRequest>(publishReviewSchema, rawBody);

    await this.adminService.publishReview(sanitized, auth.id, body);
    return { ok: true };
  }

  /**
   * Rechaza una ficha: la marca como rejected y la oculta del público.
   *
   * Solo accesible para super admins (AdminGuard).
   * El fármaco queda con review_status='rejected' → excluido de búsqueda y listas.
   * La decisión queda auditada en DrugReview con decided_at y decided_by.
   *
   * @param drugId UUID del fármaco
   * @param auth claims del usuario autenticado (para obtener decided_by)
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  @Post("reviews/:drugId/reject")
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      "Rechaza una ficha: la marca como rejected y la oculta públicamente. Solo super admin.",
  })
  async rejectReview(
    @Param("drugId") drugId: string,
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<{ ok: boolean }> {
    const sanitized = drugId.trim();
    if (sanitized.length === 0 || sanitized.length > 128) {
      throw new NotFoundException(
        "El parámetro 'drugId' debe ser un string no vacío de hasta 128 caracteres.",
      );
    }

    await this.adminService.rejectReview(sanitized, auth.id);
    return { ok: true };
  }
}
