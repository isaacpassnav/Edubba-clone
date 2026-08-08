import * as Sentry from "@sentry/nextjs";

/**
 * Hook de instrumentación de Next.js (estable desde 14.2).
 *
 * `register` se llama UNA sola vez al arrancar el servidor.  Importa el config
 * de Sentry correspondiente al runtime activo:
 * - "nodejs" → SSR, Route Handlers, Server Actions (sentry.server.config.ts).
 * - "edge"   → Middleware y Edge Route Handlers (sentry.edge.config.ts).
 *
 * Los imports dinámicos evitan que código Node.js se incluya en el bundle Edge
 * y viceversa.
 *
 * @see https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

/**
 * Hook que captura errores de request en el servidor y los envía a Sentry.
 * Compatible con Next.js 14.2+.
 */
export const onRequestError = Sentry.captureRequestError;
