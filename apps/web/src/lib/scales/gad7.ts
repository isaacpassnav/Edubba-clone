/**
 * Escala GAD-7 (Generalized Anxiety Disorder-7) — Tamizaje de ansiedad generalizada.
 *
 * Dominio público. Desarrollada por Spitzer, Kroenke, Williams y Löwe con
 * financiamiento educativo de Pfizer Inc. El instrumento es de dominio público.
 *
 * Fuente: Spitzer RL, Kroenke K, Williams JBW, Löwe B. A Brief Measure for
 * Assessing Generalized Anxiety Disorder. Arch Intern Med. 2006;166(10):1092-1097.
 *
 * PRIVACIDAD: sin persistencia — respuestas calculadas solo en cliente.
 */

import type { ClinicalScale, ScaleOption } from "./types";

/** Opciones compartidas de frecuencia (0–3) para los 7 ítems del GAD-7. */
const FREQUENCY_OPTIONS: ScaleOption[] = [
  { value: 0, label: "Para nada" },
  { value: 1, label: "Varios días" },
  { value: 2, label: "Más de la mitad de los días" },
  { value: 3, label: "Casi todos los días" },
];

/**
 * Definición completa de la escala GAD-7 en español peruano (es-PE).
 *
 * Stem, ítems y bandas según la traducción validada al español latinoamericano.
 */
export const GAD7: ClinicalScale = {
  id: "gad7",
  name: "GAD-7",
  fullName: "Generalized Anxiety Disorder-7",
  module: "mental_health",
  professions: ["psychologist", "physician", "nurse"],
  description:
    "Instrumento de tamizaje de 7 ítems para detección y medición de la severidad del trastorno de ansiedad generalizada. Ampliamente validado en atención primaria.",
  source: "Spitzer/Pfizer — dominio público",
  license: "public_domain",
  stem: "Durante las últimas 2 semanas, ¿con qué frecuencia le han molestado los siguientes problemas?",
  defaultOptions: FREQUENCY_OPTIONS,
  items: [
    {
      id: "gad7_1",
      text: "Sentirse nervioso/a, ansioso/a o muy alterado/a.",
    },
    {
      id: "gad7_2",
      text: "No poder dejar de preocuparse o no poder controlar la preocupación.",
    },
    {
      id: "gad7_3",
      text: "Preocuparse demasiado por diferentes cosas.",
    },
    {
      id: "gad7_4",
      text: "Dificultad para relajarse.",
    },
    {
      id: "gad7_5",
      text: "Estar tan inquieto/a que es difícil permanecer sentado/a tranquilo/a.",
    },
    {
      id: "gad7_6",
      text: "Molestarse o irritarse fácilmente.",
    },
    {
      id: "gad7_7",
      text: "Sentir miedo como si algo terrible pudiera pasar.",
    },
  ],
  bands: [
    {
      min: 0,
      max: 4,
      label: "Ansiedad mínima",
      severity: "none",
      advice: "Ansiedad mínima. Seguimiento habitual.",
    },
    {
      min: 5,
      max: 9,
      label: "Leve",
      severity: "mild",
      advice:
        "Ansiedad leve. Considerar vigilancia activa y estrategias de manejo del estrés.",
    },
    {
      min: 10,
      max: 14,
      label: "Moderada",
      severity: "moderate",
      advice:
        "Ansiedad moderada. Considerar intervención terapéutica.",
    },
    {
      min: 15,
      max: 21,
      label: "Grave",
      severity: "severe",
      advice:
        "Ansiedad grave. Se recomienda evaluación especializada y tratamiento activo.",
    },
  ],
  disclaimer:
    "Instrumento de tamizaje. No constituye diagnóstico ni reemplaza la evaluación clínica profesional.",
};
