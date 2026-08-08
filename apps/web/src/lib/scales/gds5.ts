/**
 * GDS-5 — Escala de Depresión Geriátrica de Yesavage, versión breve de 5 ítems.
 *
 * Tamizaje de depresión en el adulto mayor. Dominio público (Yesavage/Sheikh;
 * versión de 5 ítems validada por Hoyl 1999 / Rinaldi 2003). Respuestas Sí/No;
 * un puntaje ≥ 2 sugiere probable depresión y amerita evaluación.
 *
 * No persiste datos de paciente (scoring 100% en cliente).
 */

import type { ClinicalScale } from "./types";

/**
 * Opciones por defecto: la respuesta que puntúa (1) es "Sí" en 4 de los 5 ítems.
 * El primer ítem invierte la puntuación (lo redefine en sus `options`).
 */
const SI_NO = [
  { value: 1, label: "Sí" },
  { value: 0, label: "No" },
];

/** GDS-5: tamizaje breve de depresión geriátrica (uso en salud mental). */
export const GDS5: ClinicalScale = {
  id: "gds5",
  name: "GDS-5",
  fullName: "Escala de Depresión Geriátrica de Yesavage (5 ítems)",
  module: "mental_health",
  professions: ["psychologist"],
  description:
    "Tamizaje breve (5 ítems, Sí/No) de depresión en el adulto mayor. Un puntaje ≥ 2 sugiere probable depresión.",
  source: "Yesavage/Sheikh; versión de 5 ítems (Hoyl 1999, Rinaldi 2003) — dominio público.",
  license: "public_domain",
  defaultOptions: SI_NO,
  stem: "Responda pensando en cómo se ha sentido durante la última semana.",
  items: [
    {
      id: "gds5_1",
      text: "¿Está usted básicamente satisfecho/a con su vida?",
      // Ítem invertido: "No" es la respuesta que puntúa.
      options: [
        { value: 0, label: "Sí" },
        { value: 1, label: "No" },
      ],
    },
    { id: "gds5_2", text: "¿Se aburre a menudo?" },
    { id: "gds5_3", text: "¿Se siente a menudo desamparado/a o indefenso/a?" },
    {
      id: "gds5_4",
      text: "¿Prefiere quedarse en casa en lugar de salir y hacer cosas nuevas?",
    },
    { id: "gds5_5", text: "¿Siente que su situación actual es desesperada?" },
  ],
  bands: [
    {
      min: 0,
      max: 1,
      label: "Sin indicios de depresión",
      severity: "none",
      advice: "Puntaje por debajo del corte. Reevaluar si hay sospecha clínica.",
    },
    {
      min: 2,
      max: 5,
      label: "Probable depresión",
      severity: "moderate",
      advice:
        "Puntaje ≥ 2 sugiere depresión; se recomienda una evaluación clínica más completa.",
    },
  ],
  disclaimer:
    "Instrumento de tamizaje. No constituye diagnóstico ni reemplaza la evaluación clínica profesional.",
};
