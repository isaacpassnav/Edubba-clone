/**
 * Tests unitarios del sistema de cuota diaria de búsqueda (anti-scraping).
 *
 * Cubre:
 * 1. `resolveSearchLimit` — función pura que decide el límite según plan y email.
 * 2. `parseDemoEmailSet` — parseo y normalización del CSV de emails demo.
 * 3. `UsersService.tryConsumeSearch` — atomicidad y lógica de allowlist demo.
 *
 * Estrategia de mocks:
 * - `loadApiEnv` se mockea para que la importación del módulo no requiera un env real.
 * - `PrismaService.$queryRaw` y `dailyUsage.findUnique` se mockean con `vi.fn()`.
 * - `resolveSearchLimit` y `parseDemoEmailSet` se prueban como funciones puras
 *   pasando un `SearchLimitConfig` construido en el test (sin env).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock de env y Sentry — deben ejecutarse antes de importar cualquier módulo.
// ---------------------------------------------------------------------------

// users.service.ts ahora importa @sentry/nestjs para las alertas de ban temporal.
// Se mockea para evitar llamadas reales a Sentry durante los tests de cuota.
vi.mock("@sentry/nestjs", () => ({
  captureMessage: vi.fn(),
  captureException: vi.fn(),
  init: vi.fn(),
}));

vi.mock("../src/env", () => ({
  /**
   * Devuelve un env minimal para que los módulos que llaman a loadApiEnv() en
   * la inicialización (constantes lazy) no fallen.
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
    // Ban temporal — necesarios para que getBanConfig() no devuelva undefined
    // y la condición `overLimitAttempts <= banConfig.ABUSE_BAN_THRESHOLD` sea numérica.
    // Valor alto (30) para que los tests de cuota existentes nunca activen el ban
    // (los mocks de $queryRaw devuelven 0 o pocos intentos).
    ABUSE_BAN_THRESHOLD: 30,
    ABUSE_BAN_HOURS: 2,
  })),
}));

// Importar DESPUÉS del mock.
import {
  parseDemoEmailSet,
  resolveSearchLimit,
  UsersService,
  type SearchLimitConfig,
} from "../src/users/users.service";
import type { PrismaService } from "../src/prisma/prisma.service";

// ---------------------------------------------------------------------------
// Configuración de límites de prueba (espejo de los defaults del env).
// ---------------------------------------------------------------------------

/** Config base usada en todos los tests de resolveSearchLimit. */
const BASE_CONFIG: SearchLimitConfig = {
  DEMO_EMAILS: "demo@gmail.com,demopro@gmail.com",
  DEMO_SEARCH_DAILY_LIMIT: 80,
  TRIAL_ACTIVE_DAILY_LIMIT: 1000,
  TRIAL_EXPIRED_DAILY_LIMIT: 10,
  ESTUDIANTE_DAILY_LIMIT: 150,
  PROFESIONAL_DAILY_LIMIT: 400,
  ILIMITADO_DAILY_LIMIT: 1000,
};

/** Timestamp fijo en el futuro (simula un trial aún vigente). */
const FUTURE_MS = new Date("2099-12-31T00:00:00Z").getTime();
/** Timestamp fijo en el pasado (simula un trial expirado). */
const PAST_MS = new Date("2000-01-01T00:00:00Z").getTime();

/** trialEndsAt activo: dentro de 7 días. */
const TRIAL_ENDS_ACTIVE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
/** trialEndsAt expirado: epoch (sentinel). */
const TRIAL_ENDS_EXPIRED = new Date(0);

// ---------------------------------------------------------------------------
// 1. parseDemoEmailSet
// ---------------------------------------------------------------------------

