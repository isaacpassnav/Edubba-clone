/**
 * Escala de Morse — riesgo de caídas en pacientes hospitalizados.
 *
 * Instrumento de enfermería de dominio público ampliamente usado en unidades
 * de hospitalización. Evalúa 6 parámetros con puntajes ponderados. A MAYOR
 * puntaje, MAYOR riesgo de caída.
 *
 * Fuente: Morse JM, Morse RM, Tylko SJ. Development of a scale to identify the
 * fall-prone patient. Can J Aging. 1989;8(4):366-377.
 *
 * PRIVACIDAD: sin persistencia — respuestas calculadas solo en cliente.
 */

import type { ClinicalScale, ScaleOption } from "./types";

/**
 * Opciones placeholder para `defaultOptions` (requerido por el tipo ClinicalScale).
 * Todos los ítems definen sus propias opciones, por lo que este array actúa
 * únicamente como valor de fallback estructural.
 */
const DEFAULT_OPTIONS: ScaleOption[] = [
  { value: 0, label: "No" },
  { value: 25, label: "Sí" },
];

/**
 * Definición completa de la Escala de Morse en español (es-PE).
 *
 * Puntaje total 0–125. Cada ítem define sus propias opciones; no hay
 * opciones compartidas entre ítems. A mayor puntaje, mayor riesgo de caída.
 */
export const MORSE: ClinicalScale = {
  id: "morse",
  name: "Morse",
  fullName: "Escala de Morse (riesgo de caídas)",
  module: "mental_health",
  professions: ["nurse"],
  description:
    "Valoración del riesgo de caídas en pacientes hospitalizados. Evalúa 6 parámetros con puntajes ponderados. A mayor puntaje, mayor riesgo.",
  source: "Morse JM, 1989 — dominio público",
  license: "public_domain",
  stem: "Valore cada parámetro según el estado actual del paciente.",
  defaultOptions: DEFAULT_OPTIONS,
  items: [
    {
      id: "morse_1",
      text: "Antecedente de caídas (en los últimos 3 meses)",
      options: [
        { value: 0, label: "No" },
        { value: 25, label: "Sí" },
      ],
    },
    {
      id: "morse_2",
      text: "Diagnóstico médico secundario (≥2 diagnósticos)",
      options: [
        { value: 0, label: "No" },
        { value: 15, label: "Sí" },
      ],
    },
    {
      id: "morse_3",
      text: "Ayuda para deambular",
      options: [
        { value: 0, label: "Ninguna / reposo en cama / asistido por enfermería" },
        { value: 15, label: "Muletas, bastón o andador" },
        { value: 30, label: "Se apoya en los muebles" },
      ],
    },
    {
      id: "morse_4",
      text: "Vía intravenosa o catéter heparinizado",
      options: [
        { value: 0, label: "No" },
        { value: 20, label: "Sí" },
      ],
    },
    {
      id: "morse_5",
      text: "Marcha",
      options: [
        { value: 0, label: "Normal / en reposo / inmóvil" },
        { value: 10, label: "Débil" },
        { value: 20, label: "Alterada o incapacitada" },
      ],
    },
    {
      id: "morse_6",
      text: "Estado mental",
      options: [
        { value: 0, label: "Consciente de sus limitaciones" },
        { value: 15, label: "Sobreestima u olvida sus limitaciones" },
      ],
    },
  ],
  bands: [
    {
      min: 0,
      max: 24,
      label: "Riesgo bajo",
      severity: "none",
    },
    {
      min: 25,
      max: 44,
      label: "Riesgo moderado",
      severity: "moderate",
      advice: "Riesgo moderado de caídas. Aplicar medidas preventivas estándar.",
    },
    {
      min: 45,
      max: 125,
      label: "Riesgo alto",
      severity: "severe",
      advice:
        "Riesgo alto de caídas. Implementar medidas intensivas de prevención de caídas.",
    },
  ],
  disclaimer:
    "Instrumento de valoración de enfermería. Complementa, no reemplaza, el juicio clínico.",
};
