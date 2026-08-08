/**
 * Escala PHQ-9 (Patient Health Questionnaire-9) — Tamizaje de depresión.
 *
 * Dominio público. Desarrollada por Spitzer, Williams, Kroenke y colegas con
 * financiamiento educativo de Pfizer Inc. El instrumento y su nombre son de
 * dominio público; no requieren permiso para uso clínico o investigación.
 *
 * Fuente: Kroenke K, Spitzer RL, Williams JBW. The PHQ-9: Validity of a Brief
 * Depression Severity Measure. J Gen Intern Med. 2001;16(9):606-613.
 *
 * PRIVACIDAD: sin persistencia — respuestas calculadas solo en cliente.
 */

import type { ClinicalScale, ScaleOption } from "./types";

/** Opciones compartidas de frecuencia (0–3) para los 9 ítems del PHQ-9. */
const FREQUENCY_OPTIONS: ScaleOption[] = [
  { value: 0, label: "Para nada" },
  { value: 1, label: "Varios días" },
  { value: 2, label: "Más de la mitad de los días" },
  { value: 3, label: "Casi todos los días" },
];

/**
 * Definición completa de la escala PHQ-9 en español peruano (es-PE).
 *
 * Stem, ítems y bandas según la traducción validada al español latinoamericano.
 * El ítem 9 (ideación suicida) se marca como `alertItemIds` para activar el
 * aviso de crisis ante cualquier respuesta > 0.
 */
export const PHQ9: ClinicalScale = {
  id: "phq9",
  name: "PHQ-9",
  fullName: "Patient Health Questionnaire-9",
  module: "mental_health",
  professions: ["psychologist", "physician", "nurse"],
  description:
    "Instrumento de tamizaje de 9 ítems para detección y medición de la severidad de la depresión. Validado internacionalmente y ampliamente usado en atención primaria.",
  source: "Spitzer/Pfizer — dominio público",
  license: "public_domain",
  stem: "Durante las últimas 2 semanas, ¿con qué frecuencia le han molestado los siguientes problemas?",
  defaultOptions: FREQUENCY_OPTIONS,
  items: [
    {
      id: "phq9_1",
      text: "Poco interés o placer en hacer las cosas.",
    },
    {
      id: "phq9_2",
      text: "Se ha sentido decaído/a, deprimido/a o sin esperanzas.",
    },
    {
      id: "phq9_3",
      text: "Problemas para dormir, para mantenerse dormido/a, o ha dormido demasiado.",
    },
    {
      id: "phq9_4",
      text: "Se ha sentido cansado/a o con poca energía.",
    },
    {
      id: "phq9_5",
      text: "Poco apetito o ha comido en exceso.",
    },
    {
      id: "phq9_6",
      text: "Se ha sentido mal con usted mismo/a, o que es un fracaso, o que ha quedado mal con usted mismo/a o con su familia.",
    },
    {
      id: "phq9_7",
      text: "Dificultad para concentrarse en cosas, como leer el periódico o ver televisión.",
    },
    {
      id: "phq9_8",
      text: "¿Se ha movido o hablado tan lento que otras personas podrían haberlo notado? ¿O al contrario, ha estado tan inquieto/a o agitado/a que se ha movido mucho más de lo normal?",
    },
    {
      id: "phq9_9",
      text: "Pensamientos de que estaría mejor muerto/a o de lastimarse de alguna manera.",
    },
  ],
  bands: [
    {
      min: 0,
      max: 4,
      label: "Sin/mínima depresión",
      severity: "none",
      advice: "Sin depresión o depresión mínima. Seguimiento habitual.",
    },
    {
      min: 5,
      max: 9,
      label: "Leve",
      severity: "mild",
      advice:
        "Depresión leve. Considerar vigilancia activa y plan de seguimiento.",
    },
    {
      min: 10,
      max: 14,
      label: "Moderada",
      severity: "moderate",
      advice:
        "Depresión moderada. Considerar intervención terapéutica y/o farmacológica.",
    },
    {
      min: 15,
      max: 19,
      label: "Moderadamente grave",
      severity: "severe",
      advice:
        "Depresión moderadamente grave. Se recomienda tratamiento activo.",
    },
    {
      min: 20,
      max: 27,
      label: "Grave",
      severity: "contraindicated",
      advice:
        "Depresión grave. Requiere intervención inmediata. Evaluar riesgo de suicidio.",
    },
  ],
  disclaimer:
    "Instrumento de tamizaje. No constituye diagnóstico ni reemplaza la evaluación clínica profesional.",
  alertItemIds: ["phq9_9"],
};
