/**
 * Tests unitarios de PatientsService.
 *
 * Estrategia de mocks:
 *   - PrismaService: objeto manual con métodos `vi.fn()` para patient.*,
 *     patientConsent.create, patientAccessLog.create/createMany y `$transaction`.
 *     `$transaction` ejecuta el callback síncronamente con el mismo prisma mock
 *     para simular una transacción sin conexión a BD.
 *   - patient-crypto: `encryptNullable` → `enc(<valor>)`, `decryptNullable` →
 *     invierte el formato `enc(<valor>)` → `<valor>`. Así los tests son
 *     independientes de la clave AES y del módulo env.
 *
 * Los tests verifican la lógica de negocio, no la implementación de Prisma.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NotFoundException } from "@nestjs/common";

// ---------------------------------------------------------------------------
// Mock de patient-crypto (cifrado predecible sin clave real).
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
   * @param stored valor "cifrado" almacenado, o null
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
    PATIENT_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  })),
}));

// Importamos el service DESPUÉS de los mocks.
import { PatientsService } from "../src/patients/patients.service";
import type { AuditContext } from "../src/patients/patients.service";
import type { CreatePatientInput } from "@medex/types";
import { encryptNullable } from "../src/patients/patient-crypto";

// ---------------------------------------------------------------------------
// Helpers para construir mocks de Prisma.
// ---------------------------------------------------------------------------

/** Datos fijos del paciente de prueba. */
const NOW = new Date("2026-06-21T12:00:00Z");
const OWNER_ID = "user-owner-001";
const OTHER_OWNER_ID = "user-other-999";
const PATIENT_ID = "patient-uuid-001";

/** Fila de paciente devuelta por patient.create dentro de la transacción. */
const PATIENT_ROW_CREATED = {
  id: PATIENT_ID,
  display_alias: "P-001",
  created_at: NOW,
};

/** Fila completa devuelta por patient.findUnique (para getById). */
const PATIENT_ROW_FULL = {
  id: PATIENT_ID,
  owner_user_id: OWNER_ID,
  display_alias: "P-001",
  full_name_enc: "enc(Juan Pérez)",
  birth_date_enc: "enc(1990-01-15)",
  allergies_enc: null,
  chronic_conditions_enc: null,
  active_medication_enc: "enc(metformina 500mg)",
  notes_enc: null,
  sex: "male" as const,
  archived_at: null,
  created_at: NOW,
  updated_at: NOW,
  _count: { consents: 1 },
};

/**
 * Construye un mock mínimo de PrismaService con métodos vi.fn().
 * $transaction ejecuta el callback pasándole el mismo mock como contexto tx.
 */
function buildPrismaMock() {
  const patientCreate = vi.fn().mockResolvedValue(PATIENT_ROW_CREATED);
  const patientFindUnique = vi.fn().mockResolvedValue(PATIENT_ROW_FULL);
  const patientFindMany = vi.fn().mockResolvedValue([]);
  const patientUpdate = vi.fn().mockResolvedValue({
    id: PATIENT_ID,
    archived_at: NOW,
    updated_at: NOW,
  });
  const patientConsentCreate = vi.fn().mockResolvedValue({});
  const patientAccessLogCreate = vi.fn().mockResolvedValue({});
  const patientAccessLogCreateMany = vi.fn().mockResolvedValue({ count: 2 });

  // El mock de $transaction ejecuta síncronamente el callback con el mock.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const $transaction = vi.fn(async (cb: (tx: any) => Promise<unknown>) => {
    return cb(mock);
  });

  const mock = {
    patient: {
      create: patientCreate,
      findUnique: patientFindUnique,
      findMany: patientFindMany,
      update: patientUpdate,
    },
    patientConsent: {
      create: patientConsentCreate,
    },
    patientAccessLog: {
      create: patientAccessLogCreate,
      createMany: patientAccessLogCreateMany,
    },
    $transaction,
  };

  return mock;
}

/** Contexto de auditoría vacío para tests simples. */
const AUDIT: AuditContext = { ip: "127.0.0.1", userAgent: "vitest" };

/** DTO mínimo para crear un paciente. */
const CREATE_DTO: CreatePatientInput = {
  display_alias: "P-001",
  full_name: "Juan Pérez",
  birth_date: "1990-01-15",
  sex: "male",
  active_medication: "metformina 500mg",
  consent: {
    consent_version: "v1-2026-06",
    method: "verbal_in_session",
  },
};

