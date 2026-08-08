/**
 * Tests unitarios de ScaleMeasurementsService — Mediciones de escalas (EHR-lite).
 *
 * Estrategia de mocks (idéntica a session-notes.service.test.ts):
 *   - PrismaService: objeto manual con métodos vi.fn() para:
 *       patient.findUnique (usado por assertPatientOwned),
 *       scaleMeasurement.create / findUnique / findMany / update,
 *       patientAccessLog.create.
 *   - patient-crypto: encryptNullable → "enc(<valor>)" o null si vacío;
 *     decryptNullable invierte "enc(<valor>)" → "<valor>". Los tests son
 *     independientes de la clave AES real.
 *
 * Casos cubiertos:
 *   create()   → paciente ajeno / null → 404 + log access_denied (create no se llama).
 *   create()   → paciente propio → score/scale_id/severity sin cifrar; note_enc CIFRADA; log "create".
 *   getById()  → medición propia → note descifrada; score/scale_id en claro; log "view".
 *   getById()  → owner distinto → 404 + log access_denied.
 *   getById()  → med_patient_id distinto → 404 + log access_denied.
 *   list()     → filtra por med_patient_id + owner; con scaleId filtra scale_id; sin él no;
 *                archived=false → where archived_at null; archived=true no filtra; orderBy measured_at asc.
 *   update()   → medición ajena → 404 (update NO se llama); propia → update + log "update";
 *                note se cifra; score va sin cifrar.
 *   archive()  → medición ajena → 404; propia → update con archived_at + log "archive".
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NotFoundException } from "@nestjs/common";

// ---------------------------------------------------------------------------
// Mock de patient-crypto (cifrado predecible, sin clave AES real).
// ---------------------------------------------------------------------------
vi.mock("../src/patients/patient-crypto", () => ({
  /**
   * Cifrado simulado: devuelve `enc(<valor>)` o null para vacíos.
   * @param value texto a "cifrar"
   * @returns representación simulada o null
   */
  encryptNullable: vi.fn((value: string | null | undefined) => {
    if (value === null || value === undefined || value === "") return null;
    return `enc(${value})`;
  }),
  /**
   * Descifrado simulado: invierte `enc(<valor>)` → `<valor>`.
   * @param stored valor "cifrado", o null
   * @returns texto original o null
   */
  decryptNullable: vi.fn((stored: string | null) => {
    if (stored === null) return null;
    const match = /^enc\((.+)\)$/.exec(stored);
    return match ? match[1]! : stored;
  }),
}));

