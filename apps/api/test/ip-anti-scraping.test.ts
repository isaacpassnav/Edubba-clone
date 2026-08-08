/**
 * Tests unitarios de la defensa anti-scraping POR IP (cuenta demo compartida).
 *
 * Cubre:
 * 1. parseTrustProxy — traducción de TRUST_PROXY al formato de Express.
 * 2. UserThrottlerGuard.getTracker — keying por (cuenta demo + IP); cuentas
 *    normales sin sufijo de IP; demo sin IP cae a keying por cuenta.
 * 3. UsersService.tryConsumeSearch — ruta demo+IP (cuota por IP) vs. ruta normal.
 * 4. Detección y ban de IP — advertir (Sentry warning) → bloquear (banned_ips),
 *    idempotencia del ban.
 * 5. IpBanGuard — rechaza IP baneada (403), deja pasar IP limpia/expirada/sin IP.
 *
 * Estrategia de mocks:
 * - `loadApiEnv` mockeado con umbrales bajos (WARN=10, BAN=12) para facilitar.
 * - `@sentry/nestjs` mockeado para verificar las alertas sin red.
 * - `PrismaService` mockeado con vi.fn() (control por llamada de $queryRaw).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { ForbiddenException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import type {
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from "@nestjs/throttler";
import type { Reflector } from "@nestjs/core";

// ---------------------------------------------------------------------------
// Mocks — antes de importar los módulos bajo prueba.
// ---------------------------------------------------------------------------

vi.mock("@sentry/nestjs", () => ({
  captureMessage: vi.fn(),
  captureException: vi.fn(),
  init: vi.fn(),
}));

vi.mock("../src/env", () => ({
  loadApiEnv: vi.fn(() => ({
    PORT: 3001,
    NODE_ENV: "test",
    SUPABASE_URL: "https://test.supabase.co",
    TRIAL_EXPIRED_DAILY_LIMIT: 10,
    TRIAL_ACTIVE_DAILY_LIMIT: 1000,
    ESTUDIANTE_DAILY_LIMIT: 150,
    PROFESIONAL_DAILY_LIMIT: 400,
    ILIMITADO_DAILY_LIMIT: 1000,
    DEMO_EMAILS: "demo@gmail.com,demopro@gmail.com",
    DEMO_SEARCH_DAILY_LIMIT: 80,
    CULQI_SECRET_KEY: "sk_test_dummy",
    CULQI_WEBHOOK_SECRET: "wh_test_dummy",
    CULQI_PLAN_ID_ESTUDIANTE_MONTHLY: "pln_est_mo",
    CULQI_PLAN_ID_ESTUDIANTE_ANNUAL: "pln_est_an",
    CULQI_PLAN_ID_PROFESIONAL_MONTHLY: "pln_pro_mo",
    CULQI_PLAN_ID_PROFESIONAL_ANNUAL: "pln_pro_an",
    CULQI_PLAN_ID_ILIMITADO_MONTHLY: "pln_ili_mo",
    CULQI_PLAN_ID_ILIMITADO_ANNUAL: "pln_ili_an",
    ABUSE_BAN_THRESHOLD: 30,
    ABUSE_BAN_HOURS: 2,
    // Umbrales por IP bajos para los tests (WARN=10, BAN=12).
    ABUSE_IP_WARN_THRESHOLD: 10,
    ABUSE_IP_BAN_THRESHOLD: 12,
    ABUSE_IP_BAN_HOURS: 6,
    IP_BAN_CACHE_TTL_MS: 30000,
    // TRUST_PROXY = "1" (armado): activa la defensa por IP en los tests.
    // parseTrustProxy se prueba aparte con su propio set de valores.
    TRUST_PROXY: "1",
    IP_DEBUG_ENABLED: "false",
  })),
}));

// Imports DESPUÉS de los mocks.
import { parseTrustProxy } from "../src/common/trust-proxy.util";
import { UserThrottlerGuard } from "../src/common/user-throttler.guard";
import { UsersService } from "../src/users/users.service";
import { IpBanGuard } from "../src/auth/ip-ban.guard";
import type { PrismaService } from "../src/prisma/prisma.service";
import { loadApiEnv } from "../src/env";
import * as SentryMock from "@sentry/nestjs";

// ---------------------------------------------------------------------------
// 1. parseTrustProxy
// ---------------------------------------------------------------------------

describe("parseTrustProxy — traducción de TRUST_PROXY a Express", () => {
  it("'false' / '' / '0' → false (default conservador: no confiar)", () => {
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("0")).toBe(false);
    expect(parseTrustProxy("  FALSE ")).toBe(false);
  });

  it("'true' → true (confiar en toda la cadena)", () => {
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy("True")).toBe(true);
  });

  it("número de hops → number", () => {
    expect(parseTrustProxy("1")).toBe(1);
    expect(parseTrustProxy("2")).toBe(2);
  });

  it("valor no reconocido → false (degradación segura)", () => {
    expect(parseTrustProxy("10.0.0.0/8")).toBe(false);
    expect(parseTrustProxy("abc")).toBe(false);
    expect(parseTrustProxy("-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. UserThrottlerGuard.getTracker — keying demo por IP
// ---------------------------------------------------------------------------

/** Expone getTracker (protected) para los tests. */
class TestableGuard extends UserThrottlerGuard {
  async testGetTracker(req: Record<string, unknown>): Promise<string> {
    return this.getTracker(req);
  }
}

