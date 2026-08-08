/**
 * AdminService — lógica del flujo de revisión de fichas farmacológicas.
 *
 * Responsabilidades:
 * 1. `listReviews`  — lista fichas en revisión (filtro por status).
 * 2. `getReview`    — detalle de una revisión para el panel admin.
 * 3. `saveSuggestion` — guarda el borrador + veredicto del médico revisor.
 * 4. `publishReview`  — publica la ficha (aplica contenido al Drug). Transacción.
 * 5. `rejectReview`   — rechaza la ficha. Transacción.
 *
 * SEGURIDAD:
 *   - Todos los métodos reciben el userId del guard (nunca del request body).
 *   - Las transacciones de publish/reject actualizan Drug y DrugReview atómicamente.
 *   - La validación zod de los requests ocurre en el controlador antes de llamar
 *     al servicio (concern separation: controller valida, service actúa).
 *
 * NOTA sobre Prisma y campos JSON:
 *   Los campos source_en, proposed, suggestion (Json en Prisma) se leen como
 *   `Prisma.JsonValue`. Los casteamos a DrugFichaContent donde necesitamos el tipo
 *   concreto. Este cast es seguro porque la BD solo acepta ese formato (insertado
 *   por los scripts de ingesta con el tipo correcto).
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  DrugFichaContent,
  DrugReviewDetail,
  DrugReviewItem,
  DrugReviewStatus,
  PublishReviewRequest,
  ReviewerAction,
  ReviewerSuggestionRequest,
  VaccineLifeCourse,
  VaccineReviewEntry,
  VaccineReviewResponse,
  VaccineReviewStatus,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";

/**
 * Forma de una fila raw de la query de lista de revisiones.
 * Incluye campos del join drug_reviews + drugs.
 */
interface ReviewListRow {
  drug_id: string;
  generic_name: string;
  psychotropic_class: string | null;
  status: string;
  reviewer_action: string | null;
  suggestion: Prisma.JsonValue;
  created_at: Date;
}

/**
 * Forma de una fila raw de la query de detalle de revisión.
 */
interface ReviewDetailRow {
  drug_id: string;
  generic_name: string;
  psychotropic_class: string | null;
  status: string;
  source_en: Prisma.JsonValue;
  proposed: Prisma.JsonValue;
  suggestion: Prisma.JsonValue;
  reviewer_flags: Prisma.JsonValue;
  reviewer_action: string | null;
  reviewer_note: string | null;
  created_at: Date;
}

/**
 * Valores de status admitidos como filtro del query GET /admin/reviews.
 */
const VALID_REVIEW_STATUSES: readonly DrugReviewStatus[] = [
  "pending",
  "published",
  "rejected",
];

/**
 * Valida y normaliza el status recibido como query param.
 *
 * @param raw valor crudo del query string
 * @returns DrugReviewStatus o undefined si no se proporcionó
 * @throws UnprocessableEntityException si el valor es inválido
 */
function parseReviewStatus(raw: string | undefined): DrugReviewStatus | undefined {
  if (raw === undefined || raw.trim().length === 0) return undefined;
  if (!(VALID_REVIEW_STATUSES as readonly string[]).includes(raw)) {
    throw new UnprocessableEntityException(
      `status inválido: "${raw}". Valores permitidos: ${VALID_REVIEW_STATUSES.join(", ")}.`,
    );
  }
  return raw as DrugReviewStatus;
}

// ── Calendario de vacunación — vista del revisor ──────────────────────────────

/** Orden canónico de los ciclos de vida (igual que en VaccinationService). */
const VACCINE_LIFE_COURSE_ORDER = [
  "prenatal",
  "child",
  "adolescent",
  "young_adult",
  "adult",
  "older_adult",
  "special_risk",
] as const;