// ---------------------------------------------------------------------------
// Mock del módulo env para evitar validación Zod al importar el service.
// ---------------------------------------------------------------------------
vi.mock("../src/env", () => ({
  loadApiEnv: vi.fn(() => ({
    PORT: 3001,
    NODE_ENV: "test",
    PATIENT_ENCRYPTION_KEY:
      "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  })),
}));

// Los imports del service y helpers DEBEN ir después de los mocks.
import { ScaleMeasurementsService } from "../src/patients/scale-measurements.service";
import type { AuditContext } from "../src/patients/patients.service";
import type {
  CreateScaleMeasurementInput,
  UpdateScaleMeasurementInput,
} from "@medex/types";
import { encryptNullable } from "../src/patients/patient-crypto";

// ---------------------------------------------------------------------------
// Constantes de fixtures.
// ---------------------------------------------------------------------------

const NOW = new Date("2026-06-21T12:00:00Z");

/** Auth uid del clínico dueño. */
const OWNER_ID = "clinico-owner-001";

/** Auth uid de otro clínico (nunca debe ver los datos del primero). */
const OTHER_OWNER_ID = "clinico-otro-999";

/** UUID del paciente que pertenece a OWNER_ID. */
const PATIENT_ID = "patient-uuid-001";

/** UUID de otro paciente (de otro clínico). */
const OTHER_PATIENT_ID = "patient-uuid-otro-002";

/** UUID de la medición de escala. */
const MEASUREMENT_ID = "measurement-uuid-001";

/** Contexto de auditoría fijo para todos los tests. */
const AUDIT: AuditContext = { ip: "127.0.0.1", userAgent: "vitest" };

/** DTO mínimo para crear una medición de escala PHQ-9. */
const CREATE_DTO: CreateScaleMeasurementInput = {
  scale_id: "phq9",
  scale_name: "PHQ-9",
  score: 14,
  max_score: 27,
  severity: "moderada",
  measured_at: "2026-06-21",
  note: "Paciente refiere insomnio y anhedonia persistente.",
};

/** DTO parcial para actualizar score y note. */
const UPDATE_DTO: UpdateScaleMeasurementInput = {
  score: 8,
  note: "Mejoría notable tras ajuste de medicación.",
};

// ---------------------------------------------------------------------------
// Fila devuelta por scaleMeasurement.create.
// ---------------------------------------------------------------------------
const MEASUREMENT_ROW_CREATED = {
  id: MEASUREMENT_ID,
  created_at: NOW,
};

// ---------------------------------------------------------------------------
// Fila completa devuelta por scaleMeasurement.findUnique (para getById).
// ---------------------------------------------------------------------------
const MEASUREMENT_ROW_FULL = {
  id: MEASUREMENT_ID,
  med_patient_id: PATIENT_ID,
  owner_user_id: OWNER_ID,
  scale_id: "phq9",
  scale_name: "PHQ-9",
  score: 14,
  max_score: 27,
  severity: "moderada",
  measured_at: NOW,
  note_enc: "enc(Paciente refiere insomnio y anhedonia persistente.)",
  archived_at: null,
  created_at: NOW,
  updated_at: NOW,
};

// ---------------------------------------------------------------------------
// Helper: construye el mock de PrismaService.
// ---------------------------------------------------------------------------

/**
 * Construye un mock mínimo de PrismaService con todos los métodos como vi.fn().
 * Los valores por defecto son los del "happy path" (owner correcto, medición completa).
 */
function buildPrismaMock() {
  // patient.findUnique — usado por assertPatientOwned.
  const patientFindUnique = vi
    .fn()
    .mockResolvedValue({ owner_user_id: OWNER_ID });

  // scaleMeasurement.*
  const scaleMeasurementCreate = vi
    .fn()
    .mockResolvedValue(MEASUREMENT_ROW_CREATED);
  const scaleMeasurementFindUnique = vi
    .fn()
    .mockResolvedValue(MEASUREMENT_ROW_FULL);
  const scaleMeasurementFindMany = vi.fn().mockResolvedValue([]);
  const scaleMeasurementUpdate = vi.fn().mockResolvedValue({
    id: MEASUREMENT_ID,
    archived_at: NOW,
    updated_at: NOW,
  });

  // patientAccessLog.create — auditoría.
  const patientAccessLogCreate = vi.fn().mockResolvedValue({});

  return {
    patient: {
      findUnique: patientFindUnique,
    },
    scaleMeasurement: {
      create: scaleMeasurementCreate,
      findUnique: scaleMeasurementFindUnique,
      findMany: scaleMeasurementFindMany,
      update: scaleMeasurementUpdate,
    },
    patientAccessLog: {
      create: patientAccessLogCreate,
    },
  };
}

// ---------------------------------------------------------------------------
// Reseteamos mocks entre tests para evitar contaminación de llamadas.
// ---------------------------------------------------------------------------
beforeEach(() => {
  vi.clearAllMocks();
});

// ===========================================================================
// create()
// ===========================================================================
describe("ScaleMeasurementsService.create()", () => {
  it(
    "lanza NotFoundException y NO llama scaleMeasurement.create " +
      "cuando el paciente pertenece a otro clínico",
    async () => {
      const prisma = buildPrismaMock();
      // El paciente existe pero pertenece a otro owner.
      prisma.patient.findUnique.mockResolvedValue({
        owner_user_id: OTHER_OWNER_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT),
      ).rejects.toThrow(NotFoundException);

      // La medición jamás debe crearse si el ownership falla.
      expect(prisma.scaleMeasurement.create).not.toHaveBeenCalled();

      // Debe escribir log de acceso denegado.
      expect(prisma.patientAccessLog.create).toHaveBeenCalledOnce();
      const logArg = prisma.patientAccessLog.create.mock.calls[0]?.[0];
      expect(logArg?.data?.action).toBe("access_denied");
      expect(logArg?.data?.actor_user_id).toBe(OWNER_ID);
    },
  );

  it(
    "lanza NotFoundException y NO llama scaleMeasurement.create " +
      "cuando el paciente no existe (findUnique devuelve null)",
    async () => {
      const prisma = buildPrismaMock();
      prisma.patient.findUnique.mockResolvedValue(null);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.scaleMeasurement.create).not.toHaveBeenCalled();

      const logArg = prisma.patientAccessLog.create.mock.calls[0]?.[0];
      expect(logArg?.data?.action).toBe("access_denied");
    },
  );

  it(
    "con paciente propio: llama encryptNullable SOLO en el campo note " +
      "y lo pasa como note_enc cifrado",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      // encryptNullable solo debe llamarse con la nota.
      expect(encryptNullable).toHaveBeenCalledWith(CREATE_DTO.note);
      // encryptNullable NO debe llamarse con score ni scale_id ni severity.
      expect(encryptNullable).not.toHaveBeenCalledWith(CREATE_DTO.score);
      expect(encryptNullable).not.toHaveBeenCalledWith(CREATE_DTO.scale_id);
      expect(encryptNullable).not.toHaveBeenCalledWith(CREATE_DTO.severity);

      // Verificamos que scaleMeasurement.create recibió note_enc cifrada.
      const createArg = prisma.scaleMeasurement.create.mock.calls[0]?.[0];
      expect(createArg?.data?.note_enc).toBe(`enc(${CREATE_DTO.note})`);
    },
  );

  it(
    "con paciente propio: score/scale_id/severity/measured_at van SIN cifrar " +
      "en scaleMeasurement.create",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      const createArg = prisma.scaleMeasurement.create.mock.calls[0]?.[0];
      // Campos estructurados en claro para poder graficar/ordenar.
      expect(createArg?.data?.score).toBe(14);
      expect(createArg?.data?.scale_id).toBe("phq9");
      expect(createArg?.data?.severity).toBe("moderada");
      expect(createArg?.data?.max_score).toBe(27);
      // measured_at se convierte a Date.
      expect(createArg?.data?.measured_at).toBeInstanceOf(Date);
    },
  );

  it(
    "con paciente propio: scaleMeasurement.create recibe " +
      "med_patient_id y owner_user_id correctos",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      const createArg = prisma.scaleMeasurement.create.mock.calls[0]?.[0];
      expect(createArg?.data?.med_patient_id).toBe(PATIENT_ID);
      expect(createArg?.data?.owner_user_id).toBe(OWNER_ID);
    },
  );

  it(
    "con paciente propio: escribe log 'create' con meta entity='scale_measurement' " +
      "y meta.scale_id",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      // Tras crear la medición, se escribe un único log de auditoría.
      expect(prisma.patientAccessLog.create).toHaveBeenCalledOnce();
      const logArg = prisma.patientAccessLog.create.mock.calls[0]?.[0];
      expect(logArg?.data?.action).toBe("create");
      expect(logArg?.data?.actor_user_id).toBe(OWNER_ID);
      expect(
        (logArg?.data?.meta as Record<string, unknown>)?.entity,
      ).toBe("scale_measurement");
      expect(
        (logArg?.data?.meta as Record<string, unknown>)?.scale_id,
      ).toBe("phq9");
    },
  );

  it("devuelve { id, created_at } de la medición creada", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new ScaleMeasurementsService(prisma as any);

    const result = await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

    expect(result.id).toBe(MEASUREMENT_ID);
    expect(result.created_at).toBe(NOW.toISOString());
  });

  it(
    "con note nula: encryptNullable devuelve null y note_enc es null en create",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      const dtoSinNota: CreateScaleMeasurementInput = {
        ...CREATE_DTO,
        note: null,
      };
      await service.create(OWNER_ID, PATIENT_ID, dtoSinNota, AUDIT);

      const createArg = prisma.scaleMeasurement.create.mock.calls[0]?.[0];
      expect(createArg?.data?.note_enc).toBeNull();
    },
  );
});

