/**
 * Índice de Barthel — evaluación de actividades de la vida diaria (AVD).
 *
 * Instrumento de enfermería de dominio público para medir la independencia
 * funcional en actividades básicas de la vida diaria. A MAYOR puntaje,
 * MAYOR independencia funcional. Puntaje máximo: 100 (totalmente independiente).
 *
 * Fuente: Mahoney FI, Barthel DW. Functional evaluation: The Barthel Index.
 * Md State Med J. 1965;14:61-65.
 *
 * PRIVACIDAD: sin persistencia — respuestas calculadas solo en cliente.
 */

import type { ClinicalScale, ScaleOption } from "./types";

/**
 * Opciones genéricas por defecto (placeholder estructural).
 * La mayoría de ítems define sus propias opciones, ya que los valores
 * ponderados difieren entre actividades.
 */
const DEFAULT_OPTIONS: ScaleOption[] = [
  { value: 10, label: "Independiente" },
  { value: 5, label: "Necesita ayuda" },
  { value: 0, label: "Dependiente" },
];

/**
 * Definición completa del Índice de Barthel en español (es-PE).
 *
 * Puntaje total 0–100. A mayor puntaje, mayor independencia funcional.
 * Los ítems de traslado (ítem 8) y deambulación (ítem 9) tienen puntajes
 * especiales (0, 5, 10, 15) y definen sus propias opciones.
 */
export const BARTHEL: ClinicalScale = {
  id: "barthel",
  name: "Barthel",
  fullName: "Índice de Barthel (actividades de la vida diaria)",
  module: "mental_health",
  professions: ["nurse"],
  description:
    "Evaluación de la independencia funcional en 10 actividades básicas de la vida diaria. A mayor puntaje, mayor independencia. Máximo: 100.",
  source: "Mahoney FI, Barthel DW, 1965 — dominio público",
  license: "public_domain",
  stem: "Indique el nivel de independencia del paciente en cada actividad.",
  defaultOptions: DEFAULT_OPTIONS,
  items: [
    {
      id: "barthel_1",
      text: "Alimentación",
      options: [
        { value: 10, label: "Independiente" },
        { value: 5, label: "Necesita ayuda" },
        { value: 0, label: "Dependiente" },
      ],
    },
    {
      id: "barthel_2",
      text: "Baño / ducha",
      options: [
        { value: 5, label: "Independiente" },
        { value: 0, label: "Dependiente" },
      ],
    },
    {
      id: "barthel_3",
      text: "Aseo personal (lavarse, peinarse, afeitarse)",
      options: [
        { value: 5, label: "Independiente" },
        { value: 0, label: "Dependiente" },
      ],
    },
    {
      id: "barthel_4",
      text: "Vestirse",
      options: [
        { value: 10, label: "Independiente" },
        { value: 5, label: "Necesita ayuda" },
        { value: 0, label: "Dependiente" },
      ],
    },
    {
      id: "barthel_5",
      text: "Control de heces",
      options: [
        { value: 10, label: "Continente" },
        { value: 5, label: "Incontinencia ocasional" },
        { value: 0, label: "Incontinente" },
      ],
    },
    {
      id: "barthel_6",
      text: "Control de orina",
      options: [
        { value: 10, label: "Continente" },
        { value: 5, label: "Incontinencia ocasional" },
        { value: 0, label: "Incontinente" },
      ],
    },
    {
      id: "barthel_7",
      text: "Uso del retrete",
      options: [
        { value: 10, label: "Independiente" },
        { value: 5, label: "Necesita ayuda" },
        { value: 0, label: "Dependiente" },
      ],
    },
    {
      id: "barthel_8",
      text: "Traslado (cama ↔ sillón)",
      options: [
        { value: 15, label: "Independiente" },
        { value: 10, label: "Mínima ayuda" },
        { value: 5, label: "Gran ayuda" },
        { value: 0, label: "Dependiente" },
      ],
    },
    {
      id: "barthel_9",
      text: "Deambulación",
      options: [
        { value: 15, label: "Independiente" },
        { value: 10, label: "Necesita ayuda" },
        { value: 5, label: "Independiente en silla de ruedas" },
        { value: 0, label: "Dependiente" },
      ],
    },
    {
      id: "barthel_10",
      text: "Subir y bajar escaleras",
      options: [
        { value: 10, label: "Independiente" },
        { value: 5, label: "Necesita ayuda" },
        { value: 0, label: "Dependiente" },
      ],
    },
  ],
  bands: [
    {
      min: 0,
      max: 20,
      label: "Dependencia total",
      severity: "contraindicated",
    },
    {
      min: 21,
      max: 60,
      label: "Dependencia severa",
      severity: "severe",
    },
    {
      min: 61,
      max: 90,
      label: "Dependencia moderada",
      severity: "moderate",
    },
    {
      min: 91,
      max: 99,
      label: "Dependencia leve",
      severity: "mild",
    },
    {
      min: 100,
      max: 100,
      label: "Independiente",
      severity: "none",
    },
  ],
  disclaimer:
    "Instrumento de valoración de enfermería. Complementa, no reemplaza, el juicio clínico.",
};
