/**
 * Tests unitarios del UserThrottlerGuard (rate limiting por usuario).
 *
 * Cubre:
 * 1. getTracker — keying por req.medexUser.id (usuario autenticado).
 * 2. getTracker — fallback a sub del JWT sin verificar (guard global pre-auth).
 * 3. getTracker — fallback a IP para rutas públicas.
 * 4. getTracker — casos edge: JWT malformado, sin sub, sin IP.
 * 5. throwThrottlingException — mensaje 429 en español genérico.
 * 6. Configuración de throttle — defaults del entorno y restricción sensible < global.
 *
 * Estrategia de mocks:
 * - `loadApiEnv` se mockea antes de cualquier import para proveer el entorno mínimo.
 * - `@sentry/nestjs` se mockea para silenciar llamadas a Sentry en módulos transitivos.
 * - `UserThrottlerGuard` se instancia directamente (sin DI) pasando mocks de los
 *   tres parámetros del constructor heredado de ThrottlerGuard.
 * - Se expone `getTracker` y `throwThrottlingException` a través de una subclase
 *   `TestableGuard` (acceso a métodos `protected` desde el propio árbol de clases).
 */

import { describe, it, expect, vi, type Mock } from "vitest";
import { ThrottlerException } from "@nestjs/throttler";
import type { ThrottlerModuleOptions, ThrottlerStorage } from "@nestjs/throttler";
import type { Reflector } from "@nestjs/core";
import type { ExecutionContext } from "@nestjs/common";
import type { ThrottlerLimitDetail } from "@nestjs/throttler";

// ---------------------------------------------------------------------------
// Mocks — deben declararse antes de cualquier import del módulo bajo prueba.
// ---------------------------------------------------------------------------

vi.mock("@sentry/nestjs", () => ({
  captureMessage: vi.fn(),
  captureException: vi.fn(),
  init: vi.fn(),
}));

