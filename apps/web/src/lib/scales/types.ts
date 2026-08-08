/**
 * Tipos del motor de escalas clínicas de Edubba.
 *
 * Define la estructura de una escala psicométrica (ítems, opciones de respuesta,
 * bandas de interpretación) y el contrato de resultado del scoring. Diseñado para
 * soportar PHQ-9, GAD-7 y futuras escalas de salud mental/cognitivas.
 *
 * IMPORTANTE: estos tipos NO almacenan respuestas de pacientes. El scoring se
 * realiza íntegramente en cliente sin persistir datos.
 */

import type { MedexModule, Profession } from "@medex/types";

/**
 * Opción de respuesta de un ítem de escala.
 * El `value` es el puntaje numérico; el `label` es el texto legible.
 */
export interface ScaleOption {
  /** Puntaje numérico de la opción (ej. 0, 1, 2, 3). */
  value: number;
  /** Texto legible de la opción (ej. "Para nada"). */
  label: string;
}

/**
 * Ítem individual de una escala clínica.
 * Cada ítem se presenta como un `radiogroup` accesible.
 */
export interface ScaleItem {
  /** Identificador único del ítem (ej. "phq9_1"). */
  id: string;
  /** Texto del ítem presentado al usuario. */
  text: string;
  /**
   * Opciones de respuesta del ítem.
   * Si se omite, se usan las opciones por defecto de la escala.
   */
  options?: ScaleOption[];
}

/**
 * Banda de interpretación de una escala clínica.
 * Define el rango de puntaje y su categoría clínica.
 */
export interface ScaleBand {
  /** Puntaje mínimo inclusivo del rango. */
  min: number;
  /** Puntaje máximo inclusivo del rango. */
  max: number;
  /** Etiqueta de la banda (ej. "Leve", "Moderada"). */
  label: string;
  /**
   * Severidad clínica — mapea al token de color `severity-*` del design system.
   * `contraindicated` se usa para la banda más grave (ej. depresión severa).
   */
  severity: "none" | "mild" | "moderate" | "severe" | "contraindicated";
  /** Consejo clínico opcional para la banda (texto libre). */
  advice?: string;
}

/**
 * Escala clínica completa con ítems, opciones por defecto, bandas y metadata.
 *
 * La estructura es autónoma: contiene todo lo necesario para renderizar el
 * cuestionario, calcular el puntaje e interpretar el resultado.
 */
export interface ClinicalScale {
  /** Identificador único de la escala (ej. "phq9", "gad7"). */
  id: string;
  /** Nombre corto (ej. "PHQ-9"). */
  name: string;
  /** Nombre completo en inglés (ej. "Patient Health Questionnaire-9"). */
  fullName: string;
  /** Módulo de Edubba al que pertenece la escala. */
  module: MedexModule;
  /** Profesiones para las que es pertinente (filtro de UX, no de seguridad). */
  professions: Profession[];
  /** Descripción breve de la escala y su uso clínico. */
  description: string;
  /** Fuente o referencia bibliográfica. */
  source: string;
  /** Licencia de uso de la escala. */
  license: string;
  /** Opciones de respuesta por defecto para todos los ítems. */
  defaultOptions: ScaleOption[];
  /** Ítems del cuestionario en orden de presentación. */
  items: ScaleItem[];
  /** Bandas de interpretación del puntaje total. */
  bands: ScaleBand[];
  /** Instrucción introductoria ("stem") presentada antes de los ítems. */
  stem: string;
  /** Texto de disclaimer legal/clínico mostrado con el resultado. */
  disclaimer: string;
  /**
   * IDs de ítems de alerta crítica.
   * Si la respuesta a cualquiera de estos ítems es ≥ 1, se muestra el aviso
   * de crisis independientemente del puntaje total.
   */
  alertItemIds?: string[];
}
