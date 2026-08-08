/**
 * Tests unitarios del módulo demo-requests.
 *
 * Cubre:
 *   A) Validación del DTO zod (schema createDemoRequestSchema):
 *      - rechaza email inválido (formato incorrecto)
 *      - rechaza full_name vacío (< 2 chars)
 *      - rechaza full_name ausente
 *      - acepta payload mínimo válido (email + full_name)
 *      - acepta payload completo (con profession y message)
 *      - rechaza message que supera el límite de 2000 chars
 *
 *   B) DemoRequestsService.create:
 *      - inserta el lead en BD y devuelve { ok: true }
 *      - llama a sendAdminNotification exactamente una vez
 *      - sigue devolviendo { ok: true } si sendAdminNotification falla
 *
 *   C) DemoRequestsService.list:
 *      - devuelve todas las solicitudes ordenadas cuando no hay filtro
 *      - pasa el filtro de status a la query cuando se especifica
 *      - transforma las fechas a ISO 8601
 *
 *   D) DemoRequestsService.updateStatus:
 *      - actualiza el status del lead existente
 *      - lanza NotFoundException si el id no existe
 *
 * Estrategia de mocks:
 *   - PrismaService: objeto manual con vi.fn() para demoRequest.{create, findMany,
 *     findUnique, update}.
 *   - common/mail: módulo mockeado completamente; sendAdminNotification es un
 *     vi.fn() que resuelve inmediatamente sin efectos secundarios.
 *   - env: loadApiEnv mockeado para evitar la validación zod del entorno al
 *     cargar el módulo de mail (aunque el mock de mail lo hace innecesario,
 *     se incluye por consistencia con el patrón del proyecto).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NotFoundException } from "@nestjs/common";

// ---------------------------------------------------------------------------
// Mocks — deben declararse ANTES de los imports del código bajo prueba.
// ---------------------------------------------------------------------------

/**
 * Mock de common/mail: sendAdminNotification y escapeHtml.
 * sendAdminNotification es un spy para verificar que se llama (y con qué args).
 * escapeHtml es un passthrough para que el HTML del aviso no rompa los tests.
 */
vi.mock("../src/common/mail", () => ({
  /**
   * Stub de sendAdminNotification: resuelve sin hacer nada (best-effort mock).
   * @returns Promise<void> resuelta
   */
  sendAdminNotification: vi.fn(() => Promise.resolve()),
  /**
   * Passthrough de escapeHtml para simplificar los asserts.
   * @param str texto a "escapar"
   * @returns el mismo texto sin transformación
   */
  escapeHtml: (str: string) => str,
}));

/**
 * Mock del módulo env: evita que Zod intente validar variables de entorno
 * reales al importar módulos que llamen a loadApiEnv en el nivel de módulo.
 */
vi.mock("../src/env", () => ({
  loadApiEnv: vi.fn(() => ({
    PORT: 3001,
    NODE_ENV: "test",
    // Sin credenciales en el placeholder: el mock bypasea zod y así no se
    // dispara el escáner de secretos pre-commit (falso positivo de conn string).
    DATABASE_URL: "postgresql://localhost:5432/test",
  })),
}));

// ---------------------------------------------------------------------------
// Imports del código bajo prueba (DESPUÉS de los mocks).
// ---------------------------------------------------------------------------

import { DemoRequestsService } from "../src/demo-requests/demo-requests.service";
import { createDemoRequestSchema } from "../src/demo-requests/demo-requests.dto";
import { sendAdminNotification } from "../src/common/mail";

// ---------------------------------------------------------------------------
// Helpers para construir mocks de Prisma.
// ---------------------------------------------------------------------------

/** Fecha fija para todos los tests — evita discrepancias de fecha en CI. */
const NOW = new Date("2026-06-27T10:00:00Z");

/** Fila de lead devuelta por demoRequest.create. */
const LEAD_ROW_CREATED = { id: "lead-uuid-001" };

