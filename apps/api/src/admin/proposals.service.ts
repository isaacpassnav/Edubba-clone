/**
 * ProposalsService — lógica de las propuestas de fármaco (revisión tipo PR).
 *
 * Soporta MUCHOS revisores: cada revisor crea su propia propuesta sobre un
 * fármaco (o uno nuevo); el super admin la aprueba (aplica al fármaco) o rechaza.
 *
 * MODELO: 1 propuesta PENDIENTE por (drug_id, reviewer_id) para `edit`. Las de
 * tipo `new_drug` siempre crean una fila nueva. Las resueltas quedan como
 * historial.
 *
 * SEGURIDAD:
 *   - reviewer_id / adminId vienen SIEMPRE del JWT (los pasa el controller).
 *   - La validación zod ocurre en el controller; aquí solo se actúa.
 *   - La aprobación aplica el contenido al Drug dentro de una transacción.
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CreateDrugProposalRequest,
  DrugFichaContent,
  DrugProposalItem,
  DrugProposalKind,
  DrugProposalStatus,
  ResolveDrugProposalRequest,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";

/** Fila de drug_proposals con el nombre del fármaco relacionado (si existe). */
type ProposalRow = Prisma.DrugProposalGetPayload<{
  include: { drug: { select: { generic_name: true } } };
}>;

/**
 * Normaliza una ficha cruda (campos JSON) garantizando arrays y escalares.
 *
 * @param raw contenido crudo (posiblemente con campos faltantes)
 * @returns ficha con todos los campos presentes y bien tipados
 */
function normalizeFicha(raw: unknown): DrugFichaContent {
  const f = (raw ?? {}) as Partial<DrugFichaContent>;
  return {
    mechanism: f.mechanism ?? null,
    indications: Array.isArray(f.indications) ? f.indications : [],
    contraindications: Array.isArray(f.contraindications) ? f.contraindications : [],
    adverse_effects: Array.isArray(f.adverse_effects) ? f.adverse_effects : [],
    posology: f.posology ?? null,
    interactions_text: f.interactions_text ?? null,
    pregnancy_category: f.pregnancy_category ?? null,
    lactation_safety: f.lactation_safety ?? null,
    // Campos ESTRUCTURADOS (se conservan tal cual para el editor/cola del admin).
    adverse_effect_groups: Array.isArray(f.adverse_effect_groups)
      ? f.adverse_effect_groups
      : null,
    posology_sections: Array.isArray(f.posology_sections)
      ? f.posology_sections
      : null,
    pregnancy: f.pregnancy ?? null,
    lactation: f.lactation ?? null,
  };
}

/**
 * Construye el fragmento de UPDATE de los campos ESTRUCTURADOS del fármaco a
 * partir del contenido crudo de la propuesta.
 *
 * Semántica por campo:
 *   - clave AUSENTE en el contenido → se OMITE (Prisma no toca la columna).
 *   - clave presente con `null` → se escribe NULL (JsonNull para columnas Json).
 *   - clave presente con valor → se escribe el valor.
 *
 * Esto evita que aprobar una propuesta "plana" (sin campos estructurados) borre
 * la estructura existente del fármaco.
 *
 * @param rawContent contenido crudo de la propuesta (Json)
 * @returns objeto parcial para `prisma.drug.update`/`create`
 */
function buildStructuredUpdate(rawContent: unknown): {
  adverse_effect_groups?: Prisma.InputJsonValue | typeof Prisma.JsonNull;
  posology_sections?: Prisma.InputJsonValue | typeof Prisma.JsonNull;
  pregnancy?: string | null;
  lactation?: string | null;
} {
  const c = (rawContent ?? {}) as Record<string, unknown>;
  const out: ReturnType<typeof buildStructuredUpdate> = {};

  if ("adverse_effect_groups" in c) {
    out.adverse_effect_groups =
      c.adverse_effect_groups == null
        ? Prisma.JsonNull
        : (c.adverse_effect_groups as Prisma.InputJsonValue);
  }
  if ("posology_sections" in c) {
    out.posology_sections =
      c.posology_sections == null
        ? Prisma.JsonNull
        : (c.posology_sections as Prisma.InputJsonValue);
  }
  if ("pregnancy" in c) {
    out.pregnancy = (c.pregnancy ?? null) as string | null;
  }
  if ("lactation" in c) {
    out.lactation = (c.lactation ?? null) as string | null;
  }
  return out;
}

/**
 * Genera un med_drug_id único a partir del nombre genérico propuesto.
 *
 * @param genericName nombre genérico del fármaco nuevo
 * @returns identificador con prefijo med_ (slug + sufijo temporal en base36)
 */
