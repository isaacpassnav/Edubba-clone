/**
 * Motor de scoring de escalas clínicas de Edubba.
 *
 * Calcula el puntaje total de una escala a partir de las respuestas del usuario
 * y devuelve la banda de interpretación correspondiente.
 *
 * PRIVACIDAD: esta función es puramente funcional (sin efectos secundarios).
 * NO persiste respuestas ni resultados. Todo se calcula en cliente bajo demanda.
 */

import type { ClinicalScale, ScaleBand } from "./types";

/**
 * Resultado del scoring de una escala.
 */
export interface ScoreResult {
  /** Puntaje total calculado. */
  total: number;
  /** Banda de interpretación correspondiente al total, o `null` si no hay banda definida. */
  band: ScaleBand | null;
  /** `true` cuando el usuario respondió todos los ítems requeridos de la escala. */
  complete: boolean;
}

/**
 * Calcula el puntaje total de una escala clínica y determina la banda de
 * interpretación.
 *
 * El scoring es aditivo: suma los valores de las respuestas de cada ítem.
 * Un ítem sin respuesta (no presente en `answers`) hace que `complete` sea `false`.
 *
 * La banda se determina buscando la primera banda cuyo rango [min, max] (ambos
 * inclusivos) contiene el puntaje total. Las bandas deben cubrir el rango completo
 * sin solapamientos para garantizar un resultado único.
 *
 * @param scale la escala clínica con sus ítems y bandas
 * @param answers mapa de id de ítem → valor de respuesta seleccionado
 * @returns objeto con total, banda y estado de completitud
 */
export function scoreScale(
  scale: ClinicalScale,
  answers: Record<string, number>,
): ScoreResult {
  let total = 0;
  let complete = true;

  // Suma de puntajes ítem por ítem, detectando ítems sin responder.
  for (const item of scale.items) {
    const value = answers[item.id];
    if (value === undefined) {
      complete = false;
      // Continúa para calcular el subtotal disponible (útil para feedback progresivo).
    } else {
      total += value;
    }
  }

  // Búsqueda de la banda por rango inclusivo.
  const band =
    scale.bands.find((b) => total >= b.min && total <= b.max) ?? null;

  return { total, band, complete };
}