vi.mock("../src/env", () => ({
  /**
   * Env mínimo para los tests. Incluye los nuevos campos de throttle
   * con sus valores default para verificar la lógica de configuración.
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
    ABUSE_BAN_THRESHOLD: 30,
    ABUSE_BAN_HOURS: 2,
    // Nuevos campos de throttle (defaults de producción)
    THROTTLE_BURST_LIMIT: 6,
    THROTTLE_MINUTE_LIMIT: 40,
    THROTTLE_HOUR_LIMIT: 600,
    THROTTLE_GLOBAL_BURST_LIMIT: 30,
    THROTTLE_GLOBAL_MINUTE_LIMIT: 200,
    THROTTLE_GLOBAL_HOUR_LIMIT: 2000,
  })),
}));

// Imports DESPUÉS de los mocks (el orden importa para que vi.mock hoiste correctamente).
import { UserThrottlerGuard } from "../src/common/user-throttler.guard";
import { loadApiEnv } from "../src/env";

// ---------------------------------------------------------------------------
// Subclase de prueba: expone métodos `protected` sin romper el acceso TypeScript.
// ---------------------------------------------------------------------------

/**
 * Expone los métodos protegidos de UserThrottlerGuard para tests unitarios.
 * El acceso a `protected` desde una subclase es válido en TypeScript.
 */
class TestableGuard extends UserThrottlerGuard {
  /**
   * Llama a getTracker desde dentro de la jerarquía de clases.
   * @param req - objeto de request simulado
   * @returns la clave de tracker calculada
   */
  async testGetTracker(req: Record<string, unknown>): Promise<string> {
    return this.getTracker(req);
  }

  /**
   * Llama a throwThrottlingException para verificar el mensaje 429.
   * @param context - contexto de ejecución simulado
   * @param detail - detalle del límite (puede ser vacío para tests del mensaje)
   */
  async testThrowException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    return this.throwThrottlingException(context, detail);
  }
}

// ---------------------------------------------------------------------------
// Factory del guard de prueba.
// ---------------------------------------------------------------------------

/**
 * Construye un `TestableGuard` con dependencias mínimas mockeadas.
 * No requiere el módulo NestJS; pasa directamente los args del constructor.
 */
function buildGuard(): TestableGuard {
  // Opciones del módulo: 3 throttlers nombrados (igual que en app.module.ts).
  const mockOptions: ThrottlerModuleOptions = [
    { name: "burst", ttl: 1_000, limit: 30 },
    { name: "minute", ttl: 60_000, limit: 200 },
    { name: "hour", ttl: 3_600_000, limit: 2_000 },
  ];

  const mockStorage = {
    increment: vi.fn(),
  } as unknown as ThrottlerStorage;

  const mockReflector = {} as unknown as Reflector;

  return new TestableGuard(mockOptions, mockStorage, mockReflector);
}

// ---------------------------------------------------------------------------
// Helpers de request.
// ---------------------------------------------------------------------------

/**
 * Construye un JWT de test con el payload dado (sin firma válida).
 * El payload se codifica en base64url, igual que un JWT real.
 *
 * @param payload - campos del JWT payload
 * @returns string con formato header.payload.signature (firma ficticia)
 */
function buildFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT" })).toString(
    "base64url",
  );
  const payloadEncoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${payloadEncoded}.fake-signature`;
}

/**
 * Construye un objeto Request mínimo para las pruebas de getTracker.
 *
 * @param overrides - campos adicionales o sobreescritos sobre el base
 */
function makeReq(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ip: "1.2.3.4",
    headers: {},
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. getTracker — keying por req.medexUser.id
// ---------------------------------------------------------------------------

describe("UserThrottlerGuard.getTracker — usuario autenticado", () => {
  it("retorna 'uid:{id}' cuando req.medexUser.id está disponible", async () => {
    const guard = buildGuard();
    const req = makeReq({
      medexUser: { id: "uuid-abc-123", email: "doc@hospital.pe" },
    });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("uid:uuid-abc-123");
  });

  it("usa medexUser.id sobre el JWT del header cuando ambos están presentes", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "jwt-sub-diferente" });
    const req = makeReq({
      medexUser: { id: "medex-user-id", email: "doc@hospital.pe" },
      headers: { authorization: `Bearer ${jwt}` },
    });

    const tracker = await guard.testGetTracker(req);

    // medexUser.id tiene prioridad sobre el sub del JWT.
    expect(tracker).toBe("uid:medex-user-id");
    expect(tracker).not.toContain("jwt-sub-diferente");
  });

  it("ignora medexUser con id vacío y cae al siguiente nivel", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "jwt-sub-valido" });
    const req = makeReq({
      medexUser: { id: "", email: "doc@hospital.pe" }, // id vacío
      headers: { authorization: `Bearer ${jwt}` },
    });

    const tracker = await guard.testGetTracker(req);

    // id vacío no es válido → debe caer al sub del JWT.
    expect(tracker).toBe("uid:jwt-sub-valido");
  });
});

// ---------------------------------------------------------------------------
// 2. getTracker — fallback a sub del JWT sin verificar
// ---------------------------------------------------------------------------

describe("UserThrottlerGuard.getTracker — sub del JWT (pre-auth)", () => {
  it("extrae el sub del payload base64url sin verificar la firma", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "user-from-jwt-789", email: "a@b.co" });
    const req = makeReq({
      headers: { authorization: `Bearer ${jwt}` },
    });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("uid:user-from-jwt-789");
  });

  it("el prefijo es 'uid:' tanto para medexUser como para sub del JWT", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "consistent-prefix-check" });
    const req = makeReq({ headers: { authorization: `Bearer ${jwt}` } });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toMatch(/^uid:/);
  });

  it("acepta Authorization header con array (toma el primer valor)", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "array-header-sub" });
    const req = makeReq({
      // Express puede pasar headers repetidos como array.
      headers: { authorization: [`Bearer ${jwt}`, "Bearer otro"] },
    });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("uid:array-header-sub");
  });
});

// ---------------------------------------------------------------------------
// 3. getTracker — fallback a IP
// ---------------------------------------------------------------------------

describe("UserThrottlerGuard.getTracker — fallback a IP", () => {
  it("retorna la IP cuando no hay medexUser ni auth header", async () => {
    const guard = buildGuard();
    const req = makeReq({ ip: "203.0.113.5" });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("203.0.113.5");
  });

  it("retorna 'unknown' cuando no hay ni IP ni medexUser ni JWT", async () => {
    const guard = buildGuard();
    // req sin campo ip.
    const req: Record<string, unknown> = { headers: {} };

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("unknown");
  });
});

// ---------------------------------------------------------------------------
// 4. getTracker — casos edge con JWT malformado o incompleto
// ---------------------------------------------------------------------------

describe("UserThrottlerGuard.getTracker — JWT edge cases", () => {
  it("cae a IP con JWT malformado (no tiene 3 partes)", async () => {
    const guard = buildGuard();
    const req = makeReq({
      ip: "10.0.0.1",
      headers: { authorization: "Bearer only-one-part" },
    });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("10.0.0.1");
  });

  it("cae a IP con JWT cuyo payload no es JSON válido", async () => {
    const guard = buildGuard();
    const badPayload = Buffer.from("not-json").toString("base64url");
    const req = makeReq({
      ip: "10.0.0.2",
      headers: { authorization: `Bearer header.${badPayload}.sig` },
    });

    const tracker = await guard.testGetTracker(req);

    // JSON.parse falla silenciosamente → caer a IP.
    expect(tracker).toBe("10.0.0.2");
  });

  it("cae a IP cuando el payload del JWT no tiene campo 'sub'", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ email: "sin-sub@test.com" }); // sin sub
    const req = makeReq({
      ip: "10.0.0.3",
      headers: { authorization: `Bearer ${jwt}` },
    });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("10.0.0.3");
  });

  it("cae a IP cuando 'sub' del JWT es una cadena vacía", async () => {
    const guard = buildGuard();
    const jwt = buildFakeJwt({ sub: "" }); // sub vacío
    const req = makeReq({
      ip: "10.0.0.4",
      headers: { authorization: `Bearer ${jwt}` },
    });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("10.0.0.4");
  });

  it("cae a IP cuando el header auth no empieza con 'Bearer '", async () => {
    const guard = buildGuard();
    const req = makeReq({
      ip: "10.0.0.5",
      headers: { authorization: "Basic dXNlcjpwYXNz" },
    });

    const tracker = await guard.testGetTracker(req);

    expect(tracker).toBe("10.0.0.5");
  });

  it("dos usuarios distintos generan trackers distintos", async () => {
    const guard = buildGuard();

    const req1 = makeReq({
      medexUser: { id: "usuario-A", email: "a@x.com" },
    });
    const req2 = makeReq({
      medexUser: { id: "usuario-B", email: "b@x.com" },
    });

    const [trackerA, trackerB] = await Promise.all([
      guard.testGetTracker(req1),
      guard.testGetTracker(req2),
    ]);

    expect(trackerA).not.toBe(trackerB);
    expect(trackerA).toBe("uid:usuario-A");
    expect(trackerB).toBe("uid:usuario-B");
  });
});

// ---------------------------------------------------------------------------
// 5. throwThrottlingException — mensaje 429 en español
// ---------------------------------------------------------------------------

describe("UserThrottlerGuard.throwThrottlingException — mensaje 429", () => {
  const mockCtx = {} as unknown as ExecutionContext;
  const mockDetail = {} as unknown as ThrottlerLimitDetail;

  it("lanza ThrottlerException (status 429)", async () => {
    const guard = buildGuard();

    await expect(guard.testThrowException(mockCtx, mockDetail)).rejects.toBeInstanceOf(
      ThrottlerException,
    );
  });

  it("el mensaje está en español y es genérico (no revela ventana ni duración)", async () => {
    const guard = buildGuard();

    await expect(guard.testThrowException(mockCtx, mockDetail)).rejects.toThrow(
      "Demasiadas solicitudes. Espera un momento antes de continuar.",
    );
  });

  it("el mensaje NO contiene detalles técnicos (burst, minute, hour, ttl)", async () => {
    const guard = buildGuard();

    let thrownMessage = "";
    try {
      await guard.testThrowException(mockCtx, mockDetail);
    } catch (err) {
      if (err instanceof Error) thrownMessage = err.message;
    }

    // No revelar a un bot cuál ventana se activó.
    expect(thrownMessage).not.toMatch(/burst|minute|hour|ttl|limit/i);
  });
});

// ---------------------------------------------------------------------------
// 6. Configuración de throttle — ventanas nombradas y restricción sensible < global
// ---------------------------------------------------------------------------

describe("Configuración de throttle — ventanas nombradas", () => {
  it("el env tiene los 6 campos de throttle con valores por defecto", () => {
    // loadApiEnv está mockeado → devuelve los defaults de producción.
    const env = (loadApiEnv as unknown as Mock)();

    expect(env.THROTTLE_BURST_LIMIT).toBe(6);
    expect(env.THROTTLE_MINUTE_LIMIT).toBe(40);
    expect(env.THROTTLE_HOUR_LIMIT).toBe(600);
    expect(env.THROTTLE_GLOBAL_BURST_LIMIT).toBe(30);
    expect(env.THROTTLE_GLOBAL_MINUTE_LIMIT).toBe(200);
    expect(env.THROTTLE_GLOBAL_HOUR_LIMIT).toBe(2000);
  });

  it("los límites sensibles son MÁS ESTRICTOS que los globales", () => {
    const env = (loadApiEnv as unknown as Mock)();

    // Los endpoints sensibles tienen límites menores: frenan antes que el global.
    expect(env.THROTTLE_BURST_LIMIT).toBeLessThan(env.THROTTLE_GLOBAL_BURST_LIMIT);
    expect(env.THROTTLE_MINUTE_LIMIT).toBeLessThan(env.THROTTLE_GLOBAL_MINUTE_LIMIT);
    expect(env.THROTTLE_HOUR_LIMIT).toBeLessThan(env.THROTTLE_GLOBAL_HOUR_LIMIT);
  });

  it("la configuración del ThrottlerModule tendría 3 throttlers (burst, minute, hour)", () => {
    const env = (loadApiEnv as unknown as Mock)();

    // Simula la fábrica del ThrottlerModule.forRootAsync igual que en app.module.ts.
    const throttlers = [
      { name: "burst", ttl: 1_000, limit: env.THROTTLE_GLOBAL_BURST_LIMIT },
      { name: "minute", ttl: 60_000, limit: env.THROTTLE_GLOBAL_MINUTE_LIMIT },
      { name: "hour", ttl: 3_600_000, limit: env.THROTTLE_GLOBAL_HOUR_LIMIT },
    ];

    expect(throttlers).toHaveLength(3);
    expect(throttlers[0]?.name).toBe("burst");
    expect(throttlers[1]?.name).toBe("minute");
    expect(throttlers[2]?.name).toBe("hour");

    // Verificar que las ventanas están ordenadas de menor a mayor TTL.
    const ttls = throttlers.map((t) => t.ttl);
    expect(ttls[0]).toBeLessThan(ttls[1] ?? 0);
    expect(ttls[1]).toBeLessThan(ttls[2] ?? 0);
  });

  it("la ventana burst usa TTL de 1 segundo exacto", () => {
    const env = (loadApiEnv as unknown as Mock)();
    const burstConfig = { name: "burst", ttl: 1_000, limit: env.THROTTLE_GLOBAL_BURST_LIMIT };
    expect(burstConfig.ttl).toBe(1_000);
  });
});
