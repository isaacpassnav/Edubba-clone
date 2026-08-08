/**
 * Inicialización de Sentry — DEBE importarse como LA PRIMERA línea de main.ts.
 *
 * EXCEPCIÓN A LA REGLA DE PROCESS.ENV:
 *   Este archivo lee process.env directamente (sin pasar por loadApiEnv) porque
 *   debe ejecutarse ANTES de cualquier otro import — incluyendo el .env loader del
 *   bootstrap. En producción (Koyeb), las vars del entorno están en process.env
 *   desde el inicio. En local, si SENTRY_DSN no está en el entorno del sistema
 *   (solo en .env), el SDK simplemente se desactiva (no-op), que es el
 *   comportamiento deseado para desarrollo.
 *
 * NOTA SDK v10: se usa `dataCollection` (API estable en v10.62.0) en lugar de
 *   `sendDefaultPii` (deprecado en v10, será eliminado en v11). El efecto es
 *   equivalente: sin userInfo ni bodies HTTP → PII-safe por defecto.
 */

import * as Sentry from "@sentry/nestjs";

Sentry.init({
  dsn: process.env["SENTRY_DSN"],
  environment: process.env["SENTRY_ENVIRONMENT"] ?? "production",
  release: process.env["SENTRY_RELEASE"],

  // PII-SAFE (app médica): NO recolectar datos de usuario ni bodies HTTP.
  // Un body HTTP puede contener términos clínicos, IDs de paciente o
  // fragmentos de datos médicos ingresados por el profesional en un formulario.
  // userInfo: false — no adjuntar automáticamente user.id/email a los eventos.
  // httpBodies: [] — no capturar ningún body (incomingRequest, outgoingRequest…).
  dataCollection: {
    userInfo: false,
    httpBodies: [],
  },

  // Muestra 1 de cada 10 transacciones en Performance Monitoring.
  // Valor bajo: la app médica prioriza privacidad sobre telemetría de rendimiento.
  tracesSampleRate: 0.1,
});
