/**
 * Lógica del Interaction Checker (verificador de interacciones) de Edubba.
 *
 * Reutiliza `getMockDrugDetail` (mock-drug-details.ts) como única fuente de datos:
 * la severidad y el detalle clínico de un par se derivan de las `interactions`
 * declaradas en la ficha de cualquiera de los dos fármacos.
 *
 * NO consume la API real. Cuando exista `POST /api/drugs/interactions`, este
 * módulo se reemplaza por el cliente HTTP manteniendo estas firmas.
 *
 * AVISO: datos clínicos ilustrativos, no validados. Herramienta de referencia
 * educativa — no reemplaza el criterio clínico.
 */

import type { InteractionSeverity } from "@medex/types";
import { getMockDrugDetail } from "./mock-drug-details";

/** Detalle clínico de una interacción entre dos fármacos concretos. */
export interface InteractionDetail {
  /** Severidad de la interacción. */
  severity: InteractionSeverity;
  /** Efecto clínico esperado de la combinación. */
  clinical_effect: string;
  /** Recomendación de manejo clínico. */
  management: string;
}

/** Referencia mínima a un fármaco agregado al verificador. */
export interface InteractionDrugRef {
  /** Id del fármaco (coincide con `MOCK_DRUGS`). */
  id: string;
  /** Nombre genérico del fármaco. */
  generic_name: string;
}

/** Un par de fármacos evaluado, con su detalle de interacción. */
export interface EvaluatedPair {
  /** Primer fármaco del par. */
  drugA: InteractionDrugRef;
  /** Segundo fármaco del par. */
  drugB: InteractionDrugRef;
  /** Severidad del par (`"none"` si no hay interacción conocida). */
  severity: InteractionSeverity;
  /** Efecto clínico, o `null` si no hay dato. */
  clinical_effect: string | null;
  /** Manejo clínico, o `null` si no hay dato. */
  management: string | null;
}

/** Resumen agregado del chequeo de interacciones. */
export interface InteractionCheckSummary {
  /** Total de pares con interacción conocida (severidad distinta de `"none"`). */
  total: number;
  /** Pares con severidad `"severe"`. */
  severe: number;
  /** Pares con severidad `"contraindicated"`. */
  contraindicated: number;
}

/** Resultado completo del chequeo: pares evaluados + resumen. */
export interface InteractionCheckResult {
  /** Todos los pares (combinaciones, no repetidas) entre los fármacos dados. */
  pairs: EvaluatedPair[];
  /** Resumen agregado del chequeo. */
  summary: InteractionCheckSummary;
}

/**
 * Busca la interacción entre dos fármacos en las fichas mock.
 *
 * Revisa primero las `interactions` de A buscando `drug_id === idB`; si no la
 * encuentra, revisa las de B buscando A. Devuelve `null` cuando ninguno declara
 * la interacción (= sin interacción conocida, que la UI trata como `"none"`).
 *
 * @param idA id del primer fármaco
 * @param idB id del segundo fármaco
 * @returns el detalle de la interacción, o `null` si no hay dato
 */
export function getInteractionBetween(
  idA: string,
  idB: string,
): InteractionDetail | null {
  const detailA = getMockDrugDetail(idA);
  const fromA = detailA?.interactions.find((i) => i.drug_id === idB);
  if (fromA) {
    return {
      severity: fromA.severity,
      clinical_effect: fromA.clinical_effect,
      management: fromA.management,
    };
  }

  const detailB = getMockDrugDetail(idB);
  const fromB = detailB?.interactions.find((i) => i.drug_id === idA);
  if (fromB) {
    return {
      severity: fromB.severity,
      clinical_effect: fromB.clinical_effect,
      management: fromB.management,
    };
  }

  return null;
}

/**
 * Evalúa todas las combinaciones (pares no repetidos) entre los fármacos dados.
 *
 * Cada par sin interacción conocida recibe severidad `"none"` y detalle `null`.
 * El resumen sólo cuenta los pares con interacción real (severidad ≠ `"none"`).
 *
 * @param drugs lista de fármacos agregados al verificador
 * @returns los pares evaluados y el resumen agregado
 */
export function checkInteractions(
  drugs: InteractionDrugRef[],
): InteractionCheckResult {
  const pairs: EvaluatedPair[] = [];
  let severe = 0;
  let contraindicated = 0;

  for (let i = 0; i < drugs.length; i += 1) {
    for (let j = i + 1; j < drugs.length; j += 1) {
      const drugA = drugs[i];
      const drugB = drugs[j];
      // `noUncheckedIndexedAccess`: i y j son índices válidos por los límites
      // del bucle, pero comprobamos explícitamente para satisfacer al compilador.
      if (!drugA || !drugB) {
        continue;
      }

      const detail = getInteractionBetween(drugA.id, drugB.id);
      const severity: InteractionSeverity = detail?.severity ?? "none";

      if (severity === "severe") {
        severe += 1;
      } else if (severity === "contraindicated") {
        contraindicated += 1;
      }

      pairs.push({
        drugA: { id: drugA.id, generic_name: drugA.generic_name },
        drugB: { id: drugB.id, generic_name: drugB.generic_name },
        severity,
        clinical_effect: detail?.clinical_effect ?? null,
        management: detail?.management ?? null,
      });
    }
  }

  const total = pairs.filter((p) => p.severity !== "none").length;

  return {
    pairs,
    summary: { total, severe, contraindicated },
  };
}