/** Fila completa de lead devuelta por demoRequest.findMany. */
const LEAD_ROW_FULL = {
  id: "lead-uuid-001",
  email: "test@example.com",
  full_name: "María López",
  profession: "Enfermera",
  message: "Quiero probar la plataforma",
  status: "pendiente",
  created_at: NOW,
};

/**
 * Construye un mock mínimo de PrismaService con los métodos relevantes del
 * modelo demoRequest. Todos los métodos son vi.fn() para poder hacer asserts
 * y sobreescribir su implementación por test.
 */
function buildPrismaMock() {
  return {
    demoRequest: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };
}

// ---------------------------------------------------------------------------
// A) Validación del schema zod (createDemoRequestSchema)
// ---------------------------------------------------------------------------

describe("createDemoRequestSchema", () => {
  it("rechaza email con formato inválido", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "no-es-un-email",
      full_name: "María López",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("correo electrónico");
    }
  });

  it("rechaza email vacío", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "",
      full_name: "María López",
    });
    expect(result.success).toBe(false);
  });

  it("rechaza full_name ausente", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "test@example.com",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("full_name");
    }
  });

  it("rechaza full_name de 1 solo carácter (mínimo 2)", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "test@example.com",
      full_name: "A",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("2 caracteres");
    }
  });

  it("rechaza full_name vacío (solo espacios → trim → string vacío)", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "test@example.com",
      full_name: "   ",
    });
    expect(result.success).toBe(false);
  });

  it("rechaza message que supera 2000 caracteres", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "test@example.com",
      full_name: "María López",
      message: "x".repeat(2001),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("2000");
    }
  });

  it("acepta payload mínimo válido (solo email + full_name)", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "test@example.com",
      full_name: "María López",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.profession).toBeUndefined();
      expect(result.data.message).toBeUndefined();
    }
  });

  it("acepta payload completo con profession y message", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "test@example.com",
      full_name: "María López",
      profession: "Enfermera",
      message: "Quiero probar la plataforma para mi clínica.",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.profession).toBe("Enfermera");
      expect(result.data.message).toBe(
        "Quiero probar la plataforma para mi clínica.",
      );
    }
  });

  it("recorta espacios del full_name (trim)", () => {
    const result = createDemoRequestSchema.safeParse({
      email: "test@example.com",
      full_name: "  María López  ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.full_name).toBe("María López");
    }
  });
});

// ---------------------------------------------------------------------------
// B) DemoRequestsService.create
// ---------------------------------------------------------------------------

describe("DemoRequestsService.create", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: DemoRequestsService;

  beforeEach(() => {
    prisma = buildPrismaMock();
    service = new DemoRequestsService(prisma as never);
    // Resetea el spy de sendAdminNotification entre tests.
    vi.mocked(sendAdminNotification).mockClear();
    vi.mocked(sendAdminNotification).mockResolvedValue(undefined);
  });

  it("inserta el lead en BD y devuelve { ok: true }", async () => {
    prisma.demoRequest.create.mockResolvedValue(LEAD_ROW_CREATED);

    const result = await service.create({
      email: "test@example.com",
      full_name: "María López",
      profession: "Enfermera",
      message: "Quiero probar la plataforma",
    });

    expect(result).toEqual({ ok: true });
    expect(prisma.demoRequest.create).toHaveBeenCalledOnce();
    // Verifica que los datos del lead se persisten correctamente.
    expect(prisma.demoRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "test@example.com",
          full_name: "María López",
          profession: "Enfermera",
          message: "Quiero probar la plataforma",
        }),
      }),
    );
  });

  it("mapea profession/message undefined a null en el INSERT", async () => {
    prisma.demoRequest.create.mockResolvedValue(LEAD_ROW_CREATED);

    await service.create({
      email: "test@example.com",
      full_name: "Juan Pérez",
    });

    expect(prisma.demoRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          profession: null,
          message: null,
        }),
      }),
    );
  });

  it("llama a sendAdminNotification exactamente una vez", async () => {
    prisma.demoRequest.create.mockResolvedValue(LEAD_ROW_CREATED);

    await service.create({
      email: "test@example.com",
      full_name: "María López",
    });

    expect(sendAdminNotification).toHaveBeenCalledOnce();
    // Verifica que el asunto sea el correcto.
    expect(sendAdminNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Nueva solicitud de prueba — Edubba",
      }),
    );
  });

  it("devuelve { ok: true } aunque sendAdminNotification falle", async () => {
    prisma.demoRequest.create.mockResolvedValue(LEAD_ROW_CREATED);
    // sendAdminNotification lanza inesperadamente (rara vez en prod, pero posible).
    vi.mocked(sendAdminNotification).mockRejectedValue(
      new Error("Fallo inesperado de Resend"),
    );

    const result = await service.create({
      email: "test@example.com",
      full_name: "María López",
    });

    // El INSERT ya ocurrió; el fallo del correo no debe propagar.
    expect(result).toEqual({ ok: true });
  });
});

