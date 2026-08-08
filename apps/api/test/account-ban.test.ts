/**
 * Tests unitarios del sistema de ban temporal por abuso de cuota (anti-scraping).
 *
 * Cubre:
 * 1. `UsersService.tryConsumeSearch` — ban se activa tras cruzar over_limit_attempts threshold.
 * 2. Idempotencia del ban — no re-banear si ya hay ban activo.
 * 3. `BanGuard.canActivate` — rechaza (403) cuando banned_until > now().
 * 4. `BanGuard.canActivate` — pasa cuando banned_until es null o expirado.
 *
 * Estrategia de mocks:
 * - `loadApiEnv` se mockea con ABUSE_BAN_THRESHOLD=5 (bajo para facilitar los tests).
 * - `@sentry/nestjs` se mockea para verificar que se llama captureMessage.
 * - `PrismaService` se mockea con vi.fn() para controlar las respuestas de BD.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { ForbiddenException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";

// ---------------------------------------------------------------------------
// Mocks — deben hoistarse antes de cualquier import del módulo.
// ---------------------------------------------------------------------------

vi.mock("../src/env", () => ({
  /**
   * Env mínimo de test. ABUSE_BAN_THRESHOLD=5 para facilitar las pruebas
   * sin llegar a los 30 intentos reales del default.
   */
  loadApiEnv: vi.fn(() => ({
    PORT: 3001,
    NODE_ENV: "test",
    SUPABASE_URL: "https://test.supabase.co",
    TRIAL_EXPIRED_DAILY_LIMIT: 10,
    TRIAL_ACTIVE_DAILY_LIMIT: 1000,
    ESTUDIANTE_DAILY_LIMIT: 150,
    PROFESIONAL_DAILY_LIMIT: 400,
    ILIMITADO_DAILY_LIMIT: 1000,
    DEMO_EMAILS: "demo@gmail.com",
    DEMO_SEARCH_DAILY_LIMIT: 80,
    CULQI_SECRET_KEY: "sk_test_dummy",
    CULQI_WEBHOOK_SECRET: "wh_test_dummy",
    CULQI_PLAN_ID_ESTUDIANTE_MONTHLY: "pln_est_mo",
    CULQI_PLAN_ID_ESTUDIANTE_ANNUAL: "pln_est_an",
    CULQI_PLAN_ID_PROFESIONAL_MONTHLY: "pln_pro_mo",
    CULQI_PLAN_ID_PROFESIONAL_ANNUAL: "pln_pro_an",
    CULQI_PLAN_ID_ILIMITADO_MONTHLY: "pln_ili_mo",
    CULQI_PLAN_ID_ILIMITADO_ANNUAL: "pln_ili_an",
    // Umbral bajo para los tests: se necesita solo 5 intentos para banear.
    ABUSE_BAN_THRESHOLD: 5,
    ABUSE_BAN_HOURS: 2,
  })),
}));

