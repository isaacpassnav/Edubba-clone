import * as Sentry from "@sentry/nextjs";

/**
 * Inicialización de Sentry para el runtime Node.js (server-side rendering, Route Handlers,
 * Server Actions). Se importa dinámicamente desde `instrumentation.ts` solo cuando
 * `NEXT_RUNTIME === "nodejs"`.
 *
 * Reglas PII-safe:
 * - `sendDefaultPii: false`     → no adjunta cookies, IP ni headers de autorización.
 * - `includeLocalVariables` NO habilitado → evita capturar variables locales que puedan
 *   contener datos clínicos, credenciales o información de pacientes en stack traces.
 * - DSN opcional: si `SENTRY_DSN` está vacío, el SDK opera en modo no-op.
 *
 * @see https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/#configure-server-side-sdk
 */
Sentry.init({
  dsn: process.env.SENTRY_DSN,

  // PII-SAFE: sin cookies, IP ni Authorization headers.
  sendDefaultPii: false,

  // Trazas de performance: 100 % en desarrollo, 10 % en producción.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});