// ---------------------------------------------------------------------------
// C) DemoRequestsService.list
// ---------------------------------------------------------------------------

describe("DemoRequestsService.list", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: DemoRequestsService;

  beforeEach(() => {
    prisma = buildPrismaMock();
    service = new DemoRequestsService(prisma as never);
  });

  it("devuelve solicitudes mapeadas a DemoRequest con ISO 8601", async () => {
    prisma.demoRequest.findMany.mockResolvedValue([LEAD_ROW_FULL]);

    const result = await service.list();

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      id: "lead-uuid-001",
      email: "test@example.com",
      full_name: "María López",
      profession: "Enfermera",
      message: "Quiero probar la plataforma",
      status: "pendiente",
      created_at: NOW.toISOString(),
    });
  });

  it("llama a findMany sin filtro cuando status es undefined", async () => {
    prisma.demoRequest.findMany.mockResolvedValue([]);

    await service.list();

    expect(prisma.demoRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });

  it("pasa el filtro de status a la query cuando se especifica", async () => {
    prisma.demoRequest.findMany.mockResolvedValue([]);

    await service.list("aprobado");

    expect(prisma.demoRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: "aprobado" } }),
    );
  });

  it("devuelve array vacío cuando no hay solicitudes", async () => {
    prisma.demoRequest.findMany.mockResolvedValue([]);

    const result = await service.list();

    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// D) DemoRequestsService.updateStatus
// ---------------------------------------------------------------------------

describe("DemoRequestsService.updateStatus", () => {
  let prisma: ReturnType<typeof buildPrismaMock>;
  let service: DemoRequestsService;

  beforeEach(() => {
    prisma = buildPrismaMock();
    service = new DemoRequestsService(prisma as never);
  });

  it("actualiza el status y devuelve id + nuevo status", async () => {
    prisma.demoRequest.findUnique.mockResolvedValue({ id: "lead-uuid-001" });
    prisma.demoRequest.update.mockResolvedValue({
      id: "lead-uuid-001",
      status: "contactado",
    });

    const result = await service.updateStatus("lead-uuid-001", "contactado");

    expect(result).toEqual({ id: "lead-uuid-001", status: "contactado" });
    expect(prisma.demoRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lead-uuid-001" },
        data: { status: "contactado" },
      }),
    );
  });

  it("lanza NotFoundException si no existe un lead con ese id", async () => {
    // findUnique devuelve null → el registro no existe.
    prisma.demoRequest.findUnique.mockResolvedValue(null);

    await expect(
      service.updateStatus("id-inexistente", "aprobado"),
    ).rejects.toThrow(NotFoundException);

    // El update no debe llamarse si el findUnique falla.
    expect(prisma.demoRequest.update).not.toHaveBeenCalled();
  });

  it("el mensaje del NotFoundException incluye el id para facilitar debug", async () => {
    prisma.demoRequest.findUnique.mockResolvedValue(null);

    await expect(
      service.updateStatus("id-que-no-existe", "rechazado"),
    ).rejects.toThrow(/id-que-no-existe/);
  });
});
