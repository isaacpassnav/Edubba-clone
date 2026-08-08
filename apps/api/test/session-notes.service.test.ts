/**
 * Tests unitarios de SessionNotesService — Notas de sesión SOAP (EHR-lite).
 *
 * Estrategia de mocks (idéntica a patients.service.test.ts):
 *   - PrismaService: objeto manual con métodos vi.fn() para:
 *       patient.findUnique (usado por assertPatientOwned),
 *       sessionNote.create / findUnique / findMany / update,
 *       patientAccessLog.create.
 *   - patient-crypto: encryptNullable → "enc(<valor>)" o null si vacío;
 *     decryptNullable invierte "enc(<valor>)" → "<valor>". Los tests son
 *     independientes de la clave AES real.
 *
 * Casos cubiertos:
 *   create()   → paciente ajeno / null → 404 + log access_denied (create no se llama).
 *   create()   → paciente propio → campos SOAP cifrados; diagnosis_code sin cifrar; log "create".
 *   getById()  → nota propia → descifra y devuelve SessionNoteDetail + log "view".
 *   getById()  → owner distinto → 404 + log access_denied (no expone datos).
 *   getById()  → med_patient_id distinto → 404 + log access_denied.
 *   list()     → filtra por med_patient_id + owner; archived_at null por defecto;
 *                con archived=true no filtra archived_at.
 *   update()   → nota ajena → 404; nota propia → sessionNote.update + log "update".
 *   archive()  → nota ajena → 404; nota propia → archived_at + log "archive".
 *
 * Evaluación de riesgo suicida:
 *   create()   → risk_notes cifrado con encryptNullable; risk_level/flags sin cifrar.
 *   create()   → campos de riesgo ausentes → null en payload (no rompe).
 *   getById()  → risk_notes_enc descifrado; risk_level y flags devueltos tal cual.
 *   update()   → risk_level directo + risk_notes_enc cifrado; risk_ideation=false se respeta.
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
import { SessionNotesService } from "../src/patients/session-notes.service";
import type { AuditContext } from "../src/patients/patients.service";
import type { CreateSessionNoteInput, UpdateSessionNoteInput } from "@medex/types";
import { encryptNullable, decryptNullable } from "../src/patients/patient-crypto";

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

/** UUID de la nota de sesión. */
const NOTE_ID = "note-uuid-001";

/** Contexto de auditoría fijo para todos los tests. */
const AUDIT: AuditContext = { ip: "127.0.0.1", userAgent: "vitest" };

/** DTO mínimo para crear una nota de sesión. */
const CREATE_DTO: CreateSessionNoteInput = {
  session_date: "2026-06-21",
  note_type: "seguimiento",
  subjective: "El paciente refiere mejoría del estado anímico.",
  objective: "Aspecto cuidado, contacto visual adecuado.",
  assessment: "Remisión parcial del episodio depresivo.",
  plan: "Continuar con fluoxetina 20 mg y nueva cita en 4 semanas.",
  diagnosis_code: "6A70.1",
  diagnosis_title: "Trastorno depresivo moderado",
};

/** DTO parcial para actualizar solo el campo plan. */
const UPDATE_DTO: UpdateSessionNoteInput = {
  plan: "Ajustar dosis a fluoxetina 40 mg.",
};

// ---------------------------------------------------------------------------
// Fila devuelta por sessionNote.create.
// ---------------------------------------------------------------------------
const NOTE_ROW_CREATED = {
  id: NOTE_ID,
  created_at: NOW,
};

// ---------------------------------------------------------------------------
// Fila completa devuelta por sessionNote.findUnique (para getById y assertNoteOwned).
// ---------------------------------------------------------------------------
const NOTE_ROW_FULL = {
  id: NOTE_ID,
  med_patient_id: PATIENT_ID,
  owner_user_id: OWNER_ID,
  session_date: NOW,
  note_type: "seguimiento" as const,
  subjective_enc: "enc(El paciente refiere mejoría del estado anímico.)",
  objective_enc: "enc(Aspecto cuidado, contacto visual adecuado.)",
  assessment_enc: "enc(Remisión parcial del episodio depresivo.)",
  plan_enc: "enc(Continuar con fluoxetina 20 mg y nueva cita en 4 semanas.)",
  diagnosis_code: "6A70.1",
  diagnosis_title: "Trastorno depresivo moderado",
  archived_at: null,
  created_at: NOW,
  updated_at: NOW,
};