// ===========================================================================
// getById()
// ===========================================================================
describe("ScaleMeasurementsService.getById()", () => {
  it(
    "medición propia: note se descifra con decryptNullable; " +
      "score/scale_id quedan tal cual",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      const result = await service.getById(
        OWNER_ID,
        PATIENT_ID,
        MEASUREMENT_ID,
        AUDIT,
      );

      // decryptNullable invierte "enc(...)" → texto original.
      expect(result.note).toBe(
        "Paciente refiere insomnio y anhedonia persistente.",
      );
      // score y scale_id NO deben transformarse: llegan en claro desde la BD.
      expect(result.score).toBe(14);
      expect(result.scale_id).toBe("phq9");
      expect(result.severity).toBe("moderada");
      expect(result.id).toBe(MEASUREMENT_ID);
      expect(result.med_patient_id).toBe(PATIENT_ID);
    },
  );

  it("medición propia: escribe log 'view' con meta entity='scale_measurement'", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new ScaleMeasurementsService(prisma as any);

    await service.getById(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, AUDIT);

    // patientAccessLog.create se llama para el "view".
    const logCalls = prisma.patientAccessLog.create.mock.calls;
    const viewLog = logCalls.find(
      (c) => c[0]?.data?.action === "view",
    );
    expect(viewLog).toBeDefined();
    expect(
      (viewLog![0]?.data?.meta as Record<string, unknown>)?.entity,
    ).toBe("scale_measurement");
  });

  it(
    "medición de owner distinto: lanza NotFoundException y escribe log 'access_denied'",
    async () => {
      const prisma = buildPrismaMock();
      // El assertPatientOwned pasa (el paciente es del owner), pero la medición
      // pertenece a otro clínico.
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        ...MEASUREMENT_ROW_FULL,
        owner_user_id: OTHER_OWNER_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.getById(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, AUDIT),
      ).rejects.toThrow(NotFoundException);

      // Debe existir al menos un log de access_denied.
      const logCalls = prisma.patientAccessLog.create.mock.calls;
      const deniedLog = logCalls.find(
        (c) => c[0]?.data?.action === "access_denied",
      );
      expect(deniedLog).toBeDefined();
      expect(deniedLog![0]?.data?.actor_user_id).toBe(OWNER_ID);
    },
  );

  it(
    "medición con med_patient_id distinto al patientId de ruta: " +
      "lanza NotFoundException y escribe log 'access_denied'",
    async () => {
      const prisma = buildPrismaMock();
      // La medición existe y pertenece al owner, pero su med_patient_id es de otro paciente.
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        ...MEASUREMENT_ROW_FULL,
        med_patient_id: OTHER_PATIENT_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        // Pedimos la medición con PATIENT_ID, pero la medición es de OTHER_PATIENT_ID.
        service.getById(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, AUDIT),
      ).rejects.toThrow(NotFoundException);

      const logCalls = prisma.patientAccessLog.create.mock.calls;
      const deniedLog = logCalls.find(
        (c) => c[0]?.data?.action === "access_denied",
      );
      expect(deniedLog).toBeDefined();
    },
  );

  it(
    "medición inexistente (findUnique devuelve null): " +
      "lanza NotFoundException y escribe log 'access_denied'",
    async () => {
      const prisma = buildPrismaMock();
      prisma.scaleMeasurement.findUnique.mockResolvedValue(null);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.getById(OWNER_ID, PATIENT_ID, "no-existe", AUDIT),
      ).rejects.toThrow(NotFoundException);

      const logCalls = prisma.patientAccessLog.create.mock.calls;
      const deniedLog = logCalls.find(
        (c) => c[0]?.data?.action === "access_denied",
      );
      expect(deniedLog).toBeDefined();
    },
  );
});

