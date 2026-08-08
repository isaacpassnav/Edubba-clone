import * as Sentry from "@sentry/nextjs";

/**
 * Inicialización de Sentry para el runtime Edge (Middleware, Edge Route Handlers).
 * Se importa dinámicamente desde `instrumentation.ts` solo cuando
 * `NEXT_RUNTIME === "edge"`.
 *
 * El runtime Edge tiene un subconjunto reducido de las APIs de Node.js; la configuración
 * aquí es intencionalmente mínima para evitar incompatibilidades.
 *
 * Reglas PII-safe:
 * - `sendDefaultPii: false` → no envía cookies, IP ni cabeceras de autenticación.
 * - DSN opcional: si `SENTRY_DSN` está vacío, el SDK opera en modo no-op.
 *
 * @see https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/#configure-edge-side-sdk
 */
Sentry.init({
  dsn: process.env.SENTRY_DSN,

  // PII-SAFE: sin cookies, IP ni Authorization headers.
  sendDefaultPii: false,

  // Trazas de performance: 100 % en desarrollo, 10 % en producción.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});