vi.mock("@sentry/nestjs", () => ({
  captureMessage: vi.fn(),
  captureException: vi.fn(),
  init: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Imports DESPUÉS de los mocks (orden crítico para que los mocks sean efectivos).
// ---------------------------------------------------------------------------

import { UsersService } from "../src/users/users.service";
import { BanGuard } from "../src/auth/ban.guard";
import type { PrismaService } from "../src/prisma/prisma.service";
import * as SentryMock from "@sentry/nestjs";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const USER_ID = "user-ban-test-001";

/**
 * Construye un mock de PrismaService con control por llamada de $queryRaw.
 * `firstQueryRawResult`: resultado del INSERT/UPDATE de search_count (la query principal).
 * `secondQueryRawResult`: resultado del UPDATE de over_limit_attempts.
 */
function buildBanPrismaMock({
  firstQueryRawResult,
  secondQueryRawResult,
  userBannedUntil = null,
  dailyUsageCount = 5,
}: {
  firstQueryRawResult: Array<{ search_count: number }>;
  secondQueryRawResult: Array<{ over_limit_attempts: number }>;
  userBannedUntil?: Date | null;
  dailyUsageCount?: number;
}) {
  const queryRawMock = vi
    .fn()
    .mockResolvedValueOnce(firstQueryRawResult)
    .mockResolvedValueOnce(secondQueryRawResult);

  return {
    $queryRaw: queryRawMock,
    dailyUsage: {
      findUnique: vi.fn().mockResolvedValue({ search_count: dailyUsageCount }),
    },
    user: {
      findUnique: vi.fn().mockResolvedValue({ banned_until: userBannedUntil }),
      update: vi.fn().mockResolvedValue({}),
    },
  } as unknown as PrismaService;
}

/**
 * Crea un mock de ExecutionContext de NestJS para el BanGuard.
 * Simula que SupabaseAuthGuard ya estableció req.medexUser.
 */
function makeMockContext(userId: string | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        medexUser: userId !== undefined ? { id: userId, email: "test@x.com" } : undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}

// ---------------------------------------------------------------------------
// 1. tryConsumeSearch — ban se activa al cruzar el threshold
// ---------------------------------------------------------------------------

describe("UsersService.tryConsumeSearch — ban temporal (anti-scraping)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ban se activa cuando over_limit_attempts cruza el threshold", async () => {
    // ABUSE_BAN_THRESHOLD = 5 (del mock de env).
    // La segunda query devuelve over_limit_attempts = 6 → 6 > 5 → ban.
    const prismaMock = buildBanPrismaMock({
      firstQueryRawResult: [],               // search denegada (sobre cuota)
      secondQueryRawResult: [{ over_limit_attempts: 6 }],
      userBannedUntil: null,                // no baneado previo
    });
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "estudiante",
      null,
      "user@hospital.pe",
    );

    // El resultado sigue siendo denegado.
    expect(result.allowed).toBe(false);

    // Se invocó user.update para setear banned_until.
    expect(prismaMock.user.update).toHaveBeenCalledOnce();
    const updateCall = (prismaMock.user.update as ReturnType<typeof vi.fn>).mock.calls[0][0] as {
      data: { banned_until: Date };
    };
    // banned_until debe ser en el futuro (ahora + 2h).
    expect(updateCall.data.banned_until.getTime()).toBeGreaterThan(Date.now());

    // Sentry recibió la alerta de ban.
    expect(SentryMock.captureMessage).toHaveBeenCalledOnce();
    const sentryCall = (SentryMock.captureMessage as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(sentryCall[0]).toBe("cuenta_baneada_por_abuso");
    expect(sentryCall[1].level).toBe("warning");
    // El contexto NO incluye email ni término de búsqueda (PII-safe).
    expect(sentryCall[1].extra.userId).toBe(USER_ID);
    expect(sentryCall[1].extra.plan).toBe("estudiante");
    expect(sentryCall[1].extra.over_limit_attempts).toBe(6);
    expect(sentryCall[1].extra.email).toBeUndefined();
    expect(sentryCall[1].extra.query).toBeUndefined();
  });

  it("ban NO se activa si over_limit_attempts no cruza el threshold", async () => {
    // over_limit_attempts = 4 → 4 <= 5 → sin ban.
    const prismaMock = buildBanPrismaMock({
      firstQueryRawResult: [],
      secondQueryRawResult: [{ over_limit_attempts: 4 }],
      userBannedUntil: null,
    });
    const service = new UsersService(prismaMock);

    await service.tryConsumeSearch(USER_ID, "profesional", null, "user@x.com");

    // user.findUnique y user.update NO se llaman (umbral no cruzado).
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(SentryMock.captureMessage).not.toHaveBeenCalled();
  });

  it("exactamente en el threshold (=5) no activa el ban (solo > threshold)", async () => {
    // over_limit_attempts = 5 → 5 <= 5 → sin ban (la condición es >).
    const prismaMock = buildBanPrismaMock({
      firstQueryRawResult: [],
      secondQueryRawResult: [{ over_limit_attempts: 5 }],
      userBannedUntil: null,
    });
    const service = new UsersService(prismaMock);

    await service.tryConsumeSearch(USER_ID, "trial", new Date(0), "user@x.com");

    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(SentryMock.captureMessage).not.toHaveBeenCalled();
  });

  it("idempotencia: no re-banear si ya hay ban activo (banned_until en el futuro)", async () => {
    const futureBan = new Date(Date.now() + 2 * 60 * 60 * 1000); // +2h
    const prismaMock = buildBanPrismaMock({
      firstQueryRawResult: [],
      secondQueryRawResult: [{ over_limit_attempts: 10 }],
      userBannedUntil: futureBan, // ya baneado
    });
    const service = new UsersService(prismaMock);

    await service.tryConsumeSearch(USER_ID, "ilimitado", null, "user@x.com");

    // user.findUnique SÍ se llama (para verificar si ya está baneado).
    expect(prismaMock.user.findUnique).toHaveBeenCalledOnce();
    // Pero user.update NO: la cuenta ya está baneada → no extender.
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    // Sentry tampoco recibe una nueva alerta.
    expect(SentryMock.captureMessage).not.toHaveBeenCalled();
  });

  it("re-banear SÍ si el ban previo ya expiró (banned_until en el pasado)", async () => {
    const pastBan = new Date(Date.now() - 1000); // expirado hace 1 segundo
    const prismaMock = buildBanPrismaMock({
      firstQueryRawResult: [],
      secondQueryRawResult: [{ over_limit_attempts: 7 }],
      userBannedUntil: pastBan, // ban expirado
    });
    const service = new UsersService(prismaMock);

    await service.tryConsumeSearch(USER_ID, "estudiante", null, "user@x.com");

    // Ban expirado → se aplica uno nuevo.
    expect(prismaMock.user.update).toHaveBeenCalledOnce();
    expect(SentryMock.captureMessage).toHaveBeenCalledOnce();
  });

  it("si la búsqueda está permitida (allowed=true), no se incrementa over_limit_attempts", async () => {
    // search_count devuelto → allowed=true; el UPDATE de over_limit_attempts NO se llama.
    const prismaMock = buildBanPrismaMock({
      firstQueryRawResult: [{ search_count: 1 }], // búsqueda permitida
      secondQueryRawResult: [],                    // no debería llamarse
    });
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(USER_ID, "profesional", null, "user@x.com");

    expect(result.allowed).toBe(true);
    // Solo una llamada a $queryRaw (la del search, no la del over_limit_attempts).
    expect(prismaMock.$queryRaw).toHaveBeenCalledOnce();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 2. BanGuard — chequeo de banned_until en el guard
// ---------------------------------------------------------------------------

describe("BanGuard.canActivate — chequeo de ban temporal", () => {
  /** Construye un mock mínimo de PrismaService solo para el guard. */
  function buildGuardPrismaMock(bannedUntil: Date | null) {
    return {
      user: {
        findUnique: vi.fn().mockResolvedValue({ banned_until: bannedUntil }),
      },
    } as unknown as PrismaService;
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rechaza (ForbiddenException) cuando banned_until está en el futuro", async () => {
    const prismaMock = buildGuardPrismaMock(new Date(Date.now() + 60_000));
    const guard = new BanGuard(prismaMock);
    const ctx = makeMockContext(USER_ID);

    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
  });

  it("el mensaje del 403 es genérico (no revela duración ni motivo técnico)", async () => {
    const prismaMock = buildGuardPrismaMock(new Date(Date.now() + 60_000));
    const guard = new BanGuard(prismaMock);
    const ctx = makeMockContext(USER_ID);

    await expect(guard.canActivate(ctx)).rejects.toThrow(
      "Tu cuenta está temporalmente suspendida por actividad inusual. Inténtalo más tarde.",
    );
  });

  it("permite el paso cuando banned_until es null (nunca baneado)", async () => {
    const prismaMock = buildGuardPrismaMock(null);
    const guard = new BanGuard(prismaMock);
    const ctx = makeMockContext(USER_ID);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it("permite el paso cuando banned_until ya expiró (ban cumplido)", async () => {
    // Ban expiró hace 1 segundo: la cuenta ya no está bloqueada.
    const prismaMock = buildGuardPrismaMock(new Date(Date.now() - 1000));
    const guard = new BanGuard(prismaMock);
    const ctx = makeMockContext(USER_ID);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it("permite el paso sin usuario autenticado (sin req.medexUser)", async () => {
    // Sin medexUser: SupabaseAuthGuard lo rechazará si aplica.
    // BanGuard no debe lanzar ni consultar la BD.
    const prismaMock = buildGuardPrismaMock(null);
    const guard = new BanGuard(prismaMock);
    const ctx = makeMockContext(undefined);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it("verifica la BD con el userId correcto (no mezcla usuarios)", async () => {
    const prismaMock = buildGuardPrismaMock(null);
    const guard = new BanGuard(prismaMock);
    const targetUserId = "specific-user-abc";
    const ctx = makeMockContext(targetUserId);

    await guard.canActivate(ctx);

    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      where: { id: targetUserId },
      select: { banned_until: true },
    });
  });
});