/** Construye un guard de prueba con dependencias mínimas. */
function buildGuard(): TestableGuard {
  const options: ThrottlerModuleOptions = [
    { name: "burst", ttl: 1_000, limit: 30 },
  ];
  const storage = { increment: vi.fn() } as unknown as ThrottlerStorage;
  const reflector = {} as unknown as Reflector;
  return new TestableGuard(options, storage, reflector);
}

/** JWT de test (sin firma válida) con el payload dado. */
function buildFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "ES256" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

describe("UserThrottlerGuard.getTracker — keying demo por (cuenta + IP)", () => {
  it("cuenta demo (medexUser) → tracker incluye la IP", async () => {
    const guard = buildGuard();
    const tracker = await guard.testGetTracker({
      ip: "200.1.2.3",
      headers: {},
      medexUser: { id: "demo-uid", email: "demo@gmail.com" },
    });
    expect(tracker).toBe("uid:demo-uid:ip:200.1.2.3");
  });

  it("dos IPs distintas con la MISMA cuenta demo → trackers distintos", async () => {
    const guard = buildGuard();
    const a = await guard.testGetTracker({
      ip: "200.1.2.3",
      headers: {},
      medexUser: { id: "demo-uid", email: "demo@gmail.com" },
    });
    const b = await guard.testGetTracker({
      ip: "200.9.9.9",
      headers: {},
      medexUser: { id: "demo-uid", email: "demo@gmail.com" },
    });
    expect(a).not.toBe(b);
  });

  it("cuenta NORMAL → tracker SIN IP (keying por cuenta, no afectado)", async () => {
    const guard = buildGuard();
    const tracker = await guard.testGetTracker({
      ip: "200.1.2.3",
      headers: {},
      medexUser: { id: "real-uid", email: "doc@hospital.pe" },
    });
    expect(tracker).toBe("uid:real-uid");
  });

  it("cuenta demo SIN IP resolvible → cae a keying por cuenta", async () => {
    const guard = buildGuard();
    const tracker = await guard.testGetTracker({
      headers: {},
      medexUser: { id: "demo-uid", email: "demo@gmail.com" },
    });
    expect(tracker).toBe("uid:demo-uid");
  });

  it("ruta JWT sin verificar: email demo en el payload → incluye IP", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "demo-sub", email: "demopro@gmail.com" });
    const tracker = await guard.testGetTracker({
      ip: "10.20.30.40",
      headers: { authorization: `Bearer ${jwt}` },
    });
    expect(tracker).toBe("uid:demo-sub:ip:10.20.30.40");
  });

  it("ruta JWT sin verificar: email NO demo → sin IP", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "real-sub", email: "real@hospital.pe" });
    const tracker = await guard.testGetTracker({
      ip: "10.20.30.40",
      headers: { authorization: `Bearer ${jwt}` },
    });
    expect(tracker).toBe("uid:real-sub");
  });
});