// ---------------------------------------------------------------------------
// Helper: construye el mock de PrismaService.
// ---------------------------------------------------------------------------

/**
 * Construye un mock mínimo de PrismaService con todos los métodos como vi.fn().
 * Los valores por defecto son los del "happy path" (owner correcto, nota completa).
 */
function buildPrismaMock() {
  // patient.findUnique — usado por assertPatientOwned.
  const patientFindUnique = vi
    .fn()
    .mockResolvedValue({ owner_user_id: OWNER_ID });

  // sessionNote.*
  const sessionNoteCreate = vi.fn().mockResolvedValue(NOTE_ROW_CREATED);
  const sessionNoteFindUnique = vi.fn().mockResolvedValue(NOTE_ROW_FULL);
  const sessionNoteFindMany = vi.fn().mockResolvedValue([]);
  const sessionNoteUpdate = vi.fn().mockResolvedValue({
    id: NOTE_ID,
    archived_at: NOW,
    updated_at: NOW,
  });

  // patientAccessLog.create — auditoría.
  const patientAccessLogCreate = vi.fn().mockResolvedValue({});

  return {
    patient: {
      findUnique: patientFindUnique,
    },
    sessionNote: {
      create: sessionNoteCreate,
      findUnique: sessionNoteFindUnique,
      findMany: sessionNoteFindMany,
      update: sessionNoteUpdate,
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
describe("SessionNotesService.create()", () => {
  it(
    "lanza NotFoundException y NO llama sessionNote.create " +
      "cuando el paciente pertenece a otro clínico",
    async () => {
      const prisma = buildPrismaMock();
      // El paciente existe pero pertenece a otro owner.
      prisma.patient.findUnique.mockResolvedValue({
        owner_user_id: OTHER_OWNER_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await expect(
        service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT),
      ).rejects.toThrow(NotFoundException);

      // La nota jamás debe crearse si el ownership falla.
      expect(prisma.sessionNote.create).not.toHaveBeenCalled();

      // Debe escribir log de acceso denegado.
      expect(prisma.patientAccessLog.create).toHaveBeenCalledOnce();
      const logArg = prisma.patientAccessLog.create.mock.calls[0]?.[0];
      expect(logArg?.data?.action).toBe("access_denied");
      expect(logArg?.data?.actor_user_id).toBe(OWNER_ID);
    },
  );

  it(
    "lanza NotFoundException y NO llama sessionNote.create " +
      "cuando el paciente no existe (findUnique devuelve null)",
    async () => {
      const prisma = buildPrismaMock();
      prisma.patient.findUnique.mockResolvedValue(null);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await expect(
        service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.sessionNote.create).not.toHaveBeenCalled();

      const logArg = prisma.patientAccessLog.create.mock.calls[0]?.[0];
      expect(logArg?.data?.action).toBe("access_denied");
    },
  );

  it(
    "con paciente propio: llama encryptNullable en los 4 campos SOAP " +
      "y deja diagnosis_code SIN cifrar",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      // Los 4 campos SOAP deben haberse "cifrado".
      expect(encryptNullable).toHaveBeenCalledWith(CREATE_DTO.subjective);
      expect(encryptNullable).toHaveBeenCalledWith(CREATE_DTO.objective);
      expect(encryptNullable).toHaveBeenCalledWith(CREATE_DTO.assessment);
      expect(encryptNullable).toHaveBeenCalledWith(CREATE_DTO.plan);

      // Verificamos que sessionNote.create recibió los campos cifrados.
      const createArg = prisma.sessionNote.create.mock.calls[0]?.[0];
      expect(createArg?.data?.subjective_enc).toBe(
        `enc(${CREATE_DTO.subjective})`,
      );
      expect(createArg?.data?.objective_enc).toBe(
        `enc(${CREATE_DTO.objective})`,
      );
      expect(createArg?.data?.assessment_enc).toBe(
        `enc(${CREATE_DTO.assessment})`,
      );
      expect(createArg?.data?.plan_enc).toBe(`enc(${CREATE_DTO.plan})`);

      // diagnosis_code y diagnosis_title NO deben cifrarse (son referencia pública).
      expect(createArg?.data?.diagnosis_code).toBe("6A70.1");
      expect(createArg?.data?.diagnosis_title).toBe(
        "Trastorno depresivo moderado",
      );
    },
  );

  it(
    "con paciente propio: sessionNote.create recibe med_patient_id y owner_user_id correctos",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      const createArg = prisma.sessionNote.create.mock.calls[0]?.[0];
      expect(createArg?.data?.med_patient_id).toBe(PATIENT_ID);
      expect(createArg?.data?.owner_user_id).toBe(OWNER_ID);
    },
  );

  it(
    "con paciente propio: escribe log 'create' con meta entity='session_note'",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      // Tras crear la nota, se escribe un único log de auditoría.
      expect(prisma.patientAccessLog.create).toHaveBeenCalledOnce();
      const logArg = prisma.patientAccessLog.create.mock.calls[0]?.[0];
      expect(logArg?.data?.action).toBe("create");
      expect(logArg?.data?.actor_user_id).toBe(OWNER_ID);
      expect((logArg?.data?.meta as Record<string, unknown>)?.entity).toBe(
        "session_note",
      );
      expect((logArg?.data?.meta as Record<string, unknown>)?.note_id).toBe(
        NOTE_ID,
      );
    },
  );

  it("devuelve { id, created_at } de la nota creada", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new SessionNotesService(prisma as any);

    const result = await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

    expect(result.id).toBe(NOTE_ID);
    expect(result.created_at).toBe(NOW.toISOString());
  });
});

