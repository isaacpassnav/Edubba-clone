"use client";

/**
 * Hook que rota un placeholder de ejemplo cada cierto intervalo, mientras el
 * usuario no haya escrito nada. Sirve para sugerir las formas de búsqueda
 * disponibles (medicamento, enfermedad, código ATC, marca, DIGEMID…).
 *
 * Respeta `prefers-reduced-motion`: si el usuario pidió menos movimiento, no
 * rota y muestra siempre el primer ejemplo.
 */

import { useEffect, useState } from "react";

/** Ejemplos rotativos de búsqueda mostrados en el placeholder. */
export const PLACEHOLDER_EXAMPLES: readonly string[] = [
  "Buscar: metformina",
  "Enfermedad: diabetes tipo 2",
  "Código ATC: A10BA02",
  "Marca: Ventolin",
  "Código DIGEMID: EG-04521",
  "Clase: AINE, ISRS, estatina…",
];

/** Opciones del hook. */
export interface UseRotatingPlaceholderOptions {
  /** Si está activa la rotación (p. ej. desactivar cuando hay texto). */
  enabled?: boolean;
  /** Intervalo de rotación en ms (por defecto 2800). */
  intervalMs?: number;
  /** Lista de ejemplos a rotar. */
  examples?: readonly string[];
}

/**
 * Devuelve el placeholder actual, rotando entre los ejemplos.
 *
 * @param options control de activación, intervalo y lista de ejemplos
 * @returns el texto de placeholder vigente
 */
export function useRotatingPlaceholder(
  options: UseRotatingPlaceholderOptions = {},
): string {
  const {
    enabled = true,
    intervalMs = 2800,
    examples = PLACEHOLDER_EXAMPLES,
  } = options;

  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!enabled || examples.length <= 1) {
      return;
    }

    // Respeta la preferencia de movimiento reducido del sistema.
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      return;
    }

    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % examples.length);
    }, intervalMs);

    return () => {
      clearInterval(timer);
    };
  }, [enabled, intervalMs, examples]);

  return examples[index] ?? examples[0] ?? "";
}
