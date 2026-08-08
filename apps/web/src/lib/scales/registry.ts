/**
 * Registro central de escalas clínicas de Edubba.
 *
 * Punto único de acceso a todas las escalas disponibles. Las páginas y
 * componentes deben obtener escalas a través de `getScale` o `SCALES`
 * en lugar de importar los módulos individuales directamente, para facilitar
 * la adición de nuevas escalas sin modificar los consumidores.
 */

import type { ClinicalScale } from "./types";
import { PHQ9 } from "./phq9";
import { GAD7 } from "./gad7";
import { NORTON } from "./norton";
import { AUDIT_C } from "./audit-c";
import { GDS5 } from "./gds5";
import { AUDIT } from "./audit";
import { MORSE } from "./morse";
import { BARTHEL } from "./barthel";
import { HAM_A } from "./ham-a";
import { GLASGOW } from "./glasgow";
import { GLASGOW_PUPILAR } from "./glasgow-pupilar";

/**
 * Lista de todas las escalas clínicas registradas.
 * El orden determina la presentación en la UI de listado.
 * PHQ-9 y GAD-7 son transversales (3 profesiones); las demás son
 * específicas por profesión: enfermería (Norton, Morse, Barthel),
 * médicos (AUDIT-C, AUDIT) y salud mental (GDS-5, HAM-A).
 */
export const SCALES: ClinicalScale[] = [
  PHQ9,
  GAD7,
  GLASGOW,
  GLASGOW_PUPILAR,
  NORTON,
  AUDIT_C,
  GDS5,
  AUDIT,
  MORSE,
  BARTHEL,
  HAM_A,
];

/**
 * Busca una escala por su identificador único.
 *
 * @param id identificador de la escala (ej. "phq9", "gad7")
 * @returns la `ClinicalScale` correspondiente, o `undefined` si no existe
 */
export function getScale(id: string): ClinicalScale | undefined {
  return SCALES.find((scale) => scale.id === id);
}