// ===========================================================================
// getById()
// ===========================================================================
describe("SessionNotesService.getById()", () => {
  it(
    "nota propia: descifra los 4 campos SOAP y devuelve SessionNoteDetail",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      const result = await service.getById(
        OWNER_ID,
        PATIENT_ID,
        NOTE_ID,
        AUDIT,
      );

      // decryptNullable invierte "enc(...)" → texto original.
      expect(result.subjective).toBe(
        "El paciente refiere mejoría del estado anímico.",
      );
      expect(result.objective).toBe("Aspecto cuidado, contacto visual adecuado.");
      expect(result.assessment).toBe(
        "Remisión parcial del episodio depresivo.",
      );
      expect(result.plan).toBe(
        "Continuar con fluoxetina 20 mg y nueva cita en 4 semanas.",
      );
      expect(result.diagnosis_code).toBe("6A70.1");
      expect(result.id).toBe(NOTE_ID);
      expect(result.med_patient_id).toBe(PATIENT_ID);
    },
  );

  it("nota propia: escribe log 'view' con meta entity='session_note'", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new SessionNotesService(prisma as any);

    await service.getById(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT);

    // La auditoría de getById escribe: (1) log assertPatientOwned no escribe nada;
    // (2) log "view" dentro de getById si todo es correcto.
    // patientAccessLog.create se llama solo para el "view" (el assert no loguea en éxito).
    const logCalls = prisma.patientAccessLog.create.mock.calls;
    const viewLog = logCalls.find(
      (c) => c[0]?.data?.action === "view",
    );
    expect(viewLog).toBeDefined();
    expect(
      (viewLog![0]?.data?.meta as Record<string, unknown>)?.entity,
    ).toBe("session_note");
  });

  it(
    "nota de owner distinto: lanza NotFoundException y escribe log 'access_denied'",
    async () => {
      const prisma = buildPrismaMock();
      // El assertPatientOwned pasa (el paciente es del owner), pero la nota
      // pertenece a otro clínico.
      prisma.sessionNote.findUnique.mockResolvedValue({
        ...NOTE_ROW_FULL,
        owner_user_id: OTHER_OWNER_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await expect(
        service.getById(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT),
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
    "nota con med_patient_id distinto al patientId de ruta: " +
      "lanza NotFoundException y escribe log 'access_denied'",
    async () => {
      const prisma = buildPrismaMock();
      // La nota existe y pertenece al owner, pero su med_patient_id es otro paciente.
      prisma.sessionNote.findUnique.mockResolvedValue({
        ...NOTE_ROW_FULL,
        med_patient_id: OTHER_PATIENT_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await expect(
        // Pedimos la nota con PATIENT_ID, pero la nota es de OTHER_PATIENT_ID.
        service.getById(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT),
      ).rejects.toThrow(NotFoundException);

      const logCalls = prisma.patientAccessLog.create.mock.calls;
      const deniedLog = logCalls.find(
        (c) => c[0]?.data?.action === "access_denied",
      );
      expect(deniedLog).toBeDefined();
    },
  );

  it(
    "nota inexistente (findUnique devuelve null): " +
      "lanza NotFoundException y escribe log 'access_denied'",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue(null);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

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
describe("SessionNotesService.list()", () => {
  it(
    "pasa archived_at: null al where cuando includeArchived es false " +
      "(excluye archivadas por defecto)",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.list(OWNER_ID, PATIENT_ID, false, AUDIT);

      const findManyArg = prisma.sessionNote.findMany.mock.calls[0]?.[0];
      expect(findManyArg?.where?.archived_at).toBeNull();
    },
  );

  it(
    "no agrega archived_at al where cuando includeArchived es true " +
      "(incluye todas las notas)",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.list(OWNER_ID, PATIENT_ID, true, AUDIT);

      const findManyArg = prisma.sessionNote.findMany.mock.calls[0]?.[0];
      expect(findManyArg?.where?.archived_at).toBeUndefined();
    },
  );

  it("filtra siempre por med_patient_id y owner_user_id del clínico", async () => {
    const prisma = buildPrismaMock();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new SessionNotesService(prisma as any);

    await service.list(OWNER_ID, PATIENT_ID, false, AUDIT);

    const findManyArg = prisma.sessionNote.findMany.mock.calls[0]?.[0];
    expect(findManyArg?.where?.med_patient_id).toBe(PATIENT_ID);
    expect(findManyArg?.where?.owner_user_id).toBe(OWNER_ID);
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
      const service = new SessionNotesService(prisma as any);

      await expect(
        service.list(OWNER_ID, PATIENT_ID, false, AUDIT),
      ).rejects.toThrow(NotFoundException);

      // findMany jamás debe ejecutarse si el ownership falla.
      expect(prisma.sessionNote.findMany).not.toHaveBeenCalled();
    },
  );

  it("mapea las filas devueltas a SessionNoteSummary (fechas a ISO 8601)", async () => {
    const prisma = buildPrismaMock();
    prisma.sessionNote.findMany.mockResolvedValue([
      {
        id: "n-1",
        med_patient_id: PATIENT_ID,
        session_date: NOW,
        note_type: "primera_evaluacion" as const,
        diagnosis_code: null,
        diagnosis_title: null,
        archived_at: null,
        created_at: NOW,
        updated_at: NOW,
      },
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new SessionNotesService(prisma as any);

    const result = await service.list(OWNER_ID, PATIENT_ID, false, AUDIT);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("n-1");
    expect(result[0]?.session_date).toBe(NOW.toISOString());
    expect(result[0]?.archived_at).toBeNull();
    // list() no expone los campos SOAP.
    expect("subjective" in (result[0] ?? {})).toBe(false);
  });
});

// ===========================================================================
// update()
// ===========================================================================
describe("SessionNotesService.update()", () => {
  it("lanza NotFoundException cuando la nota es de otro owner (assertNoteOwned)", async () => {
    const prisma = buildPrismaMock();
    // assertNoteOwned usa sessionNote.findUnique.
    prisma.sessionNote.findUnique.mockResolvedValue({
      owner_user_id: OTHER_OWNER_ID,
      med_patient_id: PATIENT_ID,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new SessionNotesService(prisma as any);

    await expect(
      service.update(OWNER_ID, PATIENT_ID, NOTE_ID, UPDATE_DTO, AUDIT),
    ).rejects.toThrow(NotFoundException);

    // sessionNote.update nunca debe ejecutarse.
    expect(prisma.sessionNote.update).not.toHaveBeenCalled();

    // Escribe log de acceso denegado.
    const deniedLog = prisma.patientAccessLog.create.mock.calls.find(
      (c) => c[0]?.data?.action === "access_denied",
    );
    expect(deniedLog).toBeDefined();
  });

  it(
    "lanza NotFoundException cuando el med_patient_id de la nota no coincide " +
      "con el patientId de la ruta",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: OTHER_PATIENT_ID, // distinto del PATIENT_ID de la ruta
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await expect(
        service.update(OWNER_ID, PATIENT_ID, NOTE_ID, UPDATE_DTO, AUDIT),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.sessionNote.update).not.toHaveBeenCalled();
    },
  );

  it(
    "con nota propia: llama sessionNote.update con campo plan cifrado " +
      "y escribe log 'update'",
    async () => {
      const prisma = buildPrismaMock();
      // assertNoteOwned → devuelve nota con owner correcto.
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.sessionNote.update.mockResolvedValue({
        id: NOTE_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      const result = await service.update(
        OWNER_ID,
        PATIENT_ID,
        NOTE_ID,
        UPDATE_DTO,
        AUDIT,
      );

      // Debe haber llamado a sessionNote.update.
      expect(prisma.sessionNote.update).toHaveBeenCalledOnce();
      const updateArg = prisma.sessionNote.update.mock.calls[0]?.[0];
      // El campo `plan` del DTO debe cifrarse.
      expect(updateArg?.data?.plan_enc).toBe(`enc(${UPDATE_DTO.plan})`);
      expect(updateArg?.where?.id).toBe(NOTE_ID);

      // Devuelve id y updated_at en ISO.
      expect(result.id).toBe(NOTE_ID);
      expect(result.updated_at).toBe(NOW.toISOString());

      // Log "update".
      const updateLog = prisma.patientAccessLog.create.mock.calls.find(
        (c) => c[0]?.data?.action === "update",
      );
      expect(updateLog).toBeDefined();
      expect(
        (updateLog![0]?.data?.meta as Record<string, unknown>)?.entity,
      ).toBe("session_note");
    },
  );
});

// ===========================================================================
// archive()
// ===========================================================================
describe("SessionNotesService.archive()", () => {
  it("lanza NotFoundException cuando la nota es de otro owner", async () => {
    const prisma = buildPrismaMock();
    prisma.sessionNote.findUnique.mockResolvedValue({
      owner_user_id: OTHER_OWNER_ID,
      med_patient_id: PATIENT_ID,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const service = new SessionNotesService(prisma as any);

    await expect(
      service.archive(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT),
    ).rejects.toThrow(NotFoundException);

    // La nota nunca debe modificarse.
    expect(prisma.sessionNote.update).not.toHaveBeenCalled();

    const deniedLog = prisma.patientAccessLog.create.mock.calls.find(
      (c) => c[0]?.data?.action === "access_denied",
    );
    expect(deniedLog).toBeDefined();
  });

  it(
    "con nota propia: llama sessionNote.update con archived_at y escribe log 'archive'",
    async () => {
      const prisma = buildPrismaMock();
      // assertNoteOwned → nota del owner.
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.sessionNote.update.mockResolvedValue({
        id: NOTE_ID,
        archived_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      const result = await service.archive(
        OWNER_ID,
        PATIENT_ID,
        NOTE_ID,
        AUDIT,
      );

      expect(prisma.sessionNote.update).toHaveBeenCalledOnce();
      const updateArg = prisma.sessionNote.update.mock.calls[0]?.[0];
      // archived_at debe ser una instancia de Date (no un string).
      expect(updateArg?.data?.archived_at).toBeInstanceOf(Date);
      expect(updateArg?.where?.id).toBe(NOTE_ID);

      // El resultado expone el id y archived_at en ISO.
      expect(result.id).toBe(NOTE_ID);
      expect(result.archived_at).toBe(NOW.toISOString());

      // Log "archive".
      const archiveLog = prisma.patientAccessLog.create.mock.calls.find(
        (c) => c[0]?.data?.action === "archive",
      );
      expect(archiveLog).toBeDefined();
      expect(
        (archiveLog![0]?.data?.meta as Record<string, unknown>)?.entity,
      ).toBe("session_note");
      expect(
        (archiveLog![0]?.data?.meta as Record<string, unknown>)?.note_id,
      ).toBe(NOTE_ID);
    },
  );

  it(
    "lanza NotFoundException cuando med_patient_id de la nota difiere del patientId de ruta",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: OTHER_PATIENT_ID,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await expect(
        service.archive(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.sessionNote.update).not.toHaveBeenCalled();
    },
  );
});

// ===========================================================================
// Evaluación de riesgo suicida — create(), getById(), update()
// ===========================================================================

/**
 * DTO con todos los campos de riesgo suicida poblados para las pruebas de create/update.
 * risk_notes va cifrado; el resto van directos a la fila.
 */
const CREATE_DTO_CON_RIESGO: CreateSessionNoteInput = {
  session_date: "2026-06-21",
  note_type: "seguimiento",
  subjective: "El paciente verbaliza ideación pasiva.",
  objective: "Afecto plano, contacto visual escaso.",
  assessment: "Episodio depresivo mayor con ideación suicida.",
  plan: "Derivar a psiquiatría urgente.",
  diagnosis_code: "6A70.1",
  diagnosis_title: "Trastorno depresivo moderado",
  risk_level: "high",
  risk_ideation: true,
  risk_plan: false,
  risk_previous_attempt: true,
  risk_notes: "Paciente refiere haber pensado en métodos concretos.",
};

describe("SessionNotesService — Evaluación de riesgo suicida", () => {
  // ── create(): risk_notes cifrado; flags y risk_level SIN cifrar ──────────

  it(
    "create() con risk_notes: encryptNullable se llama con risk_notes " +
      "y el payload usa risk_notes_enc cifrado",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO_CON_RIESGO, AUDIT);

      // encryptNullable debe haberse invocado con el valor de risk_notes.
      expect(encryptNullable).toHaveBeenCalledWith(
        CREATE_DTO_CON_RIESGO.risk_notes,
      );

      // El payload de create debe contener risk_notes_enc cifrado.
      const createArg = prisma.sessionNote.create.mock.calls[0]?.[0];
      expect(createArg?.data?.risk_notes_enc).toBe(
        `enc(${CREATE_DTO_CON_RIESGO.risk_notes})`,
      );

      // risk_notes crudo NO debe aparecer en el payload (se persiste cifrado).
      expect("risk_notes" in (createArg?.data ?? {})).toBe(false);
    },
  );

  it(
    "create() con risk_notes: risk_level, risk_ideation, risk_plan y " +
      "risk_previous_attempt van SIN cifrar al payload",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO_CON_RIESGO, AUDIT);

      const createArg = prisma.sessionNote.create.mock.calls[0]?.[0];

      // Valores directos, sin ningún tipo de transformación.
      expect(createArg?.data?.risk_level).toBe("high");
      expect(createArg?.data?.risk_ideation).toBe(true);
      expect(createArg?.data?.risk_plan).toBe(false);
      expect(createArg?.data?.risk_previous_attempt).toBe(true);
    },
  );

  // ── create(): campos de riesgo ausentes → null en payload ────────────────

  it(
    "create() sin campos de riesgo: el payload envía null para cada campo " +
      "de riesgo (no se omiten ni rompe)",
    async () => {
      const prisma = buildPrismaMock();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      // CREATE_DTO no tiene ningún campo de riesgo → todos deben llegar como null.
      await service.create(OWNER_ID, PATIENT_ID, CREATE_DTO, AUDIT);

      const createArg = prisma.sessionNote.create.mock.calls[0]?.[0];
      expect(createArg?.data?.risk_level).toBeNull();
      expect(createArg?.data?.risk_ideation).toBeNull();
      expect(createArg?.data?.risk_plan).toBeNull();
      expect(createArg?.data?.risk_previous_attempt).toBeNull();
      expect(createArg?.data?.risk_notes_enc).toBeNull();
    },
  );

  // ── getById(): risk_notes descifrado; risk_level y flags devueltos tal cual

  it(
    "getById(): risk_notes_enc se descifra con decryptNullable " +
      "y aparece como risk_notes en el resultado",
    async () => {
      const RISK_NOTES_RAW = "Paciente refiere haber pensado en métodos concretos.";
      const prisma = buildPrismaMock();
      // Fila con campos de riesgo completos.
      prisma.sessionNote.findUnique.mockResolvedValue({
        ...NOTE_ROW_FULL,
        risk_level: "high",
        risk_ideation: true,
        risk_plan: false,
        risk_previous_attempt: true,
        risk_notes_enc: `enc(${RISK_NOTES_RAW})`,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      const result = await service.getById(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT);

      // decryptNullable debe haber invertido "enc(...)" → texto original.
      expect(decryptNullable).toHaveBeenCalledWith(`enc(${RISK_NOTES_RAW})`);
      expect(result.risk_notes).toBe(RISK_NOTES_RAW);
    },
  );

  it(
    "getById(): risk_level, risk_ideation, risk_plan y risk_previous_attempt " +
      "se devuelven tal cual (sin transformación)",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        ...NOTE_ROW_FULL,
        risk_level: "moderate",
        risk_ideation: false,
        risk_plan: true,
        risk_previous_attempt: false,
        risk_notes_enc: null,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      const result = await service.getById(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT);

      expect(result.risk_level).toBe("moderate");
      expect(result.risk_ideation).toBe(false);
      expect(result.risk_plan).toBe(true);
      expect(result.risk_previous_attempt).toBe(false);
      expect(result.risk_notes).toBeNull();
    },
  );

  it(
    "getById(): cuando risk_notes_enc es null, risk_notes se devuelve null " +
      "sin lanzar error",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        ...NOTE_ROW_FULL,
        risk_level: null,
        risk_ideation: null,
        risk_plan: null,
        risk_previous_attempt: null,
        risk_notes_enc: null,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      const result = await service.getById(OWNER_ID, PATIENT_ID, NOTE_ID, AUDIT);

      expect(result.risk_notes).toBeNull();
      expect(result.risk_level).toBeNull();
    },
  );

  // ── update(): risk_level directo + risk_notes_enc cifrado ────────────────

  it(
    "update() con risk_level y risk_notes: risk_level se setea directo " +
      "y risk_notes_enc se cifra con encryptNullable",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.sessionNote.update.mockResolvedValue({
        id: NOTE_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      const RISK_NOTES_UPDATE = "Se actualiza: niega plan activo.";
      await service.update(
        OWNER_ID,
        PATIENT_ID,
        NOTE_ID,
        { risk_level: "low", risk_notes: RISK_NOTES_UPDATE },
        AUDIT,
      );

      const updateArg = prisma.sessionNote.update.mock.calls[0]?.[0];

      // risk_level va directo (no cifrado).
      expect(updateArg?.data?.risk_level).toBe("low");

      // risk_notes se cifra en risk_notes_enc.
      expect(updateArg?.data?.risk_notes_enc).toBe(`enc(${RISK_NOTES_UPDATE})`);
      expect(encryptNullable).toHaveBeenCalledWith(RISK_NOTES_UPDATE);

      // risk_notes crudo no debe aparecer en el payload.
      expect("risk_notes" in (updateArg?.data ?? {})).toBe(false);
    },
  );

  it(
    "update() con risk_ideation=false: el payload incluye risk_ideation=false " +
      "(no se omite por ser falsy)",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.sessionNote.update.mockResolvedValue({
        id: NOTE_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.update(
        OWNER_ID,
        PATIENT_ID,
        NOTE_ID,
        { risk_ideation: false },
        AUDIT,
      );

      const updateArg = prisma.sessionNote.update.mock.calls[0]?.[0];

      // El servicio usa `!== undefined`, así que false debe persistirse.
      expect(updateArg?.data?.risk_ideation).toBe(false);
    },
  );

  it(
    "update() con risk_plan=false y risk_previous_attempt=false: " +
      "ambos llegan al payload (no se omiten por ser falsy)",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.sessionNote.update.mockResolvedValue({
        id: NOTE_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      await service.update(
        OWNER_ID,
        PATIENT_ID,
        NOTE_ID,
        { risk_plan: false, risk_previous_attempt: false },
        AUDIT,
      );

      const updateArg = prisma.sessionNote.update.mock.calls[0]?.[0];
      expect(updateArg?.data?.risk_plan).toBe(false);
      expect(updateArg?.data?.risk_previous_attempt).toBe(false);
    },
  );

  it(
    "update() sin campos de riesgo en el dto: no añade ninguna clave de riesgo " +
      "al payload de sessionNote.update",
    async () => {
      const prisma = buildPrismaMock();
      prisma.sessionNote.findUnique.mockResolvedValue({
        owner_user_id: OWNER_ID,
        med_patient_id: PATIENT_ID,
      });
      prisma.sessionNote.update.mockResolvedValue({
        id: NOTE_ID,
        updated_at: NOW,
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const service = new SessionNotesService(prisma as any);

      // UPDATE_DTO solo trae `plan`, sin nada de riesgo.
      await service.update(OWNER_ID, PATIENT_ID, NOTE_ID, UPDATE_DTO, AUDIT);

      const updateArg = prisma.sessionNote.update.mock.calls[0]?.[0];
      // Ningún campo de riesgo debe estar presente en el data (no undefined explícito).
      expect("risk_level" in (updateArg?.data ?? {})).toBe(false);
      expect("risk_ideation" in (updateArg?.data ?? {})).toBe(false);
      expect("risk_plan" in (updateArg?.data ?? {})).toBe(false);
      expect("risk_previous_attempt" in (updateArg?.data ?? {})).toBe(false);
      expect("risk_notes_enc" in (updateArg?.data ?? {})).toBe(false);
    },
  );
});