// ===========================================================================
// list()
// ===========================================================================
describe("ScaleMeasurementsService.list()", () => {
  it(
    "pasa archived_at: null al where cuando includeArchived es false " +
      "(excluye archivadas por defecto)",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await service.list(OWNER_ID, PATIENT_ID, undefined, false, AUDIT);

      const findManyArg = prisma.scaleMeasurement.findMany.mock.calls[0]?.[0];
      expect(findManyArg?.where?.archived_at).toBeNull();
    },
  );

  it(
    "no agrega archived_at al where cuando includeArchived es true " +
      "(incluye todas las mediciones)",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await service.list(OWNER_ID, PATIENT_ID, undefined, true, AUDIT);

      const findManyArg = prisma.scaleMeasurement.findMany.mock.calls[0]?.[0];
      expect(findManyArg?.where?.archived_at).toBeUndefined();
    },
  );

  it("filtra siempre por med_patient_id y owner_user_id del clínico", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new ScaleMeasurementsService(prisma as any);

    await service.list(OWNER_ID, PATIENT_ID, undefined, false, AUDIT);

    const findManyArg = prisma.scaleMeasurement.findMany.mock.calls[0]?.[0];
    expect(findManyArg?.where?.med_patient_id).toBe(PATIENT_ID);
    expect(findManyArg?.where?.owner_user_id).toBe(OWNER_ID);
  });

  it("cuando se pasa scaleId, agrega scale_id al where", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new ScaleMeasurementsService(prisma as any);

    await service.list(OWNER_ID, PATIENT_ID, "phq9", false, AUDIT);

    const findManyArg = prisma.scaleMeasurement.findMany.mock.calls[0]?.[0];
    expect(findManyArg?.where?.scale_id).toBe("phq9");
  });

  it("cuando scaleId es undefined, NO agrega scale_id al where", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new ScaleMeasurementsService(prisma as any);

    await service.list(OWNER_ID, PATIENT_ID, undefined, false, AUDIT);

    const findManyArg = prisma.scaleMeasurement.findMany.mock.calls[0]?.[0];
    expect(findManyArg?.where?.scale_id).toBeUndefined();
  });

  it("ordena por measured_at ascendente (para graficar evolución temporal)", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new ScaleMeasurementsService(prisma as any);

    await service.list(OWNER_ID, PATIENT_ID, undefined, false, AUDIT);

    const findManyArg = prisma.scaleMeasurement.findMany.mock.calls[0]?.[0];
    expect(findManyArg?.orderBy?.measured_at).toBe("asc");
  });

  it(
    "lanza NotFoundException cuando el paciente no pertenece al clínico " +
      "(assertPatientOwned falla antes de findMany)",
    async () => {
      const prisma = buildPrismaMock();
      prisma.patient.findUnique.mockResolvedValue({
        owner_user_id: OTHER_OWNER_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.list(OWNER_ID, PATIENT_ID, undefined, false, AUDIT),
      ).rejects.toThrow(NotFoundException);

      // findMany jamás debe ejecutarse si el ownership falla.
      expect(prisma.scaleMeasurement.findMany).not.toHaveBeenCalled();
    },
  );

  it(
    "mapea las filas devueltas a ScaleMeasurementSummary " +
      "(fechas a ISO 8601, sin note)",
    async () => {
      const prisma = buildPrismaMock();
      prisma.scaleMeasurement.findMany.mockResolvedValue([
        {
          id: "m-1",
          med_patient_id: PATIENT_ID,
          scale_id: "phq9",
          scale_name: "PHQ-9",
          score: 14,
          max_score: 27,
          severity: "moderada",
          measured_at: NOW,
          archived_at: null,
          created_at: NOW,
          updated_at: NOW,
        },
      ]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      const result = await service.list(OWNER_ID, PATIENT_ID, undefined, false, AUDIT);

      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe("m-1");
      expect(result[0]?.scale_id).toBe("phq9");
      expect(result[0]?.score).toBe(14);
      expect(result[0]?.measured_at).toBe(NOW.toISOString());
      expect(result[0]?.archived_at).toBeNull();
      // list() no expone la nota cifrada.
      expect("note" in (result[0] ?? {})).toBe(false);
    },
  );
});

