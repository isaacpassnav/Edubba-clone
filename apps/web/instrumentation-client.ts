import * as Sentry from "@sentry/nextjs";

/**
 * Inicialización del SDK de Sentry en el cliente (browser).
 *
 * Reglas PII-safe para una app médica:
 * - `sendDefaultPii: false`   → no envía cookies, Authorization headers ni IP de usuario.
 * - Sin `replayIntegration`   → PROHIBIDO el session replay; grabaría pantallas con datos clínicos.
 * - Sin `replaysSessionSampleRate` / `replaysOnErrorSampleRate` → no hay replay en absoluto.
 * - DSN opcional: si la variable está vacía, Sentry opera en modo no-op (no envía nada).
 *
 * Nota: `captureRouterTransitionStart` / `onRouterTransitionStart` es un hook exclusivo
 * de Next.js 15; este proyecto usa Next.js 14, por lo que no se exporta aquí.
 *
 * @see https://docs.sentry.io/platforms/javascript/guides/nextjs/
 */
Sentry.init({
  // Si la variable está vacía o ausente, el SDK opera en modo no-op (silencioso).
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,

  // PII-SAFE: nunca enviar cookies, IP ni cabeceras de autorización.
  sendDefaultPii: false,

  // Trazas de performance: 100 % en desarrollo para depuración, 10 % en producción.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});
