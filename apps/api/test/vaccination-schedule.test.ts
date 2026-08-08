/**
 * Tests unitarios del módulo de Calendario de Vacunación.
 *
 * Cubre:
 *   A) VaccinationService.getFullSchedule — sin filtro de group:
 *      - devuelve los grupos en el orden canónico (prenatal → child → …)
 *      - filtra solo entradas con review_status = "published"
 *      - omite grupos sin entradas publicadas
 *      - cachea el resultado en memoria (segunda llamada no va a la BD)
 *
 *   B) VaccinationService.getFullSchedule — con filtro de group:
 *      - devuelve solo el grupo solicitado cuando group es válido
 *      - lanza BadRequestException 400 si group no es un VaccineLifeCourse
 *
 *   C) VaccinationService.getFullSchedule — resolución de med_drug_id → drug_id:
 *      - resuelve med_drug_id → drug.id en batch (no N+1)
 *      - deja drug_id = null cuando el med_drug_id no existe en la tabla drugs
 *      - deja drug_id = null cuando med_drug_id es null en la entrada
 *
 *   D) VaccinationService.getByDrug:
 *      - devuelve entradas del biológico solicitado, solo las published
 *      - devuelve array vacío si no hay entradas para ese med_drug_id
 *
 *   E) VaccinationController — validación de parámetros:
 *      - lanza 400 si group es inválido
 *      - lanza 400 si medDrugId no pasa el regex MED-[A-Z0-9-]{1,60}
 *      - acepta medDrugId en formato correcto (MED-VACUNA-BCG)
 *
 * Estrategia de mocks:
 *   - PrismaService: objeto manual con vi.fn() para vaccineScheduleEntry.findMany
 *     y drug.findMany.
 *   - env: mockeado para evitar la validación zod del entorno (patrón del proyecto).
 *   - VaccinationService: en la sección E, instanciado con mock de Prisma.
 *
 * Nota sobre el caché: entre tests de la sección A se instancia un nuevo service
 * para garantizar que el caché empieza vacío (no hay estado compartido).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException } from "@nestjs/common";

// ---------------------------------------------------------------------------
// Mocks — deben declararse ANTES de los imports del código bajo prueba.
// ---------------------------------------------------------------------------

/**
 * Mock del módulo env: evita que Zod intente validar variables de entorno
 * reales al importar módulos que llamen a loadApiEnv en el nivel de módulo.
 */
vi.mock("../src/env", () => ({
  loadApiEnv: vi.fn(() => ({
    PORT: 3001,
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://localhost:5432/test",
    THROTTLE_BURST_LIMIT: 6,
    THROTTLE_MINUTE_LIMIT: 40,
    THROTTLE_HOUR_LIMIT: 600,
  })),
}));

// ---------------------------------------------------------------------------
// Imports del código bajo prueba (DESPUÉS de los mocks).
// ---------------------------------------------------------------------------

import { VaccinationService } from "../src/vaccination/vaccination.service";
import { VaccinationController } from "../src/vaccination/vaccination.controller";

// ---------------------------------------------------------------------------
// Helpers para construir mocks de Prisma.
// ---------------------------------------------------------------------------

/**
 * Construye un mock mínimo de PrismaService con los métodos relevantes de
 * vaccineScheduleEntry y drug usados por VaccinationService.
 */
function buildPrismaMock() {
  return {
    vaccineScheduleEntry: {
      findMany: vi.fn(),
    },
    drug: {
      findMany: vi.fn(),
    },
  };
}

/** Fila publicada de ejemplo para tests de agrupación. */
const ROW_CHILD_PUBLISHED = {
  id: "entry-uuid-001",
  med_drug_id: "MED-VACUNA-BCG",
  vaccine_key: "vacuna-bcg",
  vaccine_label: "Vacuna BCG",
  life_course: "child",
  target_group: null,
  age_label: "Recién nacido",
  age_min_days: 0,
  age_max_days: null,
  dose_kind: "single",
  dose_number: null,
  dose_label: "Dosis Única",
  interval: null,
  route: "ID",
  dose_volume: "0.05 ml",
  notes: null,
  is_conditional: false,
  source_ref: "NTS N° 246-MINSA/DGIESP-2026",
  ocr_flags: [],
  is_externally_curated: false,
  sort_order: 1,
};