// ===========================================================================
// update()
// ===========================================================================
describe("ScaleMeasurementsService.update()", () => {
  it(
    "lanza NotFoundException cuando la medición es de otro owner " +
      "(assertMeasurementOwned) y NO llama scaleMeasurement.update",
    async () => {
      const prisma = buildPrismaMock();
      // assertMeasurementOwned usa scaleMeasurement.findUnique.
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OTHER_OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.update(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, UPDATE_DTO, AUDIT),
      ).rejects.toThrow(NotFoundException);

      // scaleMeasurement.update nunca debe ejecutarse.
      expect(prisma.scaleMeasurement.update).not.toHaveBeenCalled();

      // Escribe log de acceso denegado.
      const deniedLog = prisma.patientAccessLog.create.mock.calls.find(
        (c) => c[0]?.data?.action === "access_denied",
      );
      expect(deniedLog).toBeDefined();
    },
  );

  it(
    "lanza NotFoundException cuando el med_patient_id de la medición no coincide " +
      "con el patientId de la ruta",
    async () => {
      const prisma = buildPrismaMock();
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: OTHER_PATIENT_ID, // distinto del PATIENT_ID de la ruta
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.update(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, UPDATE_DTO, AUDIT),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.scaleMeasurement.update).not.toHaveBeenCalled();
    },
  );

  it(
    "con medición propia: si se manda note, se cifra con encryptNullable " +
      "y se pasa como note_enc; si se manda score, va sin cifrar",
    async () => {
      const prisma = buildPrismaMock();
      // assertMeasurementOwned → devuelve medición con owner correcto.
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.scaleMeasurement.update.mockResolvedValue({
        id: MEASUREMENT_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await service.update(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, UPDATE_DTO, AUDIT);

      // Verificamos que encryptNullable fue llamada SOLO con la nota.
      expect(encryptNullable).toHaveBeenCalledWith(UPDATE_DTO.note);
      expect(encryptNullable).not.toHaveBeenCalledWith(UPDATE_DTO.score);

      // El payload de update debe tener note_enc cifrada y score en claro.
      expect(prisma.scaleMeasurement.update).toHaveBeenCalledOnce();
      const updateArg = prisma.scaleMeasurement.update.mock.calls[0]?.[0];
      expect(updateArg?.data?.note_enc).toBe(`enc(${UPDATE_DTO.note})`);
      expect(updateArg?.data?.score).toBe(8);
      // No debe haber campo "note" suelto (solo note_enc).
      expect("note" in (updateArg?.data ?? {})).toBe(false);
    },
  );

  it(
    "con medición propia: llama scaleMeasurement.update con where.id correcto " +
      "y escribe log 'update'",
    async () => {
      const prisma = buildPrismaMock();
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.scaleMeasurement.update.mockResolvedValue({
        id: MEASUREMENT_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      const result = await service.update(
        OWNER_ID,
        PATIENT_ID,
        MEASUREMENT_ID,
        UPDATE_DTO,
        AUDIT,
      );

      const updateArg = prisma.scaleMeasurement.update.mock.calls[0]?.[0];
      expect(updateArg?.where?.id).toBe(MEASUREMENT_ID);

      // Devuelve id y updated_at en ISO.
      expect(result.id).toBe(MEASUREMENT_ID);
      expect(result.updated_at).toBe(NOW.toISOString());

      // Log "update".
      const updateLog = prisma.patientAccessLog.create.mock.calls.find(
        (c) => c[0]?.data?.action === "update",
      );
      expect(updateLog).toBeDefined();
      expect(
        (updateLog![0]?.data?.meta as Record<string, unknown>)?.entity,
      ).toBe("scale_measurement");
    },
  );

  it(
    "update con DTO solo de score (sin note): no llama encryptNullable; " +
      "note_enc no aparece en el payload",
    async () => {
      const prisma = buildPrismaMock();
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.scaleMeasurement.update.mockResolvedValue({
        id: MEASUREMENT_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      const dtoSoloScore: UpdateScaleMeasurementInput = { score: 5 };
      await service.update(
        OWNER_ID,
        PATIENT_ID,
        MEASUREMENT_ID,
        dtoSoloScore,
        AUDIT,
      );

      // encryptNullable no debe haberse llamado porque no hay note en el DTO.
      expect(encryptNullable).not.toHaveBeenCalled();

      const updateArg = prisma.scaleMeasurement.update.mock.calls[0]?.[0];
      expect(updateArg?.data?.score).toBe(5);
      expect("note_enc" in (updateArg?.data ?? {})).toBe(false);
    },
  );
});

// ===========================================================================
// archive()
// ===========================================================================
describe("ScaleMeasurementsService.archive()", () => {
  it(
    "lanza NotFoundException cuando la medición es de otro owner " +
      "y NO llama scaleMeasurement.update",
    async () => {
      const prisma = buildPrismaMock();
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OTHER_OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.archive(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, AUDIT),
      ).rejects.toThrow(NotFoundException);

      // La medición nunca debe modificarse.
      expect(prisma.scaleMeasurement.update).not.toHaveBeenCalled();

      const deniedLog = prisma.patientAccessLog.create.mock.calls.find(
        (c) => c[0]?.data?.action === "access_denied",
      );
      expect(deniedLog).toBeDefined();
    },
  );

  it(
    "lanza NotFoundException cuando med_patient_id de la medición " +
      "difiere del patientId de ruta",
    async () => {
      const prisma = buildPrismaMock();
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: OTHER_PATIENT_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      await expect(
        service.archive(OWNER_ID, PATIENT_ID, MEASUREMENT_ID, AUDIT),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.scaleMeasurement.update).not.toHaveBeenCalled();
    },
  );

  it(
    "con medición propia: llama scaleMeasurement.update con archived_at (Date) " +
      "y escribe log 'archive'",
    async () => {
      const prisma = buildPrismaMock();
      // assertMeasurementOwned → medición del owner.
      prisma.scaleMeasurement.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.scaleMeasurement.update.mockResolvedValue({
        id: MEASUREMENT_ID,
        archived_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new ScaleMeasurementsService(prisma as any);

      const result = await service.archive(
        OWNER_ID,
        PATIENT_ID,
        MEASUREMENT_ID,
        AUDIT,
      );

      expect(prisma.scaleMeasurement.update).toHaveBeenCalledOnce();
      const updateArg = prisma.scaleMeasurement.update.mock.calls[0]?.[0];
      // archived_at debe ser una instancia de Date (no un string).
      expect(updateArg?.data?.archived_at).toBeInstanceOf(Date);
      expect(updateArg?.where?.id).toBe(MEASUREMENT_ID);

      // El resultado expone el id y archived_at en ISO.
      expect(result.id).toBe(MEASUREMENT_ID);
      expect(result.archived_at).toBe(NOW.toISOString());

      // Log "archive".
      const archiveLog = prisma.patientAccessLog.create.mock.calls.find(
        (c) => c[0]?.data?.action === "archive",
      );
      expect(archiveLog).toBeDefined();
      expect(
        (archiveLog![0]?.data?.meta as Record<string, unknown>)?.entity,
      ).toBe("scale_measurement");
      expect(
        (archiveLog![0]?.data?.meta as Record<string, unknown>)?.measurement_id,
      ).toBe(MEASUREMENT_ID);
    },
  );
});
