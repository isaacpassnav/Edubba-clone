/**
 * ProposalsController — endpoints de las propuestas de fármaco (revisión tipo PR).
 *
 * Capas de autorización (igual que AdminController):
 *   1. SupabaseAuthGuard (autenticidad del JWT).
 *   2. Guard de rol por endpoint:
 *      - ReviewerGuard (is_admin OR is_reviewer): crear propuesta, ver "mis propuestas".
 *      - AdminGuard (is_admin): listar la cola y resolver (aprobar/rechazar).
 *
 * VALIDACIÓN con zod (misma decisión que AdminController).
 *
 * PREFIJO: /api/admin. Rutas resultantes:
 *   POST /api/admin/proposals              (revisor — crea/actualiza propuesta)
 *   GET  /api/admin/proposals/mine         (revisor — sus propuestas)
 *   GET  /api/admin/proposals              (admin — cola, ?status=pending)
 *   POST /api/admin/proposals/:id/resolve  (admin — aprobar/rechazar)
 */

import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import type {
  CreateDrugProposalRequest,
  DrugProposalItem,
  DrugProposalStatus,
  ResolveDrugProposalRequest,
} from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { AdminGuard, ReviewerGuard } from "./admin.guards";
import { ProposalsService } from "./proposals.service";

// ── Schemas zod ───────────────────────────────────────────────────────────────

/** Frecuencia de efecto adverso (modelo estructurado CIMA). */
const frequencySchema = z.enum([
  "muy_frecuente",
  "frecuente",
  "poco_frecuente",
  "rara",
  "muy_rara",
  "desconocida",
]);

/** Schema de DrugFichaContent (contenido editable de una ficha). */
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
  // Modelo ESTRUCTURADO (CIMA) — opcional. El editor del revisor lo envía.
  adverse_effect_groups: z
    .array(
      z.object({
        system: z.string(),
        effects: z.array(
          z.object({
            description: z.string(),
            frequency: frequencySchema,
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
 * Schema de creación de propuesta.
 * El refinement garantiza coherencia entre `kind` y los campos que aplican.
 */
const createProposalSchema = z
  .object({
    kind: z.enum(["edit", "new_drug"]),
    drug_id: z.string().trim().min(1).max(128).nullable(),
    proposed_generic_name: z.string().trim().min(1).max(200).nullable(),
    content: fichaContentSchema,
    reviewer_note: z.string().trim().max(2000).nullable(),
  })
  .refine((d) => d.kind !== "edit" || d.drug_id !== null, {
    message: "Una propuesta 'edit' requiere 'drug_id'.",
    path: ["drug_id"],
  })
  .refine((d) => d.kind !== "new_drug" || d.proposed_generic_name !== null, {
    message: "Una propuesta 'new_drug' requiere 'proposed_generic_name'.",
    path: ["proposed_generic_name"],
  });

/** Schema de resolución por el admin. */
const resolveProposalSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  admin_note: z.string().trim().max(2000).nullable(),
});

/** Valores válidos del filtro ?status de la cola. */
const VALID_PROPOSAL_STATUSES: readonly DrugProposalStatus[] = [
  "pending",
  "approved",
  "rejected",
];

/**
 * Valida un body con un schema zod y lanza 422 si falla.
 *
 * @param schema schema zod
 * @param body body crudo
 * @returns body validado y tipado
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

/**
 * Normaliza y valida el filtro ?status de la cola.
 *
 * @param raw valor crudo del query string
 * @returns DrugProposalStatus o undefined
 * @throws UnprocessableEntityException si el valor es inválido
 */
function parseProposalStatus(
  raw: string | undefined,
): DrugProposalStatus | undefined {
  if (raw === undefined || raw.trim().length === 0) return undefined;
  if (!(VALID_PROPOSAL_STATUSES as readonly string[]).includes(raw)) {
    throw new UnprocessableEntityException(
      `status inválido: "${raw}". Permitidos: ${VALID_PROPOSAL_STATUSES.join(", ")}.`,
    );
  }
  return raw as DrugProposalStatus;
}

// ── Controller ──────────────────────────────────────────────────────────────

@ApiTags("admin")
@Controller("admin/proposals")
@UseGuards(SupabaseAuthGuard)
export class ProposalsController {
  constructor(private readonly proposalsService: ProposalsService) {}

  /**
   * Crea o actualiza la propuesta del revisor sobre un fármaco (o uno nuevo).
   * Accesible para revisores y admins (ReviewerGuard).
   *
   * @param rawBody CreateDrugProposalRequest (validado con zod)
   * @param auth claims del usuario autenticado (reviewer_id + label)
   * @returns la propuesta creada/actualizada
   */
  @Post()
  @UseGuards(ReviewerGuard)
  @ApiOperation({
    summary: "Crea o actualiza la propuesta del revisor sobre un fármaco.",
  })
  async create(
    @Body() rawBody: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<DrugProposalItem> {
    const body = validateBody<CreateDrugProposalRequest>(
      createProposalSchema,
      rawBody,
    );
    const label = auth.full_name ?? auth.email;
    return this.proposalsService.createOrUpdate(auth.id, label, body);
  }

  /**
   * Lista las propuestas creadas por el propio revisor.
   * Accesible para revisores y admins (ReviewerGuard).
   *
   * @param auth claims del usuario autenticado
   * @returns sus propuestas ordenadas por fecha DESC
   */
  @Get("mine")
  @UseGuards(ReviewerGuard)
  @ApiOperation({ summary: "Lista las propuestas creadas por el revisor actual." })
  async listMine(
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<DrugProposalItem[]> {
    return this.proposalsService.listMine(auth.id);
  }

  /**
   * Lista la cola de propuestas para el super admin, filtrable por status.
   * Solo super admin (AdminGuard).
   *
   * @param status filtro opcional (pending|approved|rejected)
   * @returns propuestas ordenadas por fecha DESC
   */
  @Get()
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      "Lista la cola de propuestas. Solo super admin. Filtro: ?status=pending|approved|rejected",
  })
  async list(
    @Query("status") status: string | undefined,
  ): Promise<DrugProposalItem[]> {
    return this.proposalsService.list(parseProposalStatus(status));
  }

  /**
   * Resuelve una propuesta: la aprueba (aplica al fármaco) o la rechaza.
   * Solo super admin (AdminGuard).
   *
   * @param id id de la propuesta
   * @param rawBody ResolveDrugProposalRequest (validado con zod)
   * @param auth claims del admin que resuelve
   * @returns la propuesta actualizada
   */
  @Post(":id/resolve")
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary:
      "Aprueba (aplica al fármaco) o rechaza una propuesta. Solo super admin.",
  })
  async resolve(
    @Param("id") id: string,
    @Body() rawBody: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<DrugProposalItem> {
    const sanitized = id.trim();
    if (sanitized.length === 0 || sanitized.length > 64) {
      throw new NotFoundException(
        "El parámetro 'id' debe ser un string no vacío de hasta 64 caracteres.",
      );
    }
    const body = validateBody<ResolveDrugProposalRequest>(
      resolveProposalSchema,
      rawBody,
    );
    return this.proposalsService.resolve(sanitized, auth.id, body);
  }
}