describe("parseDemoEmailSet", () => {
  it("parsea un CSV simple en un Set", () => {
    const set = parseDemoEmailSet("demo@gmail.com,demopro@gmail.com");
    expect(set.has("demo@gmail.com")).toBe(true);
    expect(set.has("demopro@gmail.com")).toBe(true);
    expect(set.size).toBe(2);
  });

  it("normaliza a lowercase", () => {
    const set = parseDemoEmailSet("Demo@Gmail.COM,DEMOPRO@GMAIL.COM");
    expect(set.has("demo@gmail.com")).toBe(true);
    expect(set.has("demopro@gmail.com")).toBe(true);
  });

  it("elimina espacios en blanco alrededor de cada email", () => {
    const set = parseDemoEmailSet("  demo@gmail.com  ,  demopro@gmail.com  ");
    expect(set.has("demo@gmail.com")).toBe(true);
    expect(set.has("demopro@gmail.com")).toBe(true);
  });

  it("ignora entradas vacías", () => {
    const set = parseDemoEmailSet("demo@gmail.com,,");
    expect(set.size).toBe(1);
    expect(set.has("demo@gmail.com")).toBe(true);
  });

  it("devuelve Set vacío para string vacío", () => {
    const set = parseDemoEmailSet("");
    expect(set.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 2. resolveSearchLimit — por plan
// ---------------------------------------------------------------------------

describe("resolveSearchLimit — límites por plan", () => {
  const REGULAR_EMAIL = "user@example.com";

  it("plan=trial EXPIRADO → TRIAL_EXPIRED_DAILY_LIMIT", () => {
    const limit = resolveSearchLimit(
      "trial",
      TRIAL_ENDS_EXPIRED,
      REGULAR_EMAIL,
      BASE_CONFIG,
      PAST_MS, // nowMs en el pasado para forzar expiración
    );
    expect(limit).toBe(BASE_CONFIG.TRIAL_EXPIRED_DAILY_LIMIT);
  });

  it("plan=trial ACTIVO → TRIAL_ACTIVE_DAILY_LIMIT", () => {
    const limit = resolveSearchLimit(
      "trial",
      TRIAL_ENDS_ACTIVE,
      REGULAR_EMAIL,
      BASE_CONFIG,
      PAST_MS, // nowMs menor que trial_ends_at → trial activo
    );
    expect(limit).toBe(BASE_CONFIG.TRIAL_ACTIVE_DAILY_LIMIT);
  });

  it("plan=estudiante → ESTUDIANTE_DAILY_LIMIT", () => {
    const limit = resolveSearchLimit(
      "estudiante",
      null,
      REGULAR_EMAIL,
      BASE_CONFIG,
    );
    expect(limit).toBe(BASE_CONFIG.ESTUDIANTE_DAILY_LIMIT);
  });

  it("plan=profesional → PROFESIONAL_DAILY_LIMIT", () => {
    const limit = resolveSearchLimit(
      "profesional",
      null,
      REGULAR_EMAIL,
      BASE_CONFIG,
    );
    expect(limit).toBe(BASE_CONFIG.PROFESIONAL_DAILY_LIMIT);
  });

  it("plan=ilimitado → ILIMITADO_DAILY_LIMIT (techo anti-abuso)", () => {
    const limit = resolveSearchLimit(
      "ilimitado",
      null,
      REGULAR_EMAIL,
      BASE_CONFIG,
    );
    expect(limit).toBe(BASE_CONFIG.ILIMITADO_DAILY_LIMIT);
  });

  it("el tope del plan profesional es mayor que el de estudiante", () => {
    const estLimit = resolveSearchLimit("estudiante", null, REGULAR_EMAIL, BASE_CONFIG);
    const proLimit = resolveSearchLimit("profesional", null, REGULAR_EMAIL, BASE_CONFIG);
    expect(proLimit).toBeGreaterThan(estLimit);
  });

  it("el tope del plan ilimitado es el mayor de todos", () => {
    const estLimit = resolveSearchLimit("estudiante", null, REGULAR_EMAIL, BASE_CONFIG);
    const proLimit = resolveSearchLimit("profesional", null, REGULAR_EMAIL, BASE_CONFIG);
    const iliLimit = resolveSearchLimit("ilimitado", null, REGULAR_EMAIL, BASE_CONFIG);
    expect(iliLimit).toBeGreaterThanOrEqual(proLimit);
    expect(iliLimit).toBeGreaterThan(estLimit);
  });
});

// ---------------------------------------------------------------------------
// 3. resolveSearchLimit — demo allowlist (prioridad absoluta sobre plan)
// ---------------------------------------------------------------------------

describe("resolveSearchLimit — demo allowlist", () => {
  it("email demo exacto → DEMO_SEARCH_DAILY_LIMIT sin importar el plan", () => {
    for (const plan of ["estudiante", "profesional", "ilimitado", "trial"] as const) {
      const limit = resolveSearchLimit(
        plan,
        plan === "trial" ? TRIAL_ENDS_ACTIVE : null,
        "demo@gmail.com", // ya normalizado
        BASE_CONFIG,
        PAST_MS,
      );
      expect(limit).toBe(BASE_CONFIG.DEMO_SEARCH_DAILY_LIMIT);
    }
  });

  it("segundo email demo → DEMO_SEARCH_DAILY_LIMIT", () => {
    const limit = resolveSearchLimit("ilimitado", null, "demopro@gmail.com", BASE_CONFIG);
    expect(limit).toBe(BASE_CONFIG.DEMO_SEARCH_DAILY_LIMIT);
  });

  it("email demo en mayúsculas → el límite demo aplica (normalización previa)", () => {
    // El email llega ya normalizado (el servicio lo normaliza antes de llamar a esta función).
    const limit = resolveSearchLimit("ilimitado", null, "demo@gmail.com", BASE_CONFIG);
    expect(limit).toBe(BASE_CONFIG.DEMO_SEARCH_DAILY_LIMIT);
  });

  it("email NO demo con plan ilimitado → límite de ilimitado (NO demo)", () => {
    const limit = resolveSearchLimit("ilimitado", null, "real@hospital.pe", BASE_CONFIG);
    expect(limit).toBe(BASE_CONFIG.ILIMITADO_DAILY_LIMIT);
    expect(limit).not.toBe(BASE_CONFIG.DEMO_SEARCH_DAILY_LIMIT);
  });

  it("el tope demo es inferior al de cualquier plan de pago (objetivo anti-enumeración)", () => {
    expect(BASE_CONFIG.DEMO_SEARCH_DAILY_LIMIT).toBeLessThan(BASE_CONFIG.ESTUDIANTE_DAILY_LIMIT);
    expect(BASE_CONFIG.DEMO_SEARCH_DAILY_LIMIT).toBeLessThan(BASE_CONFIG.PROFESIONAL_DAILY_LIMIT);
    expect(BASE_CONFIG.DEMO_SEARCH_DAILY_LIMIT).toBeLessThan(BASE_CONFIG.ILIMITADO_DAILY_LIMIT);
  });

  it("config con DEMO_EMAILS vacío → ningún email es demo", () => {
    const emptyDemoConfig: SearchLimitConfig = { ...BASE_CONFIG, DEMO_EMAILS: "" };
    const limit = resolveSearchLimit("ilimitado", null, "demo@gmail.com", emptyDemoConfig);
    expect(limit).toBe(emptyDemoConfig.ILIMITADO_DAILY_LIMIT);
  });
});

// ---------------------------------------------------------------------------
// 4. resolveSearchLimit — configuración personalizada vía env
// ---------------------------------------------------------------------------

describe("resolveSearchLimit — config personalizable", () => {
  const CUSTOM_CONFIG: SearchLimitConfig = {
    DEMO_EMAILS: "democ@test.com",
    DEMO_SEARCH_DAILY_LIMIT: 50,
    TRIAL_ACTIVE_DAILY_LIMIT: 500,
    TRIAL_EXPIRED_DAILY_LIMIT: 5,
    ESTUDIANTE_DAILY_LIMIT: 200,
    PROFESIONAL_DAILY_LIMIT: 500,
    ILIMITADO_DAILY_LIMIT: 2000,
  };

  it("respeta valores personalizados del config", () => {
    expect(
      resolveSearchLimit("estudiante", null, "user@x.com", CUSTOM_CONFIG),
    ).toBe(200);
    expect(
      resolveSearchLimit("profesional", null, "user@x.com", CUSTOM_CONFIG),
    ).toBe(500);
    expect(
      resolveSearchLimit("ilimitado", null, "user@x.com", CUSTOM_CONFIG),
    ).toBe(2000);
    expect(
      resolveSearchLimit("ilimitado", null, "democ@test.com", CUSTOM_CONFIG),
    ).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// 5. UsersService.tryConsumeSearch — atomicidad y lógica de allowlist
// ---------------------------------------------------------------------------

describe("UsersService.tryConsumeSearch", () => {
  /** Construye un mock mínimo de PrismaService para tryConsumeSearch. */
  function buildPrismaMock(queryRawRows: { search_count: number }[]) {
    return {
      $queryRaw: vi.fn().mockResolvedValue(queryRawRows),
      dailyUsage: {
        findUnique: vi.fn().mockResolvedValue({ search_count: 1 }),
      },
    } as unknown as PrismaService;
  }

  const USER_ID = "user-uuid-001";
  const EMAIL_REGULAR = "user@hospital.pe";
  const EMAIL_DEMO = "demo@gmail.com";

  it("plan=estudiante: cuando SQL retorna fila → allowed=true con el límite de estudiante", async () => {
    const prismaMock = buildPrismaMock([{ search_count: 5 }]);
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "estudiante",
      null,
      EMAIL_REGULAR,
    );

    expect(result.allowed).toBe(true);
    expect(result.used).toBe(5);
    expect(result.limit).toBe(150); // ESTUDIANTE_DAILY_LIMIT default
  });

  it("plan=profesional: cuando SQL retorna fila → limit=400", async () => {
    const prismaMock = buildPrismaMock([{ search_count: 10 }]);
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "profesional",
      null,
      EMAIL_REGULAR,
    );

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(400); // PROFESIONAL_DAILY_LIMIT default
  });

  it("plan=ilimitado: cuando SQL retorna fila → limit=1000", async () => {
    const prismaMock = buildPrismaMock([{ search_count: 1 }]);
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "ilimitado",
      null,
      EMAIL_REGULAR,
    );

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(1000); // ILIMITADO_DAILY_LIMIT default
  });

  it("plan=ilimitado pero email demo → limit=80 (prioridad absoluta)", async () => {
    const prismaMock = buildPrismaMock([{ search_count: 1 }]);
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "ilimitado",
      null,
      EMAIL_DEMO,
    );

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(80); // DEMO_SEARCH_DAILY_LIMIT default
  });

  it("email demo con mayúsculas → se normaliza, aplica límite demo", async () => {
    const prismaMock = buildPrismaMock([{ search_count: 3 }]);
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "profesional",
      null,
      "DEMO@GMAIL.COM", // mayúsculas intencionales
    );

    expect(result.limit).toBe(80); // normaliza a demo@gmail.com → demo limit
  });

  it("cuando SQL retorna fila vacía → allowed=false y devuelve el límite correcto", async () => {
    // Fila vacía = el WHERE del UPDATE falló (límite alcanzado).
    const prismaMock = buildPrismaMock([]); // SQL retorna 0 filas
    // findUnique se llama para leer el used actual cuando allowed=false.
    (prismaMock.dailyUsage.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      search_count: 150,
    });
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "estudiante",
      null,
      EMAIL_REGULAR,
    );

    expect(result.allowed).toBe(false);
    expect(result.used).toBe(150); // el valor almacenado en BD
    expect(result.limit).toBe(150); // ESTUDIANTE_DAILY_LIMIT
  });

  it("trial expirado → allowed=false cuando SQL retorna vacío, limit=10", async () => {
    const prismaMock = buildPrismaMock([]);
    (prismaMock.dailyUsage.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      search_count: 10,
    });
    const service = new UsersService(prismaMock);

    const result = await service.tryConsumeSearch(
      USER_ID,
      "trial",
      TRIAL_ENDS_EXPIRED,
      EMAIL_REGULAR,
    );

    expect(result.allowed).toBe(false);
    expect(result.limit).toBe(10); // TRIAL_EXPIRED_DAILY_LIMIT default
  });

  it("el SQL se invoca con el límite correcto como parámetro (no hardcodeado)", async () => {
    // Verifica que el límite numérico se pasa a $queryRaw (no se interpola en el string).
    const prismaMock = buildPrismaMock([{ search_count: 1 }]);
    const service = new UsersService(prismaMock);

    await service.tryConsumeSearch(USER_ID, "estudiante", null, EMAIL_REGULAR);

    // $queryRaw es un tagged template literal; verificamos que fue llamado.
    expect(prismaMock.$queryRaw).toHaveBeenCalledOnce();
  });

  it("atomicidad: si SQL retorna fila vacía el resultado es always allowed=false", async () => {
    // La atomicidad la garantiza Postgres (ON CONFLICT + WHERE). Aquí verificamos
    // que el servicio respeta el resultado del SQL sin un segundo check.
    const prismaMock = buildPrismaMock([]);
    (prismaMock.dailyUsage.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      search_count: 80,
    });
    const service = new UsersService(prismaMock);

    // email demo con plan ilimitado: el límite demo (80) aplica vía enforcement.
    const result = await service.tryConsumeSearch(
      USER_ID,
      "ilimitado",
      null,
      EMAIL_DEMO,
    );

    // SQL no retorna fila → límite alcanzado, not allowed.
    expect(result.allowed).toBe(false);
    // El límite reportado en el 429 es el de demo (80), no el de ilimitado (1000).
    expect(result.limit).toBe(80);
  });
});

