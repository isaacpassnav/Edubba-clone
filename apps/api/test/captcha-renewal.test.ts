/**
 * Tests del "CAPTCHA step-up" (renovación de cuota con Cloudflare Turnstile).
 *
 * Cubre:
 * 1. `verifyTurnstileToken` — verificación server-side contra siteverify (fetch mockeado).
 * 2. `UsersService.verifyCaptchaAndRenew` — flujo de renovación por CUENTA:
 *    renewed / captcha_failed / cap_reached / not_needed.
 *
 * Estrategia de mocks:
 * - `loadApiEnv` se mockea con TURNSTILE_SECRET_KEY presente (step-up configurado).
 * - `global.fetch` se stubbea para controlar el veredicto de Cloudflare.
 * - `PrismaService.$queryRaw` y `dailyUsage.findUnique` se mockean con `vi.fn()`.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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
    CULQI_PLAN_ID_ESTUDIANTE_MONTHLY: "pln",
    CULQI_PLAN_ID_ESTUDIANTE_ANNUAL: "pln",
    CULQI_PLAN_ID_PROFESIONAL_MONTHLY: "pln",
    CULQI_PLAN_ID_PROFESIONAL_ANNUAL: "pln",
    CULQI_PLAN_ID_ILIMITADO_MONTHLY: "pln",
    CULQI_PLAN_ID_ILIMITADO_ANNUAL: "pln",
    ABUSE_BAN_THRESHOLD: 30,
    ABUSE_BAN_HOURS: 2,
    // CAPTCHA step-up configurado.
    TURNSTILE_SECRET_KEY: "0x_secret_test",
    TURNSTILE_VERIFY_URL:
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    CAPTCHA_RENEWAL_MAX: 5,
    // Trust proxy en false → defensa por IP desarmada → ruta por cuenta.
    TRUST_PROXY: "false",
  })),
}));

import { verifyTurnstileToken } from "../src/common/turnstile.util";
import { UsersService } from "../src/users/users.service";
import type { PrismaService } from "../src/prisma/prisma.service";

const USER_ID = "user-uuid-cap";
const EMAIL_REGULAR = "user@hospital.pe";

/** Stubbea global.fetch para devolver un veredicto de siteverify controlado. */
function stubFetch(payload: { success: boolean; errorCodes?: string[] }): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: payload.success,
        "error-codes": payload.errorCodes ?? [],
      }),
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 1. verifyTurnstileToken
// ---------------------------------------------------------------------------

describe("verifyTurnstileToken", () => {
  const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

  it("token vacío → success=false sin llamar a la red", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const result = await verifyTurnstileToken("secret", "", VERIFY_URL);
    expect(result.success).toBe(false);
    expect(result.errorCodes).toContain("missing-input-response");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Cloudflare confirma el token → success=true", async () => {
    stubFetch({ success: true });
    const result = await verifyTurnstileToken("secret", "tok", VERIFY_URL, "1.2.3.4");
    expect(result.success).toBe(true);
    expect(result.errorCodes).toEqual([]);
  });

  it("Cloudflare rechaza el token → success=false con errorCodes", async () => {
    stubFetch({ success: false, errorCodes: ["invalid-input-response"] });
    const result = await verifyTurnstileToken("secret", "tok", VERIFY_URL);
    expect(result.success).toBe(false);
    expect(result.errorCodes).toContain("invalid-input-response");
  });

  it("error de red (fetch lanza) → success=false (no propaga la excepción)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network down")),
    );
    const result = await verifyTurnstileToken("secret", "tok", VERIFY_URL);
    expect(result.success).toBe(false);
    expect(result.errorCodes).toContain("network-error");
  });

  it("respuesta HTTP no-OK → success=false", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }),
    );
    const result = await verifyTurnstileToken("secret", "tok", VERIFY_URL);
    expect(result.success).toBe(false);
    expect(result.errorCodes[0]).toContain("http-500");
  });
});

// ---------------------------------------------------------------------------
// 2. UsersService.verifyCaptchaAndRenew — ruta por cuenta
// ---------------------------------------------------------------------------

describe("UsersService.verifyCaptchaAndRenew", () => {
  /** Mock de Prisma para la renovación por cuenta. */
  function buildPrismaMock(opts: {
    updateRows: { search_count: number; captcha_renewals: number }[];
    findRow?: { search_count: number; captcha_renewals: number } | null;
  }) {
    return {
      $queryRaw: vi.fn().mockResolvedValue(opts.updateRows),
      dailyUsage: {
        findUnique: vi.fn().mockResolvedValue(opts.findRow ?? null),
      },
    } as unknown as PrismaService;
  }

  it("CAPTCHA válido + bajo el tope → status=renewed y techo sube un bloque", async () => {
    stubFetch({ success: true });
    // UPDATE devuelve la fila renovada (captcha_renewals=1).
    const prismaMock = buildPrismaMock({
      updateRows: [{ search_count: 150, captcha_renewals: 1 }],
    });
    const service = new UsersService(prismaMock);

    const result = await service.verifyCaptchaAndRenew(
      USER_ID,
      "estudiante",
      null,
      EMAIL_REGULAR,
      "valid-token",
    );

    expect(result.status).toBe("renewed");
    expect(result.renewals).toBe(1);
    // Base estudiante 150 × (1 + 1) = 300.
    expect(result.limit).toBe(300);
    expect(result.renewalsMax).toBe(5);
  });

  it("CAPTCHA inválido → status=captcha_failed, sin renovar", async () => {
    stubFetch({ success: false, errorCodes: ["invalid-input-response"] });
    const prismaMock = buildPrismaMock({
      updateRows: [],
      findRow: { search_count: 150, captcha_renewals: 0 },
    });
    const service = new UsersService(prismaMock);

    const result = await service.verifyCaptchaAndRenew(
      USER_ID,
      "estudiante",
      null,
      EMAIL_REGULAR,
      "bad-token",
    );

    expect(result.status).toBe("captcha_failed");
    // No se ejecutó el UPDATE de renovación.
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it("tope de renovaciones alcanzado → status=cap_reached", async () => {
    stubFetch({ success: true });
    // UPDATE no afecta filas (WHERE captcha_renewals < max falla); findUnique muestra el tope.
    const prismaMock = buildPrismaMock({
      updateRows: [],
      findRow: { search_count: 480, captcha_renewals: 5 },
    });
    const service = new UsersService(prismaMock);

    const result = await service.verifyCaptchaAndRenew(
      USER_ID,
      "estudiante",
      null,
      EMAIL_REGULAR,
      "valid-token",
    );

    expect(result.status).toBe("cap_reached");
    expect(result.renewals).toBe(5);
  });

  it("sin fila de uso hoy → status=not_needed (nada que renovar)", async () => {
    stubFetch({ success: true });
    const prismaMock = buildPrismaMock({ updateRows: [], findRow: null });
    const service = new UsersService(prismaMock);

    const result = await service.verifyCaptchaAndRenew(
      USER_ID,
      "estudiante",
      null,
      EMAIL_REGULAR,
      "valid-token",
    );

    expect(result.status).toBe("not_needed");
    expect(result.renewals).toBe(0);
  });
});
