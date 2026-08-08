/**
 * Escala de Hamilton para la Ansiedad (HAM-A, 14 ítems).
 *
 * Instrumento heteroaplicado (administrado por el profesional) de dominio
 * público para medir la severidad de la ansiedad. Cada ítem evalúa un grupo
 * de síntomas en una escala de 0 a 4. Puntaje total 0–56.
 *
 * Fuente: Hamilton M. The assessment of anxiety states by rating.
 * Br J Med Psychol. 1959;32(1):50-55.
 *
 * PRIVACIDAD: sin persistencia — respuestas calculadas solo en cliente.
 */

import type { ClinicalScale, ScaleOption } from "./types";

/**
 * Opciones compartidas de intensidad (0–4) para los 14 ítems del HAM-A.
 * Escala Likert de 5 puntos: ausente → muy grave/incapacitante.
 */
const INTENSITY_OPTIONS: ScaleOption[] = [
  { value: 0, label: "Ausente" },
  { value: 1, label: "Leve" },
  { value: 2, label: "Moderado" },
  { value: 3, label: "Grave" },
  { value: 4, label: "Muy grave / incapacitante" },
];

/**
 * Definición completa de la escala HAM-A en español (es-PE).
 *
 * Todos los ítems comparten las mismas opciones de intensidad (0–4).
 * El scoring es una suma simple; max = 14 × 4 = 56.
 * Escala heteroaplicada: el profesional valora cada grupo de síntomas.
 */
export const HAM_A: ClinicalScale = {
  id: "ham-a",
  name: "HAM-A",
  fullName: "Escala de Hamilton para la Ansiedad",
  module: "mental_health",
  professions: ["psychologist"],
  description:
    "Escala heteroaplicada de 14 ítems para medir la severidad de la ansiedad. Administrada por el profesional. Puntaje 0–56.",
  source: "Hamilton M, 1959 — dominio público",
  license: "public_domain",
  stem: "Valore la intensidad de cada grupo de síntomas en la última semana.",
  defaultOptions: INTENSITY_OPTIONS,
  items: [
    { id: "hama_1", text: "Estado de ánimo ansioso" },
    { id: "hama_2", text: "Tensión" },
    { id: "hama_3", text: "Miedos" },
    { id: "hama_4", text: "Insomnio" },
    { id: "hama_5", text: "Funciones intelectuales (cognitivas)" },
    { id: "hama_6", text: "Estado de ánimo deprimido" },
    { id: "hama_7", text: "Síntomas somáticos musculares" },
    { id: "hama_8", text: "Síntomas somáticos sensoriales" },
    { id: "hama_9", text: "Síntomas cardiovasculares" },
    { id: "hama_10", text: "Síntomas respiratorios" },
    { id: "hama_11", text: "Síntomas gastrointestinales" },
    { id: "hama_12", text: "Síntomas genitourinarios" },
    { id: "hama_13", text: "Síntomas del sistema nervioso autónomo" },
    { id: "hama_14", text: "Comportamiento durante la entrevista" },
  ],
  bands: [
    {
      min: 0,
      max: 13,
      label: "Ansiedad mínima",
      severity: "none",
    },
    {
      min: 14,
      max: 17,
      label: "Ansiedad leve",
      severity: "mild",
    },
    {
      min: 18,
      max: 24,
      label: "Ansiedad moderada",
      severity: "moderate",
    },
    {
      min: 25,
      max: 56,
      label: "Ansiedad grave",
      severity: "severe",
    },
  ],
  disclaimer:
    "Escala heteroaplicada — debe ser administrada por un profesional de salud mental. No constituye diagnóstico ni reemplaza la evaluación clínica.",
};