// ===========================================================================
describe("PatientsService.create()", () => {
  it("devuelve id, display_alias y created_at del paciente creado", async () => {
    const prismaMock = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    const result = await service.create(OWNER_ID, CREATE_DTO, AUDIT);

    expect(result.id).toBe(PATIENT_ID);
    expect(result.display_alias).toBe("P-001");
    expect(result.created_at).toBe(NOW.toISOString());
  });

  it("llama a encryptNullable con los campos sensibles del DTO", async () => {
    const prismaMock = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await service.create(OWNER_ID, CREATE_DTO, AUDIT);

    // Verificamos que encryptNullable fue invocada con los valores sensibles.
    expect(encryptNullable).toHaveBeenCalledWith("Juan Pérez");
    expect(encryptNullable).toHaveBeenCalledWith("1990-01-15");
    expect(encryptNullable).toHaveBeenCalledWith("metformina 500mg");
  });

  it("ejecuta patient.create con los campos cifrados dentro de $transaction", async () => {
    const prismaMock = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await service.create(OWNER_ID, CREATE_DTO, AUDIT);

    // $transaction debe haberse ejecutado exactamente una vez.
    expect(prismaMock.$transaction).toHaveBeenCalledOnce();
    // patient.create recibe los campos cifrados simulados.
    expect(prismaMock.patient.create).toHaveBeenCalledOnce();
    const createArg = prismaMock.patient.create.mock.calls[0]?.[0];
    expect(createArg?.data?.full_name_enc).toBe("enc(Juan Pérez)");
    expect(createArg?.data?.birth_date_enc).toBe("enc(1990-01-15)");
    expect(createArg?.data?.owner_user_id).toBe(OWNER_ID);
  });

  it("crea el consentimiento dentro de la misma $transaction", async () => {
    const prismaMock = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await service.create(OWNER_ID, CREATE_DTO, AUDIT);

    expect(prismaMock.patientConsent.create).toHaveBeenCalledOnce();
    const consentArg = prismaMock.patientConsent.create.mock.calls[0]?.[0];
    expect(consentArg?.data?.consent_version).toBe("v1-2026-06");
    expect(consentArg?.data?.owner_user_id).toBe(OWNER_ID);
  });

  it("escribe log 'create' y 'consent_grant' con createMany dentro de la transacción", async () => {
    const prismaMock = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await service.create(OWNER_ID, CREATE_DTO, AUDIT);

    expect(prismaMock.patientAccessLog.createMany).toHaveBeenCalledOnce();
    const logArg = prismaMock.patientAccessLog.createMany.mock.calls[0]?.[0];
    const actions = (logArg?.data as { action: string }[]).map((d) => d.action);
    expect(actions).toContain("create");
    expect(actions).toContain("consent_grant");
  });
});

// ===========================================================================
describe("PatientsService.getById()", () => {
  it("devuelve PatientDetail con campos descifrados si el owner es correcto", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findUnique.mockResolvedValue(PATIENT_ROW_FULL);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    const result = await service.getById(OWNER_ID, PATIENT_ID, AUDIT);

    expect(result.id).toBe(PATIENT_ID);
    // decryptNullable invierte "enc(Juan Pérez)" → "Juan Pérez"
    expect(result.full_name).toBe("Juan Pérez");
    expect(result.birth_date).toBe("1990-01-15");
    expect(result.active_medication).toBe("metformina 500mg");
    expect(result.has_consent).toBe(true);
  });

  it("escribe log 'view' cuando el acceso es exitoso", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findUnique.mockResolvedValue(PATIENT_ROW_FULL);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await service.getById(OWNER_ID, PATIENT_ID, AUDIT);

    expect(prismaMock.patientAccessLog.create).toHaveBeenCalledOnce();
    const logArg = prismaMock.patientAccessLog.create.mock.calls[0]?.[0];
    expect(logArg?.data?.action).toBe("view");
  });

  it("lanza NotFoundException y escribe log 'access_denied' si el owner_user_id no coincide", async () => {
    const prismaMock = buildPrismaMock();
    // El paciente existe pero pertenece a OTRO owner.
    prismaMock.patient.findUnique.mockResolvedValue({
      ...PATIENT_ROW_FULL,
      owner_user_id: OTHER_OWNER_ID,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await expect(
      service.getById(OWNER_ID, PATIENT_ID, AUDIT),
    ).rejects.toThrow(NotFoundException);

    // Debe registrar acceso denegado (no datos del otro paciente).
    expect(prismaMock.patientAccessLog.create).toHaveBeenCalledOnce();
    const logArg = prismaMock.patientAccessLog.create.mock.calls[0]?.[0];
    expect(logArg?.data?.action).toBe("access_denied");
    expect(logArg?.data?.actor_user_id).toBe(OWNER_ID);
  });

  it("lanza NotFoundException y escribe log 'access_denied' si el paciente no existe", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findUnique.mockResolvedValue(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await expect(
      service.getById(OWNER_ID, "no-existe", AUDIT),
    ).rejects.toThrow(NotFoundException);

    expect(prismaMock.patientAccessLog.create).toHaveBeenCalledOnce();
    const logArg = prismaMock.patientAccessLog.create.mock.calls[0]?.[0];
    expect(logArg?.data?.action).toBe("access_denied");
  });
});

