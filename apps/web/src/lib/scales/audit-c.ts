/**
 * AUDIT-C — versión breve (3 ítems) del Alcohol Use Disorders Identification Test.
 *
 * Tamizaje del consumo de riesgo de alcohol. Derivado del AUDIT de la OMS
 * (Bush et al., 1998). Cada ítem 0–4; total 0–12. Puntos de corte habituales:
 * ≥4 en hombres y ≥3 en mujeres sugieren consumo de riesgo.
 *
 * No persiste datos de paciente (scoring 100% en cliente).
 */

import type { ClinicalScale } from "./types";

/** Opciones de frecuencia 0–4 (ítem 1 y 3 las redefinen con sus etiquetas). */
const FREQ_0_4 = [
  { value: 0, label: "Nunca" },
  { value: 1, label: "Una vez al mes o menos" },
  { value: 2, label: "2 a 4 veces al mes" },
  { value: 3, label: "2 a 3 veces por semana" },
  { value: 4, label: "4 o más veces por semana" },
];

/** AUDIT-C: tamizaje breve de consumo de riesgo de alcohol (uso médico). */
export const AUDIT_C: ClinicalScale = {
  id: "audit-c",
  name: "AUDIT-C",
  fullName: "Alcohol Use Disorders Identification Test — Consumo (3 ítems)",
  module: "mental_health",
  professions: ["physician"],
  description:
    "Tamizaje breve (3 ítems) del consumo de riesgo de alcohol. Derivado del AUDIT de la OMS.",
  source: "Bush K et al., 1998 (derivado del AUDIT, OMS) — uso libre.",
  license: "free_use",
  defaultOptions: FREQ_0_4,
  stem: "Responda según su consumo de bebidas alcohólicas en los últimos 12 meses.",
  items: [
    {
      id: "auditc_1",
      text: "¿Con qué frecuencia consume alguna bebida alcohólica?",
      options: FREQ_0_4,
    },
    {
      id: "auditc_2",
      text: "¿Cuántas bebidas alcohólicas suele tomar en un día de consumo normal?",
      options: [
        { value: 0, label: "1 o 2" },
        { value: 1, label: "3 o 4" },
        { value: 2, label: "5 o 6" },
        { value: 3, label: "7 a 9" },
        { value: 4, label: "10 o más" },
      ],
    },
    {
      id: "auditc_3",
      text: "¿Con qué frecuencia toma 6 o más bebidas alcohólicas en una sola ocasión?",
      options: [
        { value: 0, label: "Nunca" },
        { value: 1, label: "Menos de una vez al mes" },
        { value: 2, label: "Mensualmente" },
        { value: 3, label: "Semanalmente" },
        { value: 4, label: "A diario o casi a diario" },
      ],
    },
  ],
  bands: [
    {
      min: 0,
      max: 3,
      label: "Bajo riesgo",
      severity: "none",
      advice:
        "Por debajo del punto de corte general. En mujeres, considerar riesgo desde 3 puntos.",
    },
    {
      min: 4,
      max: 7,
      label: "Consumo de riesgo probable",
      severity: "moderate",
      advice:
        "Punto de corte ≥4 (hombres) / ≥3 (mujeres). Considerar intervención breve.",
    },
    {
      min: 8,
      max: 12,
      label: "Consumo de alto riesgo",
      severity: "severe",
      advice:
        "Evaluar con el AUDIT completo y descartar dependencia; valorar derivación.",
    },
  ],
  disclaimer:
    "Instrumento de tamizaje. No constituye diagnóstico de trastorno por consumo de alcohol.",
};
