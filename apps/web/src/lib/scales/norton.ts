/**
 * Escala de Norton — riesgo de úlceras por presión (UPP).
 *
 * Instrumento de enfermería de dominio público (Norton, McLaren & Exton-Smith,
 * 1962). Evalúa 5 parámetros (estado físico, estado mental, actividad, movilidad
 * e incontinencia), cada uno de 1 a 4. A MENOR puntaje, MAYOR riesgo de UPP.
 *
 * No persiste datos de paciente (scoring 100% en cliente).
 */

import type { ClinicalScale } from "./types";

/** Opciones genéricas 1–4 (cada ítem define las suyas con etiquetas propias). */
const GENERIC_1_4 = [
  { value: 4, label: "4" },
  { value: 3, label: "3" },
  { value: 2, label: "2" },
  { value: 1, label: "1" },
];

/** Escala de Norton para riesgo de úlceras por presión (uso en enfermería). */
export const NORTON: ClinicalScale = {
  id: "norton",
  name: "Norton",
  fullName: "Escala de Norton (riesgo de úlceras por presión)",
  module: "mental_health",
  professions: ["nurse"],
  description:
    "Valoración del riesgo de úlceras por presión según estado físico, mental, actividad, movilidad e incontinencia. A menor puntaje, mayor riesgo.",
  source: "Norton D, McLaren R, Exton-Smith AN, 1962 — dominio público.",
  license: "public_domain",
  defaultOptions: GENERIC_1_4,
  stem: "Seleccione la opción que mejor describe el estado actual del paciente en cada parámetro.",
  items: [
    {
      id: "norton_fisico",
      text: "Estado físico general",
      options: [
        { value: 4, label: "Bueno" },
        { value: 3, label: "Mediano" },
        { value: 2, label: "Regular" },
        { value: 1, label: "Muy malo" },
      ],
    },
    {
      id: "norton_mental",
      text: "Estado mental",
      options: [
        { value: 4, label: "Alerta" },
        { value: 3, label: "Apático" },
        { value: 2, label: "Confuso" },
        { value: 1, label: "Estuporoso / comatoso" },
      ],
    },
    {
      id: "norton_actividad",
      text: "Actividad",
      options: [
        { value: 4, label: "Ambulante" },
        { value: 3, label: "Camina con ayuda" },
        { value: 2, label: "Sentado" },
        { value: 1, label: "Encamado" },
      ],
    },
    {
      id: "norton_movilidad",
      text: "Movilidad",
      options: [
        { value: 4, label: "Total" },
        { value: 3, label: "Ligeramente limitada" },
        { value: 2, label: "Muy limitada" },
        { value: 1, label: "Inmóvil" },
      ],
    },
    {
      id: "norton_incontinencia",
      text: "Incontinencia",
      options: [
        { value: 4, label: "Ninguna" },
        { value: 3, label: "Ocasional" },
        { value: 2, label: "Urinaria" },
        { value: 1, label: "Urinaria y fecal" },
      ],
    },
  ],
  bands: [
    {
      min: 5,
      max: 11,
      label: "Riesgo alto",
      severity: "severe",
      advice:
        "Implementar medidas preventivas intensivas: cambios posturales frecuentes, superficies especiales de apoyo y cuidado de la piel.",
    },
    {
      min: 12,
      max: 14,
      label: "Riesgo medio",
      severity: "moderate",
      advice: "Aplicar medidas preventivas y reevaluar de forma periódica.",
    },
    {
      min: 15,
      max: 20,
      label: "Riesgo bajo",
      severity: "none",
      advice: "Riesgo mínimo; mantener los cuidados estándar de la piel.",
    },
  ],
  disclaimer:
    "Instrumento de valoración de enfermería. Complementa, no reemplaza, el juicio clínico.",
};
