/**
 * Tests unitarios de MentalHealthModuleGuard.
 *
 * Estrategia de mocks:
 *   - PrismaService: solo `user.findUnique` es necesario.
 *   - ExecutionContext: objeto plano que implementa el contrato mínimo de
 *     NestJS (switchToHttp().getRequest()) con `medexUser.id` inyectado.
 *   - canAccessModule y effectivePlan se importan REALES de @medex/types —
 *     no se mockean, para ejercitar la lógica de gating real.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { ForbiddenException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { MentalHealthModuleGuard } from "../src/patients/patient.guard";

// ---------------------------------------------------------------------------
// Mock del módulo env para evitar validación Zod en imports transitivos.
// ---------------------------------------------------------------------------
vi.mock("../src/env", () => ({
  loadApiEnv: vi.fn(() => ({
    PORT: 3001,
    NODE_ENV: "test",
    SUPABASE_URL: "https://test.supabase.co",
  })),
}));

// ---------------------------------------------------------------------------
// Helper: construye un ExecutionContext falso con el userId dado.
// ---------------------------------------------------------------------------
/**
 * Construye un ExecutionContext mínimo que devuelve `medexUser.id = userId`.
 * @param userId id del usuario autenticado (del JWT ya verificado)
 * @returns ExecutionContext falso para usar en canActivate()
 */
function buildContext(userId: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        medexUser: { id: userId },
      }),
    }),
  } as unknown as ExecutionContext;
}

/** Base de datos ficticia de usuarios para los tests. */
const USERS = {
  admin: {
    plan: "profesional",
    profession: null,
    trial_ends_at: null,
    is_admin: true,
    is_reviewer: false,
  },
  reviewer: {
    plan: "estudiante",
    profession: null,
    trial_ends_at: null,
    is_admin: false,
    is_reviewer: true,
  },
  psychologist: {
    plan: "profesional",
    profession: "psychologist",
    trial_ends_at: null,
    is_admin: false,
    is_reviewer: false,
  },
  physician: {
    plan: "profesional",
    profession: "physician",
    trial_ends_at: null,
    is_admin: false,
    is_reviewer: false,
  },
  nurse: {
    plan: "profesional",
    profession: "nurse",
    trial_ends_at: null,
    is_admin: false,
    is_reviewer: false,
  },
  student: {
    plan: "estudiante",
    profession: null,
    trial_ends_at: null,
    is_admin: false,
    is_reviewer: false,
  },
  trialExpired: {
    plan: "trial",
    profession: "psychologist",
    // Trial expirado hace 1 día.
    trial_ends_at: new Date(Date.now() - 86_400_000),
    is_admin: false,
    is_reviewer: false,
  },
  unlimitedPharmacist: {
    // Farmacéutico con plan ilimitado: accede por plan, no por profesión.
    plan: "ilimitado",
    profession: "pharmacist",
    trial_ends_at: null,
    is_admin: false,
    is_reviewer: false,
  },
} as const;

/**
 * Construye un mock de PrismaService cuyo user.findUnique devuelve el usuario dado.
 * @param userRecord fila del usuario a devolver, o null si no existe
 */
function buildPrismaMock(userRecord: typeof USERS[keyof typeof USERS] | null) {
  return {
    user: {
      findUnique: vi.fn().mockResolvedValue(
        userRecord
          ? {
              ...userRecord,
              // Convierte la Date a Date (ya lo es) o null.
              trial_ends_at:
                "trial_ends_at" in userRecord && userRecord.trial_ends_at instanceof Date
                  ? userRecord.trial_ends_at
                  : null,
            }
          : null,
      ),
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ===========================================================================
describe("MentalHealthModuleGuard.canActivate()", () => {
  it("admin (is_admin=true) → accede al módulo sin importar plan/profesión", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.admin) as any);
    const result = await guard.canActivate(buildContext("admin-id"));
    expect(result).toBe(true);
  });

  it("revisor médico (is_reviewer=true) → accede aunque no tenga plan pro", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.reviewer) as any);
    const result = await guard.canActivate(buildContext("reviewer-id"));
    expect(result).toBe(true);
  });

  // BETA INTERNA: mientras el módulo de pacientes está en implementación, los
  // profesionales clínicos y el plan ilimitado NO acceden — solo admin/revisor.
  it("psicólogo con plan 'profesional' → ForbiddenException (beta interna: solo staff)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.psychologist) as any);
    await expect(guard.canActivate(buildContext("psychologist-id"))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("médico con plan 'profesional' → ForbiddenException (beta interna: solo staff)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.physician) as any);
    await expect(guard.canActivate(buildContext("physician-id"))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("enfermero con plan 'profesional' → ForbiddenException (beta interna: solo staff)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.nurse) as any);
    await expect(guard.canActivate(buildContext("nurse-id"))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("plan 'ilimitado' (no staff) → ForbiddenException (beta interna: solo staff)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.unlimitedPharmacist) as any);
    await expect(guard.canActivate(buildContext("unlimited-id"))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("estudiante → ForbiddenException (plan 'estudiante' solo accede a core)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.student) as any);
    await expect(guard.canActivate(buildContext("student-id"))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("psicólogo con trial expirado → ForbiddenException (plan trial expirado = solo core)", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(USERS.trialExpired) as any);
    await expect(
      guard.canActivate(buildContext("trial-expired-id")),
    ).rejects.toThrow(ForbiddenException);
  });

  it("usuario que no existe en BD → ForbiddenException", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(buildPrismaMock(null) as any);
    await expect(
      guard.canActivate(buildContext("ghost-user-id")),
    ).rejects.toThrow(ForbiddenException);
  });

  it("verifica que se consulta BD con el id correcto del medexUser", async () => {
    const prismaMock = buildPrismaMock(USERS.admin);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const guard = new MentalHealthModuleGuard(prismaMock as any);
    await guard.canActivate(buildContext("specific-user-123"));
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      where: { id: "specific-user-123" },
      select: expect.objectContaining({
        plan: true,
        profession: true,
        is_admin: true,
        is_reviewer: true,
      }),
    });
  });
});
