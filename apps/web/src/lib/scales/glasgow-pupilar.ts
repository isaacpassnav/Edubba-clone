/**
 * Escala de Coma de Glasgow con respuesta pupilar (GCS-P).
 *
 * Variante de la GCS que incorpora la reactividad pupilar: a los tres componentes
 * (ocular 1–4, verbal 1–5, motora 1–6) se añade un cuarto ítem que RESTA puntos
 * según la reactividad pupilar (PRS): 0 (ambas reactivas), −1 (una no reactiva),
 * −2 (ambas no reactivas). Total = GCS − PRS, rango resultante 1–15.
 *
 * Dominio público (GCS-P: Brennan, Murray & Teasdale, 2018). Fórmula GCS-P = GCS − PRS
 * confirmada por el agente medico-revisor contra StatPearls NBK513298.
 * NO incluye la tabla de TAMAÑOS pupilares del documento (tenía errores: "mióticas"
 * mal escrito, isocoria confundida con tamaño) — solo la REACTIVIDAD, que es lo que
 * define el GCS-P.
 */

import type { ClinicalScale } from "./types";
import { GLASGOW_OCULAR, GLASGOW_VERBAL, GLASGOW_MOTORA } from "./glasgow";

/** Escala de Glasgow con respuesta pupilar (GCS-P) — 4 componentes, total 1–15. */
export const GLASGOW_PUPILAR: ClinicalScale = {
  id: "glasgow-pupilar",
  name: "Glasgow-P (GCS-P)",
  fullName: "Escala de Coma de Glasgow con respuesta pupilar (GCS-P)",
  module: "mental_health",
  professions: ["physician", "nurse"],
  description:
    "GCS + reactividad pupilar: al puntaje de Glasgow se le restan 0, 1 o 2 puntos según la reactividad de las pupilas (GCS-P = GCS − PRS). Rango 1–15. A menor puntaje, mayor gravedad.",
  source:
    "Brennan, Murray & Teasdale, 2018 (StatPearls NBK513298) — dominio público.",
  license: "public_domain",
  defaultOptions: [
    { value: 4, label: "4" },
    { value: 3, label: "3" },
    { value: 2, label: "2" },
    { value: 1, label: "1" },
  ],
  stem:
    "Seleccione la MEJOR respuesta del paciente en cada parámetro. El componente pupilar RESTA puntos; el total (1–15) orienta la gravedad.",
  items: [
    GLASGOW_OCULAR,
    GLASGOW_VERBAL,
    GLASGOW_MOTORA,
    {
      id: "glasgow_pupilas",
      text: "Reactividad pupilar (PRS)",
      options: [
        { value: 0, label: "Ambas pupilas reactivas" },
        { value: -1, label: "Una pupila no reactiva" },
        { value: -2, label: "Ambas pupilas no reactivas" },
      ],
    },
  ],
  bands: [
    {
      min: 1,
      max: 8,
      label: "Severo",
      severity: "severe",
      advice:
        "Compromiso grave de la conciencia. GCS-P ≤8: protección de la vía aérea (intubación) y manejo neurocrítico urgente. La arreactividad pupilar agrava el pronóstico.",
    },
    {
      min: 9,
      max: 12,
      label: "Moderado",
      severity: "moderate",
      advice:
        "Alteración moderada de la conciencia. Vigilancia neurológica estrecha y reevaluación frecuente.",
    },
    {
      min: 13,
      max: 15,
      label: "Leve",
      severity: "none",
      advice:
        "Alteración leve o ausente de la conciencia. Reevaluar según la evolución clínica.",
    },
  ],
  disclaimer:
    "Escala de valoración neurológica. Complementa, no reemplaza, el juicio clínico. La reactividad pupilar (PRS) resta 0, 1 o 2 puntos al total de Glasgow.",
};
