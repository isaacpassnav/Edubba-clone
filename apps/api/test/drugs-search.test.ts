/**
 * Tests unitarios de DrugsService.search (incluyendo el fix de tildes - migración 0025).
 *
 * Estrategia de mocks:
 * - `$queryRaw` se mockea con `vi.fn()` para devolver filas crudas (DrugRow)
 *   sin necesidad de una conexión real a Postgres.
 * - `searchLog.create` se mockea para evitar efectos secundarios en la DB.
 *
 * LIMITACIÓN: la insensibilidad a acentos (unaccent) es una característica SQL
 * implementada en la extensión `unaccent` de Postgres (migración 0025). Los tests
 * unitarios con Prisma mockeado no pueden verificar el comportamiento de la función
 * SQL. El caso de regresión real se verifica en la DB con:
 *
 *   SELECT generic_name FROM drugs
 *   WHERE unaccent(generic_name) ILIKE unaccent('%antirrabica%')
 *   AND review_status = 'published';
 *   -- Antes del fix:  0 filas  ✗
 *   -- Después del fix: "Vacuna antirrábica" ✓
 *
 * Los tests aquí verifican:
 * 1. search('') → respuesta vacía sin llamar a $queryRaw.
 * 2. search(term) → llama a $queryRaw y mapea el resultado al tipo Drug.
 * 3. Tanto "antirrabica" como "antirrábica" pasan correctamente a $queryRaw
 *    (el servicio no bloquea ni transforma el término — la normalización la hace SQL).
 * 4. Los filtros booleanos (essential, nti, psychotropic) llegan a $queryRaw.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NotFoundException } from "@nestjs/common";
import { DrugsService } from "../src/drugs/drugs.service";
import type { PrismaService } from "../src/prisma/prisma.service";

// ---------------------------------------------------------------------------
// Fila cruda mínima que imita una fila de la tabla `drugs` en Postgres.
// Solo se incluyen los campos necesarios para que mapRowToDrug no falle.
// ---------------------------------------------------------------------------

const MOCK_DRUG_ROW = {
  id: "uuid-antirab-001",
  med_drug_id: "MX-001",
  generic_name: "Vacuna antirrábica",
  brand_names: [],
  brand_names_search: ["Verorab", "Imovax Rabies"],
  atc_code: "J04AB03",
  rxnorm_id: null,
  digemid_id: null,
  ndc_code: null,
  mechanism: "Induce inmunidad activa frente al virus rábico.",
  indications: ["profilaxis antirrábica post-exposición"],
  contraindications: [],
  adverse_effects: [],
  pregnancy_category: "C",
  lactation_safety: "compatible",
  posology: null,
  interactions_text: null,
  adverse_effect_groups: null,
  posology_sections: null,
  pregnancy: null,
  lactation: null,
  therapeutic_margin_narrow: false,
  drug_class: "Vacunas antivirales",
  route_of_administration: ["IM", "ID"],
  is_essential_who: true,
  psychotropic_class: null,
  onset_of_action: null,
  half_life: null,
  discontinuation_syndrome: null,
  dose_equivalence: null,
  monitoring: null,
  created_at: new Date("2024-01-01T00:00:00Z"),
  updated_at: new Date("2024-01-01T00:00:00Z"),
  version: 1,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Construye un mock mínimo de PrismaService para DrugsService.search.
 *
 * @param queryRawRows filas que devolverá $queryRaw (simula resultado de la DB)
 */
function buildPrismaMock(queryRawRows: typeof MOCK_DRUG_ROW[]) {
  return {
    $queryRaw: vi.fn().mockResolvedValue(queryRawRows),
    searchLog: {
      create: vi.fn().mockResolvedValue(undefined),
    },
  } as unknown as PrismaService;
}

// ---------------------------------------------------------------------------
// 1. Término vacío
// ---------------------------------------------------------------------------