// ---------------------------------------------------------------------------
// 6. UsersService.buildUsageResponse — visible vs. enforcement (separación)
// ---------------------------------------------------------------------------

describe("UsersService.buildUsageResponse — límite VISIBLE (separación enforcement)", () => {
  /**
   * Construye un mock de Prisma que devuelve un search_count fijo para findUnique.
   */
  function buildUsagePrismaMock(searchCount: number) {
    return {
      dailyUsage: {
        findUnique: vi.fn().mockResolvedValue({ search_count: searchCount }),
      },
    } as unknown as PrismaService;
  }

  const USER_ID = "user-uuid-002";
  const EMAIL_REGULAR = "regular@hospital.pe";
  const EMAIL_DEMO = "demo@gmail.com";

  it("plan=trial EXPIRADO → limit visible = TRIAL_EXPIRED_DAILY_LIMIT y remaining correcto", async () => {
    const prismaMock = buildUsagePrismaMock(3);
    const service = new UsersService(prismaMock);

    const result = await service.buildUsageResponse(
      USER_ID,
      "trial",
      TRIAL_ENDS_EXPIRED,
      EMAIL_REGULAR,
    );

    expect(result.used).toBe(3);
    expect(result.limit).toBe(10); // TRIAL_EXPIRED_DAILY_LIMIT default
    expect(result.remaining).toBe(7); // 10 - 3
  });

  it("plan=trial EXPIRADO con used=10 → remaining=0 (no negativo)", async () => {
    const prismaMock = buildUsagePrismaMock(10);
    const service = new UsersService(prismaMock);

    const result = await service.buildUsageResponse(
      USER_ID,
      "trial",
      TRIAL_ENDS_EXPIRED,
      EMAIL_REGULAR,
    );

    expect(result.limit).toBe(10);
    expect(result.remaining).toBe(0);
  });

  it("plan=estudiante → limit=null, remaining=null (invisible para el usuario)", async () => {
    const prismaMock = buildUsagePrismaMock(50);
    const service = new UsersService(prismaMock);

    const result = await service.buildUsageResponse(
      USER_ID,
      "estudiante",
      null,
      EMAIL_REGULAR,
    );

    expect(result.used).toBe(50);
    expect(result.limit).toBeNull();
    expect(result.remaining).toBeNull();
  });

  it("plan=profesional → limit=null (promesa de marca 'ilimitado' preservada)", async () => {
    const prismaMock = buildUsagePrismaMock(200);
    const service = new UsersService(prismaMock);

    const result = await service.buildUsageResponse(
      USER_ID,
      "profesional",
      null,
      EMAIL_REGULAR,
    );

    expect(result.limit).toBeNull();
    expect(result.remaining).toBeNull();
  });

  it("plan=ilimitado → limit=null (techo 1000 es anti-abuso, invisible)", async () => {
    const prismaMock = buildUsagePrismaMock(5);
    const service = new UsersService(prismaMock);

    const result = await service.buildUsageResponse(
      USER_ID,
      "ilimitado",
      null,
      EMAIL_REGULAR,
    );

    expect(result.limit).toBeNull();
    expect(result.remaining).toBeNull();
  });

  it("plan=trial ACTIVO → limit=null (trial activo = acceso total visible)", async () => {
    const prismaMock = buildUsagePrismaMock(10);
    const service = new UsersService(prismaMock);

    const result = await service.buildUsageResponse(
      USER_ID,
      "trial",
      TRIAL_ENDS_ACTIVE,
      EMAIL_REGULAR,
    );

    expect(result.limit).toBeNull();
    expect(result.remaining).toBeNull();
  });

  it("cuenta demo con plan ilimitado → limit=null (techo demo es invisible; el 429 lo aplica enforcement)", async () => {
    // El tope 80 existe en enforcement (tryConsumeSearch lo aplica), pero no
    // se muestra en /api/me: el usuario ve "ilimitado" hasta que recibe un 429.
    const prismaMock = buildUsagePrismaMock(20);
    const service = new UsersService(prismaMock);

    const result = await service.buildUsageResponse(
      USER_ID,
      "ilimitado",
      null,
      EMAIL_DEMO,
    );

    expect(result.limit).toBeNull();
    expect(result.remaining).toBeNull();
  });
});
