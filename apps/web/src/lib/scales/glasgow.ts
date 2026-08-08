/**
 * Escala de Coma de Glasgow (GCS) — versión simple (sin componente pupilar).
 *
 * Valoración neurológica del nivel de conciencia en pacientes con traumatismo
 * craneoencefálico agudo. Suma tres componentes: apertura ocular (1–4),
 * respuesta verbal (1–5) y respuesta motora (1–6), con total 3–15. A MENOR
 * puntaje, MAYOR compromiso neurológico.
 *
 * Dominio público (Teasdale & Jennett, 1974). No persiste datos (scoring en cliente).
 *
 * VERIFICADO por el agente medico-revisor (correcciones aplicadas: redacción de
 * apertura ocular = al estímulo verbal/al dolor; mapeo motor decorticación=3 /
 * descerebración=2; total como rango). La variante con pupilas está en glasgow-pupilar.
 */

import type { ClinicalScale, ScaleItem } from "./types";

/** Ítem de apertura ocular (1–4) — compartido con la variante pupilar. */
export const GLASGOW_OCULAR: ScaleItem = {
  id: "glasgow_ocular",
  text: "Apertura ocular",
  options: [
    { value: 4, label: "Espontánea" },
    { value: 3, label: "Al estímulo verbal (a la orden)" },
    { value: 2, label: "Al dolor (a la presión)" },
    { value: 1, label: "Ninguna" },
  ],
};

/** Ítem de respuesta verbal (1–5) — compartido con la variante pupilar. */
export const GLASGOW_VERBAL: ScaleItem = {
  id: "glasgow_verbal",
  text: "Respuesta verbal",
  options: [
    { value: 5, label: "Orientada" },
    { value: 4, label: "Confusa" },
    { value: 3, label: "Palabras inapropiadas" },
    { value: 2, label: "Sonidos incomprensibles" },
    { value: 1, label: "Ninguna" },
  ],
};

/** Ítem de respuesta motora (1–6) — compartido con la variante pupilar. */
export const GLASGOW_MOTORA: ScaleItem = {
  id: "glasgow_motora",
  text: "Respuesta motora",
  options: [
    { value: 6, label: "Obedece órdenes" },
    { value: 5, label: "Localiza el dolor" },
    { value: 4, label: "Retirada al dolor (flexión normal)" },
    { value: 3, label: "Flexión anormal (decorticación)" },
    { value: 2, label: "Extensión anormal (descerebración)" },
    { value: 1, label: "Sin respuesta motora" },
  ],
};

/** Escala de Coma de Glasgow (GCS) simple — 3 componentes, total 3–15. */
export const GLASGOW: ClinicalScale = {
  id: "glasgow",
  name: "Glasgow (GCS)",
  fullName: "Escala de Coma de Glasgow (GCS)",
  module: "mental_health",
  professions: ["physician", "nurse"],
  description:
    "Valoración del nivel de conciencia en traumatismo craneoencefálico agudo: apertura ocular, respuesta verbal y motora (total 3–15). A menor puntaje, mayor gravedad.",
  source: "Teasdale & Jennett, 1974 (StatPearls NBK513298) — dominio público.",
  license: "public_domain",
  // Cada ítem define sus propias opciones; este default es un respaldo no usado.
  defaultOptions: [
    { value: 4, label: "4" },
    { value: 3, label: "3" },
    { value: 2, label: "2" },
    { value: 1, label: "1" },
  ],
  stem:
    "Seleccione la MEJOR respuesta del paciente en cada parámetro. El total (3–15) orienta la gravedad del compromiso neurológico.",
  items: [GLASGOW_OCULAR, GLASGOW_VERBAL, GLASGOW_MOTORA],
  bands: [
    {
      min: 3,
      max: 8,
      label: "Severo",
      severity: "severe",
      advice:
        "Compromiso grave de la conciencia. GCS ≤8: indicación de protección de la vía aérea (intubación) y manejo neurocrítico urgente.",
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
    "Escala de valoración neurológica. Complementa, no reemplaza, el juicio clínico.",
};
