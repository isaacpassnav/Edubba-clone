/**
 * Tipos del módulo de Casos Clínicos de Estudio de Edubba.
 *
 * Define la estructura de un caso clínico educativo con preguntas de opción
 * múltiple, puntos clave de aprendizaje y referencias a herramientas del
 * sistema (escalas, calculadoras). Diseñado para el Segmento 6 (estudiantes)
 * como contenido de adquisición.
 *
 * AVISO: los casos son de uso educativo. No constituyen guías de práctica
 * clínica ni reemplazan la formación profesional supervisada.
 */

import type { Profession } from "@medex/types";

/**
 * Pregunta de opción múltiple dentro de un caso clínico.
 * Solo hay una respuesta correcta por pregunta (índice en el array `options`).
 */
export interface CaseQuestion {
  /** Identificador único de la pregunta dentro del caso. */
  id: string;
  /** Enunciado de la pregunta presentada al estudiante. */
  prompt: string;
  /** Lista de opciones de respuesta (texto plano). */
  options: string[];
  /** Índice (base 0) de la opción correcta en el array `options`. */
  correctIndex: number;
  /** Explicación clínica de la respuesta correcta, mostrada tras la selección. */
  explanation: string;
}

/**
 * Enlace a una herramienta de Edubba relacionada con el caso
 * (escala clínica o calculadora).
 */
export interface CaseToolLink {
  /** Etiqueta legible del enlace (ej. "Escala de Morse"). */
  label: string;
  /** Ruta interna (ej. "/escalas/morse"). */
  href: string;
}

/**
 * Nivel de dificultad clínica/educativa del caso.
 * Permite filtrar por complejidad en la UI.
 */
export type CaseLevel = "basico" | "intermedio" | "avanzado";

/**
 * Caso clínico de estudio — entidad central del módulo.
 *
 * Cada caso es autónomo: contiene el escenario, las preguntas con su
 * solución, los puntos clave de aprendizaje y los enlaces a herramientas
 * relevantes. No almacena respuestas de usuario; el estado interactivo
 * vive solo en el componente cliente durante la sesión.
 */
export interface ClinicalCase {
  /** Identificador único del caso (slug kebab-case, ej. "ej-caidas-adulto-mayor"). */
  id: string;
  /** Título corto del caso. */
  title: string;
  /** Resumen de una línea para el card de índice. */
  summary: string;
  /** Profesiones a las que está dirigido el caso (puede asignarse a varias). */
  professions: Profession[];
  /** Nivel de dificultad del caso (omitido = sin clasificar). */
  level?: CaseLevel;
  /**
   * Texto del escenario clínico presentado al estudiante.
   * Puede incluir saltos de línea (`\n`).
   */
  scenario: string;
  /** Preguntas de opción múltiple del caso. */
  questions: CaseQuestion[];
  /** Lista de puntos clave / aprendizajes del caso. */
  keyPoints: string[];
  /** Herramientas de Edubba relacionadas (escalas o calculadoras). */
  tools?: CaseToolLink[];
  /** Fuente bibliográfica o indicación del origen del caso. */
  source?: string;
  /**
   * Indica que este caso es un ejemplo de placeholder.
   * `true` = el contenido real lo proveerá el Product Owner.
   * La UI muestra un badge "Ejemplo" para diferenciarlo de casos oficiales.
   */
  isExample?: boolean;
}