/** Fila prenatal publicada para verificar el orden de grupos. */
const ROW_PRENATAL_PUBLISHED = {
  ...ROW_CHILD_PUBLISHED,
  id: "entry-uuid-002",
  life_course: "prenatal",
  vaccine_key: "vacuna-dtpa",
  vaccine_label: "Vacuna Tdap",
  med_drug_id: "MED-VACUNA-DTPA",
  sort_order: 1,
};

/** Fila con med_drug_id que NO existe en drugs (para test de drug_id = null). */
const ROW_NO_DRUG_LINK = {
  ...ROW_CHILD_PUBLISHED,
  id: "entry-uuid-003",
  med_drug_id: "MED-VACUNA-SIN-FICHA",
  vaccine_key: "vacuna-sin-ficha",
  sort_order: 2,
};

/** Fila con med_drug_id null (biológico sin ficha en catálogo). */
const ROW_NULL_MED_DRUG_ID = {
  ...ROW_CHILD_PUBLISHED,
  id: "entry-uuid-004",
  med_drug_id: null,
  vaccine_key: "vacuna-null-drug",
  sort_order: 3,
};

/** Fila de la tabla drugs mockeada para la resolución batch. */
const DRUG_ROW = {
  id: "drug-uuid-bcg",
  med_drug_id: "MED-VACUNA-BCG",
};

// ---------------------------------------------------------------------------
// A) VaccinationService.getFullSchedule — sin filtro de group
// ---------------------------------------------------------------------------

describe("VaccinationService.getFullSchedule — sin filtro", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: VaccinationService;

  beforeEach(() => {
    prisma = buildPrismaMock();
    // Nuevo servicio por test → caché siempre vacío al inicio.
    service = new VaccinationService(prisma as never);
  });

  it("devuelve los grupos en el orden canónico (prenatal antes que child)", async () => {
    // Prisma devuelve filas de 2 life_courses
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
      ROW_PRENATAL_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    const result = await service.getFullSchedule();

    // prenatal debe estar antes que child en el orden canónico
    expect(result[0]?.group).toBe("prenatal");
    expect(result[1]?.group).toBe("child");
  });

  it("omite grupos sin entradas publicadas", async () => {
    // Solo hay entradas de 'child'
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    const result = await service.getFullSchedule();

    expect(result).toHaveLength(1);
    expect(result[0]?.group).toBe("child");
  });

  it("filtra solo entradas published (la query ya filtra en WHERE review_status)", async () => {
    // El mock de Prisma solo devuelve lo que haría la query con WHERE published.
    // Este test verifica que el service pasa review_status = 'published' al WHERE.
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([]);

    await service.getFullSchedule();

    expect(prisma.vaccineScheduleEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { review_status: "published" },
      }),
    );
  });

  it("segunda llamada usa el caché (findMany se llama solo una vez)", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    // Primera llamada: va a la BD.
    await service.getFullSchedule();
    // Segunda llamada: debe usar el caché.
    await service.getFullSchedule();

    expect(prisma.vaccineScheduleEntry.findMany).toHaveBeenCalledTimes(1);
  });

  it("devuelve array vacío si no hay entradas publicadas", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([]);
    prisma.drug.findMany.mockResolvedValue([]);

    const result = await service.getFullSchedule();

    expect(result).toEqual([]);
  });

  it("expone el label en español correcto para cada grupo", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
      ROW_PRENATAL_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([]);

    const result = await service.getFullSchedule();

    const prenatalGroup = result.find((g) => g.group === "prenatal");
    const childGroup = result.find((g) => g.group === "child");
    expect(prenatalGroup?.label).toBe("Período prenatal (gestante)");
    expect(childGroup?.label).toBe("Niñas y niños");
  });
});

// ---------------------------------------------------------------------------
// B) VaccinationService.getFullSchedule — con filtro de group
// ---------------------------------------------------------------------------