// ---------------------------------------------------------------------------
// 3 + 4. UsersService.tryConsumeSearch — ruta demo+IP, detección y ban de IP
// ---------------------------------------------------------------------------

const DEMO_USER_ID = "demo-account-uid";
const DEMO_EMAIL = "demo@gmail.com";
const CLIENT_IP = "190.230.1.50";

/**
 * Mock de PrismaService con control por llamada de $queryRaw.
 * @param queryRawResults - resultados sucesivos de $queryRaw (mockResolvedValueOnce)
 * @param ipUsageCount - search_count que devuelve ipDailyUsage.findUnique
 */
function buildPrismaMock(
  queryRawResults: unknown[],
  ipUsageCount = 80,
): PrismaService {
  let q = vi.fn();
  for (const r of queryRawResults) q = q.mockResolvedValueOnce(r);
  return {
    $queryRaw: q,
    ipDailyUsage: {
      findUnique: vi.fn().mockResolvedValue({ search_count: ipUsageCount }),
    },
    dailyUsage: {
      findUnique: vi.fn().mockResolvedValue({ search_count: 1 }),
    },
    user: {
      findUnique: vi.fn().mockResolvedValue({ banned_until: null }),
      update: vi.fn().mockResolvedValue({}),
    },
  } as unknown as PrismaService;
}