/** Etiquetas en español de cada ciclo de vida para los encabezados de sección. */
const VACCINE_LIFE_COURSE_LABELS: Readonly<Record<string, string>> = {
  prenatal: "Período prenatal (gestante)",
  child: "Niñas y niños",
  adolescent: "Adolescentes",
  young_adult: "Adultos jóvenes",
  adult: "Adultos",
  older_adult: "Adultos mayores",
  special_risk: "Grupos de riesgo especial",
};

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lista TODAS las entradas del calendario de vacunación para la vista del
   * revisor/admin, agrupadas por ciclo de vida e incluyendo los campos INTERNOS
   * de curación (med_drug_id, internal_notes, ocr_flags, review_status).
   *
   * A diferencia del endpoint público, aquí se devuelven también las entradas
   * `pending` y los campos internos, porque esta vista es solo para roles de
   * revisión (gateada por ReviewerGuard en el controlador).
   *
   * @returns grupos por ciclo de vida con sus entradas (orden canónico)
   */
  async listVaccinationScheduleForReview(): Promise<VaccineReviewResponse> {
    const rows = await this.prisma.vaccineScheduleEntry.findMany({
      orderBy: [{ life_course: "asc" }, { sort_order: "asc" }],
      select: {
        id: true,
        vaccine_key: true,
        vaccine_label: true,
        life_course: true,
        target_group: true,
        age_label: true,
        dose_label: true,
        route: true,
        interval: true,
        med_drug_id: true,
        notes: true,
        internal_notes: true,
        ocr_flags: true,
        is_conditional: true,
        is_externally_curated: true,
        source_ref: true,
        review_status: true,
        sort_order: true,
      },
    });

    // Agrupar en memoria respetando el orden canónico de los ciclos de vida.
    const buckets = new Map<VaccineLifeCourse, VaccineReviewEntry[]>(
      VACCINE_LIFE_COURSE_ORDER.map((lc) => [lc, []]),
    );

    for (const row of rows) {
      const lc = row.life_course as VaccineLifeCourse;
      const bucket = buckets.get(lc);
      if (bucket === undefined) continue;
      bucket.push({
        id: row.id,
        vaccine_key: row.vaccine_key,
        vaccine_label: row.vaccine_label,
        life_course: lc,
        target_group: row.target_group,
        age_label: row.age_label,
        dose_label: row.dose_label,
        route: row.route,
        interval: row.interval,
        med_drug_id: row.med_drug_id,
        notes: row.notes,
        internal_notes: row.internal_notes,
        // Prisma devuelve Json como unknown; garantizamos string[].
        ocr_flags: Array.isArray(row.ocr_flags) ? (row.ocr_flags as string[]) : [],
        is_conditional: row.is_conditional,
        is_externally_curated: row.is_externally_curated,
        source_ref: row.source_ref,
        review_status: row.review_status as VaccineReviewStatus,
        sort_order: row.sort_order,
      });
    }

    return VACCINE_LIFE_COURSE_ORDER.filter(
      (lc) => (buckets.get(lc)?.length ?? 0) > 0,
    ).map((lc) => ({
      group: lc,
      label: VACCINE_LIFE_COURSE_LABELS[lc] ?? lc,
      entries: buckets.get(lc) ?? [],
    }));
  }

  /**
   * Lista fichas en revisión del catálogo, opcionalmente filtradas por status.
   *
   * Usa $queryRaw para el JOIN drug_reviews + drugs (Prisma no soporta join
   * entre tablas sin relación FK directa en findMany). Devuelve el subset de
   * campos necesarios para la vista de lista del panel admin.
   *
   * @param statusRaw filtro de status (query string crudo, puede ser undefined)
   * @returns lista de DrugReviewItem ordenada por created_at DESC
   */
  async listReviews(statusRaw: string | undefined): Promise<DrugReviewItem[]> {
    const status = parseReviewStatus(statusRaw);

    // Construimos el WHERE dinámicamente con Prisma.sql para evitar SQL injection.
    const whereClause: Prisma.Sql =
      status !== undefined
        ? Prisma.sql`WHERE dr.status = ${status}::"DrugReviewStatus"`
        : Prisma.sql``;

    const rows = await this.prisma.$queryRaw<ReviewListRow[]>(Prisma.sql`
      SELECT
        dr.drug_id,
        d.generic_name,
        COALESCE(d.psychotropic_class, d.drug_class) AS psychotropic_class,
        dr.status::TEXT,
        dr.reviewer_action,
        dr.suggestion,
        dr.created_at
      FROM drug_reviews dr
      INNER JOIN drugs d ON d.id = dr.drug_id
      ${whereClause}
      ORDER BY dr.created_at DESC
    `);

    return rows.map((row) => ({
      drug_id: row.drug_id,
      generic_name: row.generic_name,
      psychotropic_class: row.psychotropic_class,
      status: row.status as DrugReviewStatus,
      reviewer_action: (row.reviewer_action ?? null) as ReviewerAction | null,
      has_suggestion: row.suggestion !== null && row.suggestion !== undefined,
      created_at: row.created_at.toISOString(),
    }));
  }

  /**
   * Devuelve el detalle completo de una revisión para el panel admin.
   *
   * Incluye source_en, proposed, suggestion, reviewer_flags y el veredicto
   * del revisor. El admin usa este detalle para comparar versiones y decidir.
   *
   * @param drugId UUID del fármaco
   * @returns DrugReviewDetail con todo el contenido de la revisión
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  async getReview(drugId: string): Promise<DrugReviewDetail> {
    const rows = await this.prisma.$queryRaw<ReviewDetailRow[]>(Prisma.sql`
      SELECT
        dr.drug_id,
        d.generic_name,
        COALESCE(d.psychotropic_class, d.drug_class) AS psychotropic_class,
        dr.status::TEXT,
        dr.source_en,
        dr.proposed,
        dr.suggestion,
        dr.reviewer_flags,
        dr.reviewer_action,
        dr.reviewer_note,
        dr.created_at
      FROM drug_reviews dr
      INNER JOIN drugs d ON d.id = dr.drug_id
      WHERE dr.drug_id = ${drugId}
      LIMIT 1
    `);

    const row = rows[0];
    if (row === undefined) {
      throw new NotFoundException(
        `No existe una revisión para el fármaco con id "${drugId}".`,
      );
    }

    // Los campos JSON se castean via `unknown` (patrón seguro para Prisma.JsonValue).
    // El cast es semánticamente correcto: la BD solo acepta ese formato (insertado
    // por los scripts de ingesta que usan DrugFichaContent de @medex/types).
    // POR QUÉ `as unknown as TargetType`: Prisma.JsonValue es una unión amplia
    // (string|number|boolean|object|array|null) que no solapa directamente con
    // DrugFichaContent (interfaz con campos específicos). El doble cast via `unknown`
    // es el patrón estándar de TypeScript estricto para este caso, equivalente a
    // asegurar que somos nosotros (no el compilador) quienes garantizamos la forma.
    return {
      drug_id: row.drug_id,
      generic_name: row.generic_name,
      psychotropic_class: row.psychotropic_class,
      status: row.status as DrugReviewStatus,
      source_en: row.source_en as unknown as DrugFichaContent,
      proposed: row.proposed as unknown as DrugFichaContent,
      suggestion: (row.suggestion ?? null) as unknown as DrugFichaContent | null,
      reviewer_flags: (row.reviewer_flags ?? []) as unknown as string[],
      reviewer_action: (row.reviewer_action ?? null) as ReviewerAction | null,
      reviewer_note: row.reviewer_note ?? null,
      created_at: row.created_at.toISOString(),
    };
  }

  /**
   * Guarda el borrador de cambios del médico revisor.
   *
   * Persiste suggestion, reviewer_action, reviewer_note, reviewer_at y reviewer_id.
   * NO cambia el status del fármaco ni lo publica — eso es exclusivo del admin.
   *
   * @param drugId UUID del fármaco
   * @param reviewerId auth.uid del médico revisor (del JWT, nunca del body)
   * @param body request validado con zod (ReviewerSuggestionRequest)
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  async saveSuggestion(
    drugId: string,
    reviewerId: string,
    body: ReviewerSuggestionRequest,
  ): Promise<void> {
    // Verificar que la revisión existe antes de actualizar.
    const existing = await this.prisma.drugReview.findUnique({
      where: { drug_id: drugId },
      select: { id: true },
    });

    if (existing === null) {
      throw new NotFoundException(
        `No existe una revisión para el fármaco con id "${drugId}".`,
      );
    }

    // Para campos Json opcionales (suggestion puede ser null):
    // Prisma requiere Prisma.JsonNull (no null de JS) para representar JSON null en BD.
    // Cuando body.suggestion no es null, lo casteamos via unknown → Prisma.InputJsonValue.
    await this.prisma.drugReview.update({
      where: { drug_id: drugId },
      data: {
        suggestion:
          body.suggestion === null
            ? Prisma.JsonNull
            : (body.suggestion as unknown as Prisma.InputJsonValue),
        reviewer_action: body.action,
        reviewer_note: body.note,
        reviewer_at: new Date(),
        reviewer_id: reviewerId,
      },
    });

    this.logger.log(
      `Sugerencia guardada: drug_id=${drugId} por reviewer=${reviewerId} action=${body.action}`,
    );
  }

  /**
   * Publica una ficha: aplica el contenido elegido al Drug y marca published.
   *
   * Flujo (dentro de una transacción Prisma):
   *   1. Obtiene la revisión con source_en, proposed y suggestion.
   *   2. Determina el contenido a publicar según `source`:
   *      - "proposed" → usa el campo `proposed` de DrugReview.
   *      - "suggestion" → usa el campo `suggestion` (lanza error si es null).
   *      - "custom" → usa `content` del body (validado en controller que no es null).
   *   3. Aplica los campos de DrugFichaContent al Drug correspondiente.
   *   4. Marca Drug.review_status = 'published'.
   *   5. Marca DrugReview.status = 'published', registra decided_at y decided_by.
   *
   * SEGURIDAD:
   *   - adminId viene del JWT verificado por el guard, nunca del body.
   *   - La transacción garantiza atomicidad: o ambas tablas se actualizan o ninguna.
   *
   * @param drugId UUID del fármaco
   * @param adminId auth.uid del admin que publica
   * @param body request validado con zod (PublishReviewRequest)
   * @throws NotFoundException si no existe revisión para ese drugId
   * @throws UnprocessableEntityException si source='suggestion' pero no hay borrador
   */
  async publishReview(
    drugId: string,
    adminId: string,
    body: PublishReviewRequest,
  ): Promise<void> {
    const review = await this.prisma.drugReview.findUnique({
      where: { drug_id: drugId },
      select: {
        id: true,
        proposed: true,
        suggestion: true,
      },
    });

    if (review === null) {
      throw new NotFoundException(
        `No existe una revisión para el fármaco con id "${drugId}".`,
      );
    }

    // Determinar el contenido a publicar según el source elegido por el admin.
    let content: DrugFichaContent;

    if (body.source === "proposed") {
      // Prisma.JsonValue → unknown → DrugFichaContent: patrón seguro para campos Json.
      content = review.proposed as unknown as DrugFichaContent;
    } else if (body.source === "suggestion") {
      if (review.suggestion === null || review.suggestion === undefined) {
        throw new UnprocessableEntityException(
          "No hay borrador del revisor (suggestion es null). Use source='proposed' o 'custom'.",
        );
      }
      content = review.suggestion as unknown as DrugFichaContent;
    } else {
      // source === "custom": el body.content ya fue validado por el schema zod del controller
      // (el refinement garantiza que content está presente cuando source='custom').
      // Si por alguna razón no llegó (imposible con la validación), lanzamos explícitamente.
      const customContent = body.content;
      if (customContent === undefined) {
        // Defensa redundante: el controller ya validó esto. Nunca debería alcanzarse.
        throw new UnprocessableEntityException(
          "source='custom' requiere el campo 'content'.",
        );
      }
      content = customContent;
    }

    const now = new Date();

    // Campos ESTRUCTURADOS (CIMA): se aplican solo si el contenido los trae
    // (clave presente). Así el staging publica en el MISMO formato que producción
    // sin pisar columnas cuando el contenido es plano (legacy).
    const structured: Prisma.DrugUpdateInput = {};
    if (content.adverse_effect_groups !== undefined) {
      structured.adverse_effect_groups =
        content.adverse_effect_groups === null
          ? Prisma.JsonNull
          : (content.adverse_effect_groups as unknown as Prisma.InputJsonValue);
    }
    if (content.posology_sections !== undefined) {
      structured.posology_sections =
        content.posology_sections === null
          ? Prisma.JsonNull
          : (content.posology_sections as unknown as Prisma.InputJsonValue);
    }
    if (content.pregnancy !== undefined) structured.pregnancy = content.pregnancy;
    if (content.lactation !== undefined) structured.lactation = content.lactation;

    // Transacción: actualizar Drug + DrugReview atómicamente.
    await this.prisma.$transaction([
      // Aplicar el contenido curado a los campos del fármaco.
      this.prisma.drug.update({
        where: { id: drugId },
        data: {
          mechanism: content.mechanism,
          indications: content.indications,
          contraindications: content.contraindications,
          // AdverseEffect[] → unknown → Prisma.InputJsonValue: patrón seguro.
          adverse_effects: content.adverse_effects as unknown as Prisma.InputJsonValue,
          posology: content.posology,
          interactions_text: content.interactions_text,
          pregnancy_category: content.pregnancy_category,
          lactation_safety: content.lactation_safety,
          ...structured,
          review_status: "published",
        },
      }),
      // Marcar la revisión como publicada con auditoría.
      this.prisma.drugReview.update({
        where: { drug_id: drugId },
        data: {
          status: "published",
          decided_at: now,
          decided_by: adminId,
        },
      }),
    ]);

    this.logger.log(
      `Ficha publicada: drug_id=${drugId} por admin=${adminId} source=${body.source}`,
    );
  }

  /**
   * Revierte la sugerencia del médico revisor dejando la ficha sin marca.
   *
   * Limpia todos los campos que el revisor pudo haber escrito:
   *   suggestion, reviewer_action, reviewer_note, reviewer_at, reviewer_id.
   * El campo `updated_at` se actualiza automáticamente vía `@updatedAt` de Prisma.
   *
   * IMPORTANTE: NO toca `proposed`, `source_en`, `status` ni ningún campo
   * de decisión del admin (decided_at, decided_by). La ficha queda tal como
   * estaba antes de que el revisor interviniera.
   *
   * POR QUÉ Prisma.JsonNull para suggestion:
   *   Prisma distingue `undefined` (omitir campo) de `null` (escribir NULL en BD).
   *   Para vaciar un campo Json opcional debemos pasar explícitamente `Prisma.JsonNull`.
   *   Pasar `null` de JS haría que TypeScript rechace el tipo (`null` no asignable a
   *   `InputJsonValue | undefined`). `Prisma.JsonNull` es el valor sentinel correcto.
   *
   * @param drugId UUID del fármaco cuya sugerencia se revierte
   * @returns DrugReviewDetail actualizado (con suggestion/action/note ya nulos)
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  async revertSuggestion(drugId: string): Promise<DrugReviewDetail> {
    // Verificar existencia antes de actualizar para dar 404 explícito.
    const existing = await this.prisma.drugReview.findUnique({
      where: { drug_id: drugId },
      select: { id: true },
    });

    if (existing === null) {
      throw new NotFoundException(
        `No existe una revisión para el fármaco con id "${drugId}".`,
      );
    }

    await this.prisma.drugReview.update({
      where: { drug_id: drugId },
      data: {
        // Prisma.JsonNull es el sentinel para escribir SQL NULL en columnas Json?.
        suggestion: Prisma.JsonNull,
        reviewer_action: null,
        reviewer_note: null,
        reviewer_at: null,
        reviewer_id: null,
        // updated_at se actualiza automáticamente por @updatedAt en el schema.
      },
    });

    this.logger.log(
      `Sugerencia revertida: drug_id=${drugId} — campos reviewer limpiados.`,
    );

    // Devolver el detalle actualizado para que el cliente pueda refrescar su estado.
    return this.getReview(drugId);
  }

  /**
   * Rechaza una ficha: marca Drug y DrugReview como rejected.
   *
   * El fármaco queda oculto del público (review_status='rejected' excluye de búsqueda).
   * La decisión queda auditada con decided_at y decided_by.
   *
   * @param drugId UUID del fármaco
   * @param adminId auth.uid del admin que rechaza
   * @throws NotFoundException si no existe revisión para ese drugId
   */
  async rejectReview(drugId: string, adminId: string): Promise<void> {
    const review = await this.prisma.drugReview.findUnique({
      where: { drug_id: drugId },
      select: { id: true },
    });

    if (review === null) {
      throw new NotFoundException(
        `No existe una revisión para el fármaco con id "${drugId}".`,
      );
    }

    const now = new Date();

    // Transacción: Drug + DrugReview → rejected.
    await this.prisma.$transaction([
      this.prisma.drug.update({
        where: { id: drugId },
        data: { review_status: "rejected" },
      }),
      this.prisma.drugReview.update({
        where: { drug_id: drugId },
        data: {
          status: "rejected",
          decided_at: now,
          decided_by: adminId,
        },
      }),
    ]);

    this.logger.log(
      `Ficha rechazada: drug_id=${drugId} por admin=${adminId}`,
    );
  }
}