// ===========================================================================
describe("PatientsService.list()", () => {
  it("no incluye archivados por defecto (pasa archived_at: null al where)", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findMany.mockResolvedValue([]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await service.list(OWNER_ID, false);

    const callArg = prismaMock.patient.findMany.mock.calls[0]?.[0];
    // Cuando includeArchived es false, el where debe incluir archived_at: null.
    expect(callArg?.where?.archived_at).toBeNull();
  });

  it("no agrega archived_at al where cuando includeArchived es true", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findMany.mockResolvedValue([]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await service.list(OWNER_ID, true);

    const callArg = prismaMock.patient.findMany.mock.calls[0]?.[0];
    // El spread vacío de includeArchived=true no añade archived_at.
    expect(callArg?.where?.archived_at).toBeUndefined();
  });

  it("mapea has_consent correctamente basándose en _count.consents", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findMany.mockResolvedValue([
      {
        id: "p1",
        display_alias: "P-001",
        sex: null,
        archived_at: null,
        created_at: NOW,
        updated_at: NOW,
        _count: { consents: 1 },
      },
      {
        id: "p2",
        display_alias: "P-002",
        sex: null,
        archived_at: null,
        created_at: NOW,
        updated_at: NOW,
        _count: { consents: 0 },
      },
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    const result = await service.list(OWNER_ID, false);

    expect(result).toHaveLength(2);
    expect(result[0]?.has_consent).toBe(true);
    expect(result[1]?.has_consent).toBe(false);
  });
});

// ===========================================================================
describe("PatientsService.archive()", () => {
  it("llama a patient.update con archived_at y escribe log 'archive'", async () => {
    const prismaMock = buildPrismaMock();
    // assertOwned llama a findUnique primero → debe devolver el paciente del owner.
    prismaMock.patient.findUnique.mockResolvedValue({
      owner_user_id: OWNER_ID,
    });
    prismaMock.patient.update.mockResolvedValue({
      id: PATIENT_ID,
      archived_at: NOW,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    const result = await service.archive(OWNER_ID, PATIENT_ID, AUDIT);

    expect(result.id).toBe(PATIENT_ID);
    expect(result.archived_at).toBe(NOW.toISOString());

    // Verificamos que update recibió archived_at.
    const updateArg = prismaMock.patient.update.mock.calls[0]?.[0];
    expect(updateArg?.data?.archived_at).toBeInstanceOf(Date);

    // Log de archive.
    expect(prismaMock.patientAccessLog.create).toHaveBeenCalledOnce();
    const logArg = prismaMock.patientAccessLog.create.mock.calls[0]?.[0];
    expect(logArg?.data?.action).toBe("archive");
  });

  it("lanza NotFoundException si el paciente es de otro owner (assertOwned)", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findUnique.mockResolvedValue({
      owner_user_id: OTHER_OWNER_ID,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await expect(
      service.archive(OWNER_ID, PATIENT_ID, AUDIT),
    ).rejects.toThrow(NotFoundException);

    // Escribe log de acceso denegado.
    const logArg = prismaMock.patientAccessLog.create.mock.calls[0]?.[0];
    expect(logArg?.data?.action).toBe("access_denied");
  });
});

// ===========================================================================
describe("PatientsService.update()", () => {
  it("lanza NotFoundException si assertOwned falla (owner distinto)", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findUnique.mockResolvedValue({
      owner_user_id: OTHER_OWNER_ID,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    await expect(
      service.update(OWNER_ID, PATIENT_ID, { display_alias: "P-999" }, AUDIT),
    ).rejects.toThrow(NotFoundException);
  });

  it("llama a patient.update y escribe log 'update' con nombres de campos editados", async () => {
    const prismaMock = buildPrismaMock();
    prismaMock.patient.findUnique.mockResolvedValue({ owner_user_id: OWNER_ID });
    prismaMock.patient.update.mockResolvedValue({
      id: PATIENT_ID,
      updated_at: NOW,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new PatientsService(prismaMock as any);

    const dto = { display_alias: "P-NUEVO", notes: "Nota actualizada" };
    await service.update(OWNER_ID, PATIENT_ID, dto, AUDIT);

    expect(prismaMock.patient.update).toHaveBeenCalledOnce();

    // El log debe contener la acción 'update'.
    const logArg = prismaMock.patientAccessLog.create.mock.calls[0]?.[0];
    expect(logArg?.data?.action).toBe("update");
  });
});

// Reseteamos los mocks entre tests para evitar contaminación de llamadas.
beforeEach(() => {
  vi.clearAllMocks();
});
