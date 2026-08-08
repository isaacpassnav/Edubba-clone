/**
 * AUDIT — Alcohol Use Disorders Identification Test (10 ítems).
 *
 * Instrumento completo de la OMS para identificar patrones de consumo de
 * alcohol de riesgo, perjudicial y probable dependencia. Versión completa
 * (a diferencia del AUDIT-C de 3 ítems). Uso libre sin restricciones.
 *
 * Fuente: Saunders JB, Aasland OG, Babor TF, de la Fuente JR, Grant M.
 * Development of the Alcohol Use Disorders Identification Test (AUDIT): WHO
 * Collaborative Project on Early Detection of Persons with Harmful Alcohol
 * Consumption — II. Addiction. 1993;88(6):791-804.
 *
 * PRIVACIDAD: sin persistencia — respuestas calculadas solo en cliente.
 */

import type { ClinicalScale, ScaleOption } from "./types";

/**
 * Opciones de frecuencia semanal/mensual (0–4) compartidas por los ítems 3–8.
 * El ítem 1 usa las mismas etiquetas; los ítems 2, 9 y 10 definen las propias.
 */
const FREQ_OPTIONS: ScaleOption[] = [
  { value: 0, label: "Nunca" },
  { value: 1, label: "Menos de una vez al mes" },
  { value: 2, label: "Mensualmente" },
  { value: 3, label: "Semanalmente" },
  { value: 4, label: "A diario o casi a diario" },
];

/**
 * Definición completa de la escala AUDIT en español (es-PE).
 *
 * Puntaje total 0–40. Los ítems 9 y 10 solo tienen opciones 0, 2 y 4
 * (escala de tres puntos), lo que es intencional en el instrumento original.
 * defaultOptions corresponden a los ítems 3–8 (frecuencia genérica).
 */
export const AUDIT: ClinicalScale = {
  id: "audit",
  name: "AUDIT",
  fullName: "Alcohol Use Disorders Identification Test",
  module: "mental_health",
  professions: ["physician"],
  description:
    "Instrumento de 10 ítems de la OMS para identificar consumo de alcohol de riesgo, perjudicial y probable dependencia. Puntaje 0–40.",
  source: "Saunders et al./OMS, 1993 — uso libre",
  license: "free_use",
  stem: "Preguntas sobre su consumo de alcohol en el último año.",
  defaultOptions: FREQ_OPTIONS,
  items: [
    {
      id: "audit_1",
      text: "¿Con qué frecuencia consume alguna bebida alcohólica?",
      options: [
        { value: 0, label: "Nunca" },
        { value: 1, label: "Una vez al mes o menos" },
        { value: 2, label: "2 a 4 veces al mes" },
        { value: 3, label: "2 a 3 veces por semana" },
        { value: 4, label: "4 o más veces por semana" },
      ],
    },
    {
      id: "audit_2",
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
      id: "audit_3",
      text: "¿Con qué frecuencia toma 6 o más bebidas en una sola ocasión?",
    },
    {
      id: "audit_4",
      text: "¿Con qué frecuencia, en el último año, no pudo parar de beber una vez que había empezado?",
    },
    {
      id: "audit_5",
      text: "¿Con qué frecuencia, en el último año, no pudo hacer lo que se esperaba de usted porque había bebido?",
    },
    {
      id: "audit_6",
      text: "¿Con qué frecuencia, en el último año, necesitó beber por la mañana para recuperarse después de haber bebido mucho?",
    },
    {
      id: "audit_7",
      text: "¿Con qué frecuencia, en el último año, tuvo remordimientos o sentimientos de culpa después de haber bebido?",
    },
    {
      id: "audit_8",
      text: "¿Con qué frecuencia, en el último año, no pudo recordar lo que pasó la noche anterior porque había bebido?",
    },
    {
      id: "audit_9",
      text: "¿Usted u otra persona resultó herida porque usted había bebido?",
      options: [
        { value: 0, label: "No" },
        { value: 2, label: "Sí, pero no en el último año" },
        { value: 4, label: "Sí, en el último año" },
      ],
    },
    {
      id: "audit_10",
      text: "¿Algún familiar, amigo o profesional de salud mostró preocupación por su consumo o le sugirió que dejara de beber?",
      options: [
        { value: 0, label: "No" },
        { value: 2, label: "Sí, pero no en el último año" },
        { value: 4, label: "Sí, en el último año" },
      ],
    },
  ],
  bands: [
    {
      min: 0,
      max: 7,
      label: "Bajo riesgo",
      severity: "none",
    },
    {
      min: 8,
      max: 15,
      label: "Consumo de riesgo",
      severity: "moderate",
      advice:
        "Consumo de riesgo. Se recomienda intervención breve y consejería.",
    },
    {
      min: 16,
      max: 19,
      label: "Consumo perjudicial",
      severity: "severe",
    },
    {
      min: 20,
      max: 40,
      label: "Probable dependencia",
      severity: "contraindicated",
      advice:
        "Probable dependencia al alcohol. Se recomienda evaluación especializada y derivación.",
    },
  ],
  disclaimer:
    "Instrumento de tamizaje. No constituye diagnóstico ni reemplaza la evaluación clínica profesional.",
};