describe("UsersService.tryConsumeSearch — cuota POR (cuenta demo + IP)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("demo + IP, bajo el cap → allowed=true, limit=80 (DEMO_SEARCH_DAILY_LIMIT)", async () => {
    const prisma = buildPrismaMock([[{ search_count: 5 }]]);
    const service = new UsersService(prisma);

    const result = await service.tryConsumeSearch(
      DEMO_USER_ID,
      "ilimitado",
      null,
      DEMO_EMAIL,
      CLIENT_IP,
    );

    expect(result.allowed).toBe(true);
    expect(result.used).toBe(5);
    expect(result.limit).toBe(80);
    // Una sola query (la del ip_daily_usage); no toca la ruta por cuenta.
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
  });

  it("demo + IP, cap alcanzado → allowed=false con used leído de ip_daily_usage", async () => {
    // 1ª query (insert ip) → []; 2ª (over_limit update) → attempts bajos (sin ban).
    const prisma = buildPrismaMock([[], [{ over_limit_attempts: 1 }]], 80);
    const service = new UsersService(prisma);

    const result = await service.tryConsumeSearch(
      DEMO_USER_ID,
      "ilimitado",
      null,
      DEMO_EMAIL,
      CLIENT_IP,
    );

    expect(result.allowed).toBe(false);
    expect(result.used).toBe(80);
    expect(result.limit).toBe(80);
    expect(prisma.ipDailyUsage.findUnique).toHaveBeenCalledOnce();
  });

  it("ADVERTIR: al cruzar ABUSE_IP_WARN_THRESHOLD (=10) emite Sentry warning, sin banear", async () => {
    const prisma = buildPrismaMock([[], [{ over_limit_attempts: 10 }]], 80);
    const service = new UsersService(prisma);

    await service.tryConsumeSearch(DEMO_USER_ID, "ilimitado", null, DEMO_EMAIL, CLIENT_IP);

    expect(SentryMock.captureMessage).toHaveBeenCalledOnce();
    const call = (SentryMock.captureMessage as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0]).toBe("ip_advertida_por_abuso");
    expect(call[1].level).toBe("warning");
    expect(call[1].extra.ip).toBe(CLIENT_IP);
    // Sin PII: ni email ni término de búsqueda.
    expect(call[1].extra.email).toBeUndefined();
    expect(call[1].extra.query).toBeUndefined();
    // Solo 2 queries: insert + over_limit. NO se intentó el insert en banned_ips.
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it("BLOQUEAR: sobre ABUSE_IP_BAN_THRESHOLD (=12) escribe banned_ips y alerta", async () => {
    // attempts=13 (>12) → insert en banned_ips devuelve fila (nuevo ban).
    const prisma = buildPrismaMock(
      [[], [{ over_limit_attempts: 13 }], [{ ip: CLIENT_IP }]],
      80,
    );
    const service = new UsersService(prisma);

    await service.tryConsumeSearch(DEMO_USER_ID, "ilimitado", null, DEMO_EMAIL, CLIENT_IP);

    // 3 queries: insert ip_daily_usage + over_limit update + insert banned_ips.
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
    expect(SentryMock.captureMessage).toHaveBeenCalledOnce();
    const call = (SentryMock.captureMessage as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0]).toBe("ip_baneada_por_abuso");
    expect(call[1].extra.ip).toBe(CLIENT_IP);
    expect(call[1].extra.banned_until_iso).toBeDefined();
  });

  it("IDEMPOTENCIA: si banned_ips ya tenía ban vigente (RETURNING vacío) → no re-alerta", async () => {
    // attempts=20 (>12) pero el upsert no actualiza (ya baneada) → [].
    const prisma = buildPrismaMock(
      [[], [{ over_limit_attempts: 20 }], []],
      80,
    );
    const service = new UsersService(prisma);

    await service.tryConsumeSearch(DEMO_USER_ID, "ilimitado", null, DEMO_EMAIL, CLIENT_IP);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
    // No hay alerta de ban (ya estaba baneada). Tampoco la de advertencia (attempts≠10).
    expect(SentryMock.captureMessage).not.toHaveBeenCalled();
  });

  it("cuenta NORMAL con IP → usa la ruta por cuenta (daily_usage), NO ip_daily_usage", async () => {
    const prisma = buildPrismaMock([[{ search_count: 3 }]]);
    const service = new UsersService(prisma);

    const result = await service.tryConsumeSearch(
      "real-uid",
      "profesional",
      null,
      "doc@hospital.pe",
      CLIENT_IP,
    );

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(400); // PROFESIONAL_DAILY_LIMIT (no demo)
    // La ruta por cuenta NO consulta ip_daily_usage.
    expect(prisma.ipDailyUsage.findUnique).not.toHaveBeenCalled();
  });

  it("cuenta demo SIN IP → cae a la ruta por cuenta (modo seguro)", async () => {
    const prisma = buildPrismaMock([[{ search_count: 7 }]]);
    const service = new UsersService(prisma);

    const result = await service.tryConsumeSearch(
      DEMO_USER_ID,
      "ilimitado",
      null,
      DEMO_EMAIL,
      // sin ip
    );

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(80); // sigue siendo el cap demo, pero por cuenta
    expect(prisma.ipDailyUsage.findUnique).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 5. IpBanGuard — rechazo por IP baneada
// ---------------------------------------------------------------------------

/** Mock de ExecutionContext que devuelve un request con la IP dada. */
function makeCtx(ip: string | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ ip }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

/**
 * Mock de Reflector para el IpBanGuard.
 * @param skip valor que devuelve getAllAndOverride (SKIP_IP_BAN_KEY)
 */
function buildGuardReflector(skip: boolean | undefined = undefined): Reflector {
  return {
    getAllAndOverride: vi.fn().mockReturnValue(skip),
  } as unknown as Reflector;
}

/** Mock de PrismaService para el IpBanGuard. */
function buildGuardPrisma(bannedUntil: Date | null): PrismaService {
  return {
    bannedIp: {
      findUnique: vi.fn().mockResolvedValue(
        bannedUntil === null ? null : { banned_until: bannedUntil },
      ),
    },
  } as unknown as PrismaService;
}

describe("IpBanGuard.canActivate — ban por IP", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rechaza (403) cuando la IP tiene banned_until en el futuro", async () => {
    const prisma = buildGuardPrisma(new Date(Date.now() + 60_000));
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await expect(guard.canActivate(makeCtx("1.2.3.4"))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("el mensaje 403 es genérico (no revela duración ni motivo)", async () => {
    const prisma = buildGuardPrisma(new Date(Date.now() + 60_000));
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await expect(guard.canActivate(makeCtx("1.2.3.4"))).rejects.toThrow(
      "Acceso temporalmente bloqueado por actividad inusual. Inténtalo más tarde.",
    );
  });

  it("deja pasar cuando la IP no tiene ban (null)", async () => {
    const prisma = buildGuardPrisma(null);
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await expect(guard.canActivate(makeCtx("1.2.3.4"))).resolves.toBe(true);
  });

  it("deja pasar cuando el ban ya expiró", async () => {
    const prisma = buildGuardPrisma(new Date(Date.now() - 1000));
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await expect(guard.canActivate(makeCtx("1.2.3.4"))).resolves.toBe(true);
  });

  it("deja pasar (sin consultar BD) cuando no hay IP resolvible", async () => {
    const prisma = buildGuardPrisma(null);
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await expect(guard.canActivate(makeCtx(undefined))).resolves.toBe(true);
    expect(prisma.bannedIp.findUnique).not.toHaveBeenCalled();
  });

  it("usa caché: una 2ª petición de la misma IP no vuelve a consultar la BD dentro del TTL", async () => {
    const prisma = buildGuardPrisma(null);
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await guard.canActivate(makeCtx("5.5.5.5"));
    await guard.canActivate(makeCtx("5.5.5.5"));
    // Segunda llamada servida desde caché → una sola consulta a la BD.
    expect(prisma.bannedIp.findUnique).toHaveBeenCalledOnce();
  });

  it("ruta exenta (@SkipIpBan) → deja pasar SIN consultar la BD", async () => {
    const prisma = buildGuardPrisma(new Date(Date.now() + 60_000)); // IP baneada
    const guard = new IpBanGuard(prisma, buildGuardReflector(true)); // skip = true
    // Aunque la IP esté baneada, la ruta exenta (health) no debe consultar ni bloquear.
    await expect(guard.canActivate(makeCtx("1.2.3.4"))).resolves.toBe(true);
    expect(prisma.bannedIp.findUnique).not.toHaveBeenCalled();
  });

  it("defensa por IP DESARMADA (TRUST_PROXY=false) → deja pasar SIN consultar la BD", async () => {
    // Override puntual del env: TRUST_PROXY=false → guard no-op (banned_ips vacía).
    vi.mocked(loadApiEnv).mockReturnValueOnce({
      TRUST_PROXY: "false",
    } as unknown as ReturnType<typeof loadApiEnv>);
    const prisma = buildGuardPrisma(new Date(Date.now() + 60_000)); // IP "baneada"
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await expect(guard.canActivate(makeCtx("1.2.3.4"))).resolves.toBe(true);
    expect(prisma.bannedIp.findUnique).not.toHaveBeenCalled();
  });

  it("FAIL-OPEN: si la consulta a banned_ips falla (timeout), deja pasar (no 500)", async () => {
    const prisma = {
      bannedIp: {
        findUnique: vi.fn().mockRejectedValue(new Error("pool timeout")),
      },
    } as unknown as PrismaService;
    const guard = new IpBanGuard(prisma, buildGuardReflector());
    await expect(guard.canActivate(makeCtx("1.2.3.4"))).resolves.toBe(true);
    // El fallo se reporta a Sentry (sin tumbar la request).
    expect(SentryMock.captureException).toHaveBeenCalled();
  });
});