function buildMedDrugId(genericName: string): string {
  const slug = genericName
    .toLowerCase()
    .normalize("NFD")
    // Elimina marcas diacríticas combinantes (U+0300–U+036F) tras la descomposición.
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `med_${slug || "drug"}_${Date.now().toString(36)}`;
}

@Injectable()
export class ProposalsService {
  private readonly logger = new Logger(ProposalsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Mapea una fila al contrato público DrugProposalItem.
   *
   * @param row fila de drug_proposals (con relación drug opcional)
   * @returns ítem tipado
   */
  private toItem(row: ProposalRow): DrugProposalItem {
    const kind = row.kind as DrugProposalKind;
    return {
      id: row.id,
      kind,
      drug_id: row.drug_id,
      drug_name:
        kind === "new_drug"
          ? row.proposed_generic_name
          : (row.drug?.generic_name ?? null),
      content: normalizeFicha(row.content),
      reviewer_note: row.reviewer_note,
      status: row.status as DrugProposalStatus,
      reviewer_label: row.reviewer_label,
      admin_note: row.admin_note,
      created_at: row.created_at.toISOString(),
      decided_at: row.decided_at?.toISOString() ?? null,
    };
  }

  /**
   * Crea o actualiza la propuesta del revisor.
   *
   * Para `edit`: actualiza la propuesta PENDIENTE existente del revisor sobre ese
   * fármaco, o crea una nueva si no hay. Para `new_drug`: siempre crea.
   *
   * @param reviewerId auth.uid del revisor (del JWT)
   * @param reviewerLabel nombre/email del revisor para mostrar en la cola
   * @param body request validado (CreateDrugProposalRequest)
   * @returns la propuesta creada/actualizada
   * @throws NotFoundException si el fármaco objetivo (edit) no existe
   */
  async createOrUpdate(
    reviewerId: string,
    reviewerLabel: string | null,
    body: CreateDrugProposalRequest,
  ): Promise<DrugProposalItem> {
    const contentJson = body.content as unknown as Prisma.InputJsonValue;

    if (body.kind === "edit") {
      const drugId = body.drug_id;
      if (drugId === null) {
        throw new UnprocessableEntityException(
          "Una propuesta de tipo 'edit' requiere 'drug_id'.",
        );
      }
      // Verificar que el fármaco existe.
      const drug = await this.prisma.drug.findUnique({
        where: { id: drugId },
        select: { id: true },
      });
      if (drug === null) {
        throw new NotFoundException(
          `No existe un fármaco con id "${drugId}".`,
        );
      }

      // ¿Ya tiene el revisor una propuesta PENDIENTE sobre este fármaco?
      const existing = await this.prisma.drugProposal.findFirst({
        where: { drug_id: drugId, reviewer_id: reviewerId, status: "pending" },
        select: { id: true },
      });

      const saved = existing
        ? await this.prisma.drugProposal.update({
            where: { id: existing.id },
            data: {
              content: contentJson,
              reviewer_note: body.reviewer_note,
              reviewer_label: reviewerLabel,
            },
            include: { drug: { select: { generic_name: true } } },
          })
        : await this.prisma.drugProposal.create({
            data: {
              kind: "edit",
              drug_id: drugId,
              content: contentJson,
              reviewer_note: body.reviewer_note,
              reviewer_id: reviewerId,
              reviewer_label: reviewerLabel,
            },
            include: { drug: { select: { generic_name: true } } },
          });

      this.logger.log(
        `Propuesta edit ${existing ? "actualizada" : "creada"}: drug_id=${drugId} reviewer=${reviewerId}`,
      );
      return this.toItem(saved);
    }

    // kind === "new_drug"
    const name = body.proposed_generic_name?.trim();
    if (!name) {
      throw new UnprocessableEntityException(
        "Una propuesta de tipo 'new_drug' requiere 'proposed_generic_name'.",
      );
    }
    const created = await this.prisma.drugProposal.create({
      data: {
        kind: "new_drug",
        drug_id: null,
        proposed_generic_name: name,
        content: contentJson,
        reviewer_note: body.reviewer_note,
        reviewer_id: reviewerId,
        reviewer_label: reviewerLabel,
      },
      include: { drug: { select: { generic_name: true } } },
    });

    this.logger.log(
      `Propuesta new_drug creada: "${name}" reviewer=${reviewerId}`,
    );
    return this.toItem(created);
  }

  /**
   * Lista las propuestas creadas por el revisor actual.
   *
   * @param reviewerId auth.uid del revisor
   * @returns sus propuestas ordenadas por fecha DESC
   */
  async listMine(reviewerId: string): Promise<DrugProposalItem[]> {
    const rows = await this.prisma.drugProposal.findMany({
      where: { reviewer_id: reviewerId },
      orderBy: { created_at: "desc" },
      include: { drug: { select: { generic_name: true } } },
    });
    return rows.map((r) => this.toItem(r));
  }

  /**
   * Lista la cola de propuestas para el super admin, filtrable por status.
   *
   * @param status filtro opcional (pending|approved|rejected)
   * @returns propuestas ordenadas por fecha DESC
   */
  async list(status: DrugProposalStatus | undefined): Promise<DrugProposalItem[]> {
    const where: Prisma.DrugProposalWhereInput =
      status !== undefined ? { status } : {};
    const rows = await this.prisma.drugProposal.findMany({
      where,
      orderBy: { created_at: "desc" },
      include: { drug: { select: { generic_name: true } } },
    });
    return rows.map((r) => this.toItem(r));
  }

  /**
   * Resuelve una propuesta: la aprueba (aplica al fármaco) o la rechaza.
   *
   * En `approved`:
   *   - edit → aplica el contenido a los campos del Drug objetivo.
   *   - new_drug → crea el Drug con el contenido y lo deja publicado;
   *     vincula la propuesta al nuevo drug_id para trazabilidad.
   * Todo dentro de una transacción.
   *
   * @param proposalId id de la propuesta
   * @param adminId auth.uid del admin que resuelve (del JWT)
   * @param body request validado (ResolveDrugProposalRequest)
   * @returns la propuesta actualizada
   * @throws NotFoundException si la propuesta no existe
   * @throws UnprocessableEntityException si los datos para aplicar son inconsistentes
   */
  async resolve(
    proposalId: string,
    adminId: string,
    body: ResolveDrugProposalRequest,
  ): Promise<DrugProposalItem> {
    const proposal = await this.prisma.drugProposal.findUnique({
      where: { id: proposalId },
    });
    if (proposal === null) {
      throw new NotFoundException(
        `No existe una propuesta con id "${proposalId}".`,
      );
    }

    const now = new Date();
    const decisionData = {
      status: body.status,
      admin_note: body.admin_note,
      decided_by: adminId,
      decided_at: now,
    };

    // Rechazo: solo marca la propuesta, no toca el fármaco.
    if (body.status === "rejected") {
      const updated = await this.prisma.drugProposal.update({
        where: { id: proposalId },
        data: decisionData,
        include: { drug: { select: { generic_name: true } } },
      });
      this.logger.log(`Propuesta rechazada: id=${proposalId} admin=${adminId}`);
      return this.toItem(updated);
    }

    // Aprobación: aplica el contenido al fármaco (edit) o crea uno (new_drug).
    const content = normalizeFicha(proposal.content);
    const drugData = {
      mechanism: content.mechanism,
      indications: content.indications,
      contraindications: content.contraindications,
      adverse_effects: content.adverse_effects as unknown as Prisma.InputJsonValue,
      posology: content.posology,
      interactions_text: content.interactions_text,
      pregnancy_category: content.pregnancy_category,
      lactation_safety: content.lactation_safety,
      // Campos ESTRUCTURADOS: solo se incluyen si la propuesta los trae (in-key).
      // Ausentes → undefined → Prisma no toca esa columna del fármaco.
      ...buildStructuredUpdate(proposal.content),
    };

    if (proposal.kind === "edit") {
      if (proposal.drug_id === null) {
        throw new UnprocessableEntityException(
          "La propuesta 'edit' no tiene fármaco objetivo (drug_id nulo).",
        );
      }
      const drugId = proposal.drug_id;
      await this.prisma.$transaction([
        this.prisma.drug.update({
          where: { id: drugId },
          data: { ...drugData, review_status: "published" },
        }),
        this.prisma.drugProposal.update({
          where: { id: proposalId },
          data: decisionData,
        }),
      ]);
      this.logger.log(
        `Propuesta edit aprobada: id=${proposalId} drug_id=${drugId} admin=${adminId}`,
      );
    } else {
      // new_drug: crear el fármaco.
      const name = proposal.proposed_generic_name?.trim();
      if (!name) {
        throw new UnprocessableEntityException(
          "La propuesta 'new_drug' no tiene nombre genérico propuesto.",
        );
      }
      const newDrug = await this.prisma.drug.create({
        data: {
          med_drug_id: buildMedDrugId(name),
          generic_name: name,
          ...drugData,
          review_status: "published",
        },
        select: { id: true },
      });
      await this.prisma.drugProposal.update({
        where: { id: proposalId },
        data: { ...decisionData, drug_id: newDrug.id },
      });
      this.logger.log(
        `Propuesta new_drug aprobada: id=${proposalId} nuevo drug_id=${newDrug.id} admin=${adminId}`,
      );
    }

    // Devuelve la propuesta actualizada con la relación al fármaco.
    const refreshed = await this.prisma.drugProposal.findUniqueOrThrow({
      where: { id: proposalId },
      include: { drug: { select: { generic_name: true } } },
    });
    return this.toItem(refreshed);
  }
}