describe("VaccinationService.getFullSchedule — con filtro de group", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: VaccinationService;

  beforeEach(() => {
    prisma = buildPrismaMock();
    service = new VaccinationService(prisma as never);
  });

  it("devuelve solo el grupo solicitado cuando group es válido", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
      ROW_PRENATAL_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    const result = await service.getFullSchedule("child");

    expect(result).toHaveLength(1);
    expect(result[0]?.group).toBe("child");
  });

  it("devuelve array vacío si el group válido no tiene entradas", async () => {
    // Solo hay entradas de child, se pide adult
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([]);

    const result = await service.getFullSchedule("adult");

    expect(result).toEqual([]);
  });

  it("lanza BadRequestException si group no es un VaccineLifeCourse válido", async () => {
    // No necesita llamar a Prisma: la validación ocurre antes de la query.
    await expect(
      service.getFullSchedule("invalid_group"),
    ).rejects.toThrow(BadRequestException);
  });

  it("lanza BadRequestException con mensaje que lista los valores válidos", async () => {
    await expect(
      service.getFullSchedule("kids"),
    ).rejects.toThrow(/prenatal/);
  });
});

// ---------------------------------------------------------------------------
// C) VaccinationService.getFullSchedule — resolución med_drug_id → drug_id
// ---------------------------------------------------------------------------

describe("VaccinationService.getFullSchedule — resolución med_drug_id → drug_id", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: VaccinationService;

  beforeEach(() => {
    prisma = buildPrismaMock();
    service = new VaccinationService(prisma as never);
  });

  it("resuelve med_drug_id → drug_id correctamente", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    // drug.findMany devuelve la fila correspondiente a MED-VACUNA-BCG
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    const result = await service.getFullSchedule();

    const entry = result[0]?.entries[0];
    // med_drug_id y ocr_flags son INTERNOS y NO se exponen en la respuesta pública;
    // la resolución interna med_drug_id → drug_id se valida vía drug_id.
    expect(entry?.drug_id).toBe("drug-uuid-bcg");
    expect(entry).not.toHaveProperty("med_drug_id");
    expect(entry).not.toHaveProperty("ocr_flags");
  });

  it("deja drug_id = null cuando el med_drug_id no existe en drugs", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_NO_DRUG_LINK,
    ]);
    // drug.findMany no devuelve nada para MED-VACUNA-SIN-FICHA
    prisma.drug.findMany.mockResolvedValue([]);

    const result = await service.getFullSchedule();

    const entry = result[0]?.entries[0];
    expect(entry?.drug_id).toBeNull();
  });

  it("deja drug_id = null cuando med_drug_id es null en la entrada", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_NULL_MED_DRUG_ID,
    ]);
    prisma.drug.findMany.mockResolvedValue([]);

    const result = await service.getFullSchedule();

    const entry = result[0]?.entries[0];
    expect(entry?.drug_id).toBeNull();
  });

  it("resuelve múltiples med_drug_id en una sola llamada a drug.findMany (no N+1)", async () => {
    const rows = [
      { ...ROW_CHILD_PUBLISHED, id: "e1", med_drug_id: "MED-VACUNA-BCG", sort_order: 1 },
      { ...ROW_CHILD_PUBLISHED, id: "e2", med_drug_id: "MED-VACUNA-DTPA", sort_order: 2 },
      { ...ROW_CHILD_PUBLISHED, id: "e3", med_drug_id: "MED-VACUNA-BCG", sort_order: 3 }, // mismo que e1
    ];
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue(rows);
    prisma.drug.findMany.mockResolvedValue([
      { id: "drug-uuid-bcg", med_drug_id: "MED-VACUNA-BCG" },
      { id: "drug-uuid-dtpa", med_drug_id: "MED-VACUNA-DTPA" },
    ]);

    await service.getFullSchedule();

    // drug.findMany debe haberse llamado exactamente una vez (no N+1)
    expect(prisma.drug.findMany).toHaveBeenCalledTimes(1);
    // La query debe incluir solo IDs únicos
    expect(prisma.drug.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          med_drug_id: {
            in: expect.arrayContaining(["MED-VACUNA-BCG", "MED-VACUNA-DTPA"]),
          },
        },
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// D) VaccinationService.getByDrug
// ---------------------------------------------------------------------------

describe("VaccinationService.getByDrug", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: VaccinationService;

  beforeEach(() => {
    prisma = buildPrismaMock();
    service = new VaccinationService(prisma as never);
  });

  it("devuelve entradas del biológico solicitado con drug_id resuelto", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    const result = await service.getByDrug("MED-VACUNA-BCG");

    expect(result).toHaveLength(1);
    expect(result[0]?.vaccine_key).toBe("vacuna-bcg");
    expect(result[0]?.drug_id).toBe("drug-uuid-bcg");
  });

  it("filtra por med_drug_id y review_status = published en la query", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([]);
    prisma.drug.findMany.mockResolvedValue([]);

    await service.getByDrug("MED-VACUNA-BCG");

    expect(prisma.vaccineScheduleEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          med_drug_id: "MED-VACUNA-BCG",
          review_status: "published",
        },
      }),
    );
  });

  it("devuelve array vacío si no hay entradas para ese med_drug_id", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([]);
    prisma.drug.findMany.mockResolvedValue([]);

    const result = await service.getByDrug("MED-VACUNA-INEXISTENTE");

    expect(result).toEqual([]);
  });

  it("ordena por sort_order en la query (orderBy: [{ sort_order: asc }])", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([]);
    prisma.drug.findMany.mockResolvedValue([]);

    await service.getByDrug("MED-VACUNA-BCG");

    expect(prisma.vaccineScheduleEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ sort_order: "asc" }],
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// E) VaccinationController — validación de parámetros
// ---------------------------------------------------------------------------

