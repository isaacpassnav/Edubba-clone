import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  AdverseEffect,
  AdverseEffectGroup,
  BrandName,
  Country,
  Drug,
  DrugSearchFilters,
  PosologySection,
  DrugSearchResponse,
  InteractionCheckResponse,
  InteractionPair,
  InteractionSummary,
  PsychotropicItem,
  PsychotropicsResponse,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";

/**
 * Forma de una fila cruda devuelta por `$queryRaw` sobre la tabla `drugs`.
 *
 * Refleja las columnas físicas (snake_case). Los campos JSON (`brand_names`,
 * `adverse_effects`) llegan ya deserializados por el driver de Postgres como
 * `Prisma.JsonValue`; los timestamps llegan como `Date` del runtime de Node.
 */
interface DrugRow {
  id: string;
  med_drug_id: string;
  generic_name: string;
  brand_names: Prisma.JsonValue;
  brand_names_search: string[];
  atc_code: string | null;
  rxnorm_id: string | null;
  digemid_id: string | null;
  ndc_code: string | null;
  mechanism: string | null;
  indications: string[];
  contraindications: string[];
  adverse_effects: Prisma.JsonValue;
  pregnancy_category: string | null;
  lactation_safety: string | null;
  // Texto libre de ficha técnica (CIMA 4.2 / 4.5); llegan con `SELECT *`.
  posology: string | null;
  interactions_text: string | null;
  // Modelo estructurado (migración 0016); NULL si el fármaco no está estructurado.
  adverse_effect_groups: Prisma.JsonValue;
  posology_sections: Prisma.JsonValue;
  pregnancy: string | null;
  lactation: string | null;
  therapeutic_margin_narrow: boolean;
  drug_class: string | null;
  route_of_administration: string[];
  is_essential_who: boolean;
  /// Clase psiquiátrica asignada por tag-psychotropics.ts. NULL si no es psicofármaco.
  psychotropic_class: string | null;
  // Perfil psiquiátrico (enrich-psychotropics.ts). NULL si no es psicofármaco o sin curar.
  onset_of_action: string | null;
  half_life: string | null;
  discontinuation_syndrome: string | null;
  dose_equivalence: string | null;
  monitoring: string | null;
  created_at: Date;
  updated_at: Date;
  version: number;
}

