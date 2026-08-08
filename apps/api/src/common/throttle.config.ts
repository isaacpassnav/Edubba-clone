/**
 * Configuración compartida de throttle para endpoints sensibles.
 *
 * Exporta el objeto de opciones para el decorador @Throttle de los endpoints
 * que exponen datos farmacológicos (drugs/search, interactions, psychotropics,
 * drugs/:id, diagnoses/search, diagnoses/:id).
 *
 * DISEÑO:
 *   Los límites son funciones lazy que llaman a loadApiEnv() la primera vez
 *   que se procesa una petición. En ese momento bootstrap() ya ha ejecutado
 *   loadDotEnv(), por lo que process.env tiene todos los valores.
 *   El resultado se cachea en un singleton de módulo: loadApiEnv() (zod.parse)
 *   se invoca una sola vez por proceso, no en cada request.
 *
 *   Las funciones `() => number` son compatibles con `Resolvable<number>` =
 *   `number | ((context: ExecutionContext) => number | Promise<number>)` porque
 *   en TypeScript una función con menos parámetros es subtype de una con más
 *   (el argumento `context` se ignora silenciosamente en runtime).
 *
 * USO:
 *   import { SENSITIVE_THROTTLE } from "../common/throttle.config";
 *
 *   @Throttle(SENSITIVE_THROTTLE)
 *   async search(...) { ... }
 */

import { loadApiEnv } from "../env";

/**
 * Límites de throttle cargados del entorno.
 * Singleton lazy: se inicializa la primera vez que un request llega al endpoint.
 */
let cachedLimits: {
  readonly burst: number;
  readonly minute: number;
  readonly hour: number;
} | null = null;

/**
 * Retorna los límites de throttle para endpoints sensibles (lazy singleton).
 *
 * @returns límites burst, minute y hour del entorno validado
 */
function getSensitiveLimits(): {
  readonly burst: number;
  readonly minute: number;
  readonly hour: number;
} {
  if (cachedLimits === null) {
    const env = loadApiEnv();
    cachedLimits = {
      burst: env.THROTTLE_BURST_LIMIT,
      minute: env.THROTTLE_MINUTE_LIMIT,
      hour: env.THROTTLE_HOUR_LIMIT,
    };
  }
  return cachedLimits;
}

/**
 * Opciones de @Throttle para endpoints sensibles (búsqueda, interacciones, diagnósticos).
 *
 * Las tres ventanas nombradas corresponden a los throttlers definidos en ThrottlerModule:
 *   - burst:  THROTTLE_BURST_LIMIT  req/s  (default 6)
 *   - minute: THROTTLE_MINUTE_LIMIT req/min (default 40)
 *   - hour:   THROTTLE_HOUR_LIMIT   req/hr  (default 600)
 *
 * Cada `limit` es una función lazy que carga el entorno una sola vez.
 * Se usa como: @Throttle(SENSITIVE_THROTTLE)
 */
export const SENSITIVE_THROTTLE: Record<string, { limit: () => number }> = {
  burst: { limit: () => getSensitiveLimits().burst },
  minute: { limit: () => getSensitiveLimits().minute },
  hour: { limit: () => getSensitiveLimits().hour },
};