describe("VaccinationController — validación de parámetros", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: VaccinationService;
  let controller: VaccinationController;

  beforeEach(() => {
    prisma = buildPrismaMock();
    service = new VaccinationService(prisma as never);
    controller = new VaccinationController(service);
  });

  it("lanza BadRequestException si group no es un VaccineLifeCourse válido", async () => {
    await expect(controller.getSchedule("invalid")).rejects.toThrow(
      BadRequestException,
    );
  });

  it("acepta group válido y devuelve respuesta del servicio", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    const result = await controller.getSchedule("child");

    expect(Array.isArray(result)).toBe(true);
  });

  it("lanza BadRequestException si medDrugId no pasa el regex MED-[A-Z0-9-]{1,60}", async () => {
    await expect(controller.getByDrug("../admin")).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getByDrug("medvacunabcg")).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getByDrug("")).rejects.toThrow(BadRequestException);
    await expect(
      controller.getByDrug("MED-vacuna-bcg"), // lowercase → inválido
    ).rejects.toThrow(BadRequestException);
  });

  it("acepta medDrugId en formato correcto MED-[A-Z0-9-]{1,60}", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    const result = await controller.getByDrug("MED-VACUNA-BCG");

    expect(Array.isArray(result)).toBe(true);
  });

  it("devuelve 400 con mensaje que incluye el formato esperado cuando medDrugId es inválido", async () => {
    let caughtError: BadRequestException | null = null;
    try {
      await controller.getByDrug("no-es-valido");
    } catch (err) {
      if (err instanceof BadRequestException) {
        caughtError = err;
      }
    }
    expect(caughtError).not.toBeNull();
    expect(JSON.stringify(caughtError?.getResponse())).toContain("MED-");
  });

  it("acepta group = undefined (sin filtro) y devuelve todos los grupos", async () => {
    prisma.vaccineScheduleEntry.findMany.mockResolvedValue([
      ROW_CHILD_PUBLISHED,
      ROW_PRENATAL_PUBLISHED,
    ]);
    prisma.drug.findMany.mockResolvedValue([DRUG_ROW]);

    // undefined como group → sin filtro
    const result = await controller.getSchedule(undefined);

    expect(result.length).toBeGreaterThanOrEqual(1);
  });
});