@Injectable()
export class DrugsService {
  private readonly logger = new Logger(DrugsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Busca medicamentos por término libre usando pg_trgm y array search,
   * con filtros booleanos opcionales que se combinan con AND al WHERE base.
   *
   * INSENSIBILIDAD A ACENTOS (migración 0025):
   * Cada comparación de texto envuelve ambos lados con `unaccent(...)` para que
   * "antirrabica" (sin tilde) encuentre "Vacuna antirrábica" (con tilde) y
   * viceversa. La función `unaccent` está disponible en Postgres via la extensión
   * homónima (CREATE EXTENSION unaccent — incluida en Supabase).
   * No se crea un índice funcional porque `unaccent` es STABLE (no IMMUTABLE) por
   * defecto, y el catálogo de ~1120 filas responde en <5ms sin índice.
   *
   * Estrategia de construcción del WHERE con filtros:
   * - El bloque de texto (`unaccent(generic_name) ILIKE ... OR ...`) queda intacto.
   * - Los filtros activos se acumulan en `filterClauses` como fragmentos
   *   `Prisma.sql` parametrizados (no concatenación de strings) y se unen
   *   con `Prisma.join(filterClauses, ' AND ')`.
   * - La inyección SQL es imposible: los valores `true` son literales booleanos
   *   incluidos directamente en el template tag de Prisma, no derivados del input.
   *
   * Ejemplo de SQL generado con `essential=true, nti=true`:
   * ```sql
   * SELECT * FROM drugs
   * WHERE (unaccent(generic_name) ILIKE '%'||unaccent($1)||'%' OR ...) -- bloque texto
   *   AND is_essential_who = true
   *   AND therapeutic_margin_narrow = true
   * ORDER BY similarity(unaccent(generic_name), unaccent($1)) DESC LIMIT 8
   * ```
   *
   * Si ningún filtro está activo el SQL es idéntico al anterior (sin cláusulas AND extra).
   *
   * @param q término de búsqueda (texto libre)
   * @param country país opcional para anonimizar la procedencia en el log
   * @param filters filtros booleanos opcionales (essential, nti, psychotropic)
   * @returns resultados mapeados al tipo `Drug`, total y tiempo de query en ms
   */
  async search(
    q: string,
    country?: Country,
    filters?: DrugSearchFilters,
  ): Promise<DrugSearchResponse> {
    // Término vacío/whitespace → respuesta vacía sin tocar la DB.
    const term = q.trim();
    if (term.length === 0) {
      return { results: [], total: 0, query_time_ms: 0 };
    }

    // Construimos las cláusulas de filtro dinámicamente.
    // Cada fragmento es un Prisma.sql tag — nunca una cadena concatenada —
    // por lo que el driver de Postgres los trata como parámetros o literales
    // seguros, sin riesgo de SQL-injection.
    const filterClauses: Prisma.Sql[] = [];

    if (filters?.essential === true) {
      // Solo medicamentos de la Lista Modelo OMS.
      filterClauses.push(Prisma.sql`is_essential_who = true`);
    }
    if (filters?.nti === true) {
      // Solo fármacos de margen terapéutico estrecho (NTI/NTD).
      filterClauses.push(Prisma.sql`therapeutic_margin_narrow = true`);
    }
    if (filters?.psychotropic === true) {
      // Solo psicofármacos clasificados (psychotropic_class asignado por tag-psychotropics.ts).
      filterClauses.push(Prisma.sql`psychotropic_class IS NOT NULL`);
    }

    // Si hay filtros activos: AND (cond1 AND cond2 …). Si no: fragmento vacío.
    // Prisma.join une los fragmentos con el separador dado; el resultado es un Prisma.Sql.
    const filterBlock =
      filterClauses.length > 0
        ? Prisma.sql`AND ${Prisma.join(filterClauses, " AND ")}`
        : Prisma.sql``;

    // Medición con Date del runtime Node (no del sandbox).
    const startedAt = Date.now();

    // VISIBILIDAD PÚBLICA: solo fármacos con review_status = 'published'.
    // pending → en revisión (ficha puede estar en inglés o incompleta).
    // rejected → descartado por el admin (datos incorrectos o irrelevantes).
    // Ambos se OCULTAN de búsquedas y listas públicas; solo visibles en el panel admin.
    //
    // INSENSIBILIDAD A ACENTOS: unaccent(...) en ambos lados de cada ILIKE y en el
    // similarity del ORDER BY. Requiere la extensión `unaccent` (migración 0025).
    // atc_code / digemid_id / rxnorm_id son códigos alfanuméricos sin diacríticos;
    // no se envuelven con unaccent para evitar overhead innecesario.
    const rows = await this.prisma.$queryRaw<DrugRow[]>(Prisma.sql`
      SELECT * FROM drugs
      WHERE review_status = 'published'::"DrugReviewStatus"
        AND (
               unaccent(generic_name) ILIKE '%' || unaccent(${term}) || '%'
            OR atc_code               ILIKE '%' || ${term} || '%'
            OR digemid_id             ILIKE '%' || ${term} || '%'
            OR rxnorm_id              = ${term}
            OR unaccent(drug_class)   ILIKE '%' || unaccent(${term}) || '%'
            OR EXISTS (
                 SELECT 1 FROM unnest(brand_names_search) b
                 WHERE unaccent(b) ILIKE '%' || unaccent(${term}) || '%'
               )
            OR EXISTS (
                 SELECT 1 FROM unnest(indications) i
                 WHERE unaccent(i) ILIKE '%' || unaccent(${term}) || '%'
               )
            )
      ${filterBlock}
      ORDER BY similarity(unaccent(generic_name), unaccent(${term})) DESC
      LIMIT 8
    `);

    const queryTimeMs = Date.now() - startedAt;

    const results = rows.map((row) => this.mapRowToDrug(row));

    // Log anónimo de la búsqueda (best-effort, no debe romper la respuesta).
    await this.logSearch(term, results.length, country);

    return { results, total: results.length, query_time_ms: queryTimeMs };
  }

  /**
   * Devuelve la ficha completa de un medicamento por su id (uso público).
   *
   * VISIBILIDAD PÚBLICA: solo devuelve el fármaco si review_status = 'published'.
   * Si el fármaco existe pero está pending o rejected, se comporta como si no
   * existiera (404) para no revelar la existencia de fichas en revisión al público.
   *
   * El panel admin usa el endpoint de revisión (GET /admin/reviews/:drugId)
   * para acceder a fichas pending/rejected sin esta restricción.
   *
   * @param id UUID del medicamento (PK de la tabla `drugs`)
   * @returns el medicamento mapeado al tipo `Drug`
   * @throws NotFoundException si no existe o no está publicado
   */
  async findById(id: string): Promise<Drug> {
    const drug = await this.prisma.drug.findUnique({
      where: { id, review_status: "published" },
    });
    if (drug === null) {
      throw new NotFoundException(`No existe un medicamento con id "${id}".`);
    }
    return this.mapRowToDrug(drug);
  }

  /**
   * Verifica las interacciones farmacológicas entre un conjunto de fármacos.
   *
   * Estrategia: consulta `drug_interactions` por TODAS las combinaciones no
   * ordenadas de los `med_drug_ids` recibidos, contemplando ambos sentidos del
   * par (la tabla normaliza el orden con id menor primero, pero el cliente puede
   * enviar los ids en cualquier orden). Los pares sin fila en la tabla NO se
   * devuelven (severidad implícita "none"). El `summary` cuenta severe,
   * contraindicated y el total de pares con interacción.
   *
   * El número de combinaciones es pequeño (2-5 ids → máx. 10 pares), por lo que
   * una única consulta `findMany` con un filtro `OR` por par es eficiente.
   *
   * @param drugIds lista de UUID de fármacos (validada a 2-5 en el controlador)
   * @returns pares con interacción detectada y su resumen
   */
  async checkInteractions(drugIds: string[]): Promise<InteractionCheckResponse> {
    // Deduplica los ids preservando el orden de entrada (un mismo fármaco
    // repetido no genera un par consigo mismo).
    const uniqueIds = [...new Set(drugIds)];

    // Genera todas las combinaciones no ordenadas (i < j) de los ids únicos.
    const pairFilters: { drug_a_id: string; drug_b_id: string }[] = [];
    for (let i = 0; i < uniqueIds.length; i += 1) {
      for (let j = i + 1; j < uniqueIds.length; j += 1) {
        const a = uniqueIds[i];
        const b = uniqueIds[j];
        if (a === undefined || b === undefined) {
          continue;
        }
        // La fila se almacena con el id menor primero; consultamos en ese orden.
        const [drugAId, drugBId] = a < b ? [a, b] : [b, a];
        pairFilters.push({ drug_a_id: drugAId, drug_b_id: drugBId });
      }
    }

    // Sin combinaciones posibles (p. ej. todos los ids iguales) → respuesta vacía.
    if (pairFilters.length === 0) {
      return {
        pairs: [],
        summary: { total_pairs: 0, severe_count: 0, contraindicated_count: 0 },
      };
    }

    const rows = await this.prisma.drugInteraction.findMany({
      where: { OR: pairFilters },
      select: {
        drug_a_id: true,
        drug_b_id: true,
        severity: true,
        mechanism: true,
        clinical_effect: true,
        management: true,
      },
    });

    const pairs: InteractionPair[] = rows.map((row) => ({
      drug_a_id: row.drug_a_id,
      drug_b_id: row.drug_b_id,
      // El enum Prisma (mild|moderate|severe|contraindicated) es un subconjunto
      // de `InteractionSeverity`; el cast es seguro por construcción del schema.
      severity: row.severity as InteractionPair["severity"],
      mechanism: row.mechanism,
      clinical_effect: row.clinical_effect,
      management: row.management,
    }));

    const summary: InteractionSummary = {
      total_pairs: pairs.length,
      severe_count: pairs.filter((p) => p.severity === "severe").length,
      contraindicated_count: pairs.filter(
        (p) => p.severity === "contraindicated",
      ).length,
    };

    return { pairs, summary };
  }

  /**
   * Devuelve la lista slim de psicofármacos clasificados en la DB.
   *
   * Solo incluye fármacos con `psychotropic_class != null` (asignado por el
   * script `tag-psychotropics.ts`). Devuelve únicamente los campos necesarios
   * para la UI del módulo de salud mental: id, generic_name, psychotropic_class
   * y atc_code (vista "slim"). Ordenado por clase psiquiátrica y luego por
   * nombre genérico para facilitar la agrupación visual en el frontend.
   *
   * SEGURIDAD: este método NO verifica el acceso al módulo mental_health —
   * esa responsabilidad recae en el controlador (que usa `canAccessModule`).
   * El servicio expone los datos; el controlador decide quién los ve.
   *
   * @returns objeto con `items` — lista de PsychotropicItem ordenada
   */
  async listPsychotropics(): Promise<PsychotropicsResponse> {
    // Consulta con select mínimo: evita transferir campos pesados (mechanism,
    // indications, adverse_effects, etc.) para una lista de ~100 registros.
    // Los dos ORDER BY corresponden al índice @@index([generic_name]) existente;
    // el de psychotropic_class no tiene índice pero la tabla es pequeña (~100 filas)
    // y el sort en memoria es negligible.
    const rows = await this.prisma.drug.findMany({
      where: {
        // Solo fármacos clasificados como psicofármacos (la mayoría tendrá null).
        psychotropic_class: { not: null },
        // VISIBILIDAD PÚBLICA: solo fármacos publicados.
        // pending/rejected se ocultan del módulo de salud mental al igual que de búsqueda.
        review_status: "published",
      },
      select: {
        id: true,
        generic_name: true,
        psychotropic_class: true,
        atc_code: true,
        // Señal compacta para la card del listado; el detalle completo (5 campos)
        // se sirve en GET /api/drugs/:id.
        half_life: true,
      },
      orderBy: [
        { psychotropic_class: "asc" },
        { generic_name: "asc" },
      ],
    });

    // El filtro `{ not: null }` garantiza que psychotropic_class nunca sea null
    // en los resultados, pero Prisma lo tipifica como `string | null` por el schema.
    // El cast a `string` es seguro aquí por el WHERE aplicado.
    const items: PsychotropicItem[] = rows.map((row) => ({
      id: row.id,
      generic_name: row.generic_name,
      psychotropic_class: row.psychotropic_class as string,
      atc_code: row.atc_code,
      half_life: row.half_life,
    }));

    return { items };
  }

  /**
   * Inserta un registro anónimo de búsqueda en `search_logs`.
   *
   * Nunca incluye user_id (privacidad). Si la inserción falla, se registra el
   * error y se continúa: el log es auxiliar y no debe degradar la búsqueda.
   *
   * @param query término buscado
   * @param resultCount número de resultados devueltos
   * @param country país opcional de procedencia
   */
  private async logSearch(
    query: string,
    resultCount: number,
    country?: Country,
  ): Promise<void> {
    try {
      await this.prisma.searchLog.create({
        data: {
          query,
          search_type: "text",
          result_count: resultCount,
          user_country: country ?? null,
        },
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo registrar la búsqueda en search_logs: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Mapea una fila de la tabla `drugs` (raw o modelo Prisma) al tipo `Drug`
   * de `@medex/types`.
   *
   * - `brand_names` / `adverse_effects` ya son objetos JSON deserializados.
   * - `created_at` / `updated_at` se serializan a ISO string (contrato del tipo).
   *
   * @param row fila de la tabla `drugs`
   * @returns medicamento conforme al contrato `Drug`
   */
  private mapRowToDrug(row: DrugRow): Drug {
    return {
      id: row.id,
      med_drug_id: row.med_drug_id,
      generic_name: row.generic_name,
      brand_names: (row.brand_names ?? []) as unknown as BrandName[],
      atc_code: row.atc_code,
      rxnorm_id: row.rxnorm_id,
      digemid_id: row.digemid_id,
      ndc_code: row.ndc_code,
      mechanism: row.mechanism,
      indications: row.indications,
      contraindications: row.contraindications,
      adverse_effects: (row.adverse_effects ?? []) as unknown as AdverseEffect[],
      pregnancy_category: row.pregnancy_category,
      lactation_safety: row.lactation_safety,
      posology: row.posology,
      interactions_text: row.interactions_text,
      // Modelo estructurado (0016). NULL cuando el fármaco aún no se estructuró.
      adverse_effect_groups:
        (row.adverse_effect_groups ?? null) as unknown as AdverseEffectGroup[] | null,
      posology_sections:
        (row.posology_sections ?? null) as unknown as PosologySection[] | null,
      pregnancy: row.pregnancy,
      lactation: row.lactation,
      therapeutic_margin_narrow: row.therapeutic_margin_narrow,
      drug_class: row.drug_class,
      route_of_administration: row.route_of_administration,
      is_essential_who: row.is_essential_who,
      psychotropic_class: row.psychotropic_class,
      onset_of_action: row.onset_of_action,
      half_life: row.half_life,
      discontinuation_syndrome: row.discontinuation_syndrome,
      dose_equivalence: row.dose_equivalence,
      monitoring: row.monitoring,
      created_at: row.created_at.toISOString(),
      updated_at: row.updated_at.toISOString(),
      version: row.version,
    };
  }
}