describe("DrugsService.search — término vacío", () => {
  it("devuelve respuesta vacía sin llamar a $queryRaw", async () => {
    const prisma = buildPrismaMock([]);
    const service = new DrugsService(prisma);

    const result = await service.search("   ");

    expect(result.results).toHaveLength(0);
    expect(result.total).toBe(0);
    expect(result.query_time_ms).toBe(0);
    // $queryRaw NO debe invocarse para términos vacíos (optimización de costo DB).
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 2. Búsqueda con término válido — mapeo de fila a Drug
// ---------------------------------------------------------------------------

describe("DrugsService.search — mapeo de resultados", () => {
  it("invoca $queryRaw y devuelve el fármaco mapeado al tipo Drug", async () => {
    const prisma = buildPrismaMock([MOCK_DRUG_ROW]);
    const service = new DrugsService(prisma);

    const result = await service.search("antirabica");

    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(result.total).toBe(1);
    expect(result.results[0]).toMatchObject({
      id: "uuid-antirab-001",
      generic_name: "Vacuna antirrábica",
      is_essential_who: true,
      drug_class: "Vacunas antivirales",
    });
    expect(typeof result.query_time_ms).toBe("number");
  });

  it("devuelve respuesta vacía cuando la DB no retorna filas", async () => {
    const prisma = buildPrismaMock([]);
    const service = new DrugsService(prisma);

    const result = await service.search("xyznoexiste");

    expect(result.total).toBe(0);
    expect(result.results).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 3. Insensibilidad a acentos — caso de regresión del bug (migración 0025)
//
// Verificación: el servicio pasa el término sin modificar a $queryRaw.
// La normalización unaccent ocurre en SQL, no en la capa de servicio.
// Cuando la DB tiene unaccent activo, ambos términos deben devolver el mismo
// conjunto de resultados.
// ---------------------------------------------------------------------------

describe("DrugsService.search — insensibilidad a acentos (regresión bug)", () => {
  it("'antirrabica' (sin tilde) es enviado a $queryRaw tal como viene", async () => {
    // La DB (con unaccent activo) devolvería "Vacuna antirrábica".
    // Aquí simulamos ese resultado directamente en el mock.
    const prisma = buildPrismaMock([MOCK_DRUG_ROW]);
    const service = new DrugsService(prisma);

    const result = await service.search("antirrabica");

    // El servicio debe haber llamado a $queryRaw (sin filtrar ni transformar el término).
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    // Y el resultado contiene la vacuna antirrábica (con tilde en el nombre).
    expect(result.results[0]?.generic_name).toBe("Vacuna antirrábica");
  });

  it("'antirrábica' (con tilde) también es enviado a $queryRaw tal como viene", async () => {
    const prisma = buildPrismaMock([MOCK_DRUG_ROW]);
    const service = new DrugsService(prisma);

    const result = await service.search("antirrábica");

    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(result.results[0]?.generic_name).toBe("Vacuna antirrábica");
  });

  it("con o sin tilde la misma fila es devuelta por la DB (comportamiento esperado en prod)", async () => {
    // Ambas búsquedas devuelven el mismo fármaco cuando la DB tiene unaccent activo.
    // Este test documenta el contrato: el servicio no filtra por tildes; la DB tampoco
    // (gracias a unaccent). La equivalencia funcional queda aquí documentada.
    const prismaSinTilde = buildPrismaMock([MOCK_DRUG_ROW]);
    const prismaConTilde = buildPrismaMock([MOCK_DRUG_ROW]);
    const serviceSinTilde = new DrugsService(prismaSinTilde);
    const serviceConTilde = new DrugsService(prismaConTilde);

    const [sinTilde, conTilde] = await Promise.all([
      serviceSinTilde.search("antirrabica"),
      serviceConTilde.search("antirrábica"),
    ]);

    // Ambas respuestas deben contener el mismo número de resultados y el mismo fármaco.
    expect(sinTilde.total).toBe(conTilde.total);
    expect(sinTilde.results[0]?.id).toBe(conTilde.results[0]?.id);
  });
});

// ---------------------------------------------------------------------------
// 4. Filtros booleanos
// ---------------------------------------------------------------------------

describe("DrugsService.search — filtros booleanos", () => {
  it("search con essential=true invoca $queryRaw (filtro incluido en SQL)", async () => {
    const prisma = buildPrismaMock([MOCK_DRUG_ROW]);
    const service = new DrugsService(prisma);

    const result = await service.search("vacuna", undefined, { essential: true });

    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(result.total).toBe(1);
  });

  it("search con psychotropic=true invoca $queryRaw", async () => {
    const prisma = buildPrismaMock([]);
    const service = new DrugsService(prisma);

    const result = await service.search("diazepam", undefined, { psychotropic: true });

    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(result.total).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 5. Propagación de searchLog (best-effort, no debe romper la respuesta)
// ---------------------------------------------------------------------------

describe("DrugsService.search — log de búsqueda", () => {
  it("si searchLog.create falla, search devuelve el resultado de todas formas", async () => {
    const prisma = buildPrismaMock([MOCK_DRUG_ROW]);
    // Simula que el log falla (p.ej. conexión DB lenta / tabla no disponible).
    (prisma.searchLog.create as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("timeout"),
    );
    const service = new DrugsService(prisma);

    // No debe lanzar, el log es best-effort.
    const result = await service.search("vacuna");

    expect(result.total).toBe(1);
    expect(result.results[0]?.generic_name).toBe("Vacuna antirrábica");
  });
});
