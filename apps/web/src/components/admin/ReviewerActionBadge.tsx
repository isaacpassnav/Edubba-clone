"use client";

/**
 * ReviewerActionBadge — badge visual para el veredicto del médico revisor.
 *
 * Colores por veredicto:
 *   - approved:  verde (el revisor lo aprueba)
 *   - changes:   azul  (el revisor propone cambios)
 *   - rejected:  rojo  (el revisor sugiere rechazar)
 */

import type { ReviewerAction } from "@medex/types";

/** Mapa de veredicto → clases de color y etiqueta. */
const ACTION_MAP: Record<
  ReviewerAction,
  { label: string; classes: string }
> = {
  approved: {
    label: "Aprobado",
    classes: "bg-emerald-500/20 text-emerald-400",
  },
  changes: {
    label: "Con cambios",
    classes: "bg-blue-500/20 text-blue-400",
  },
  rejected: {
    label: "Rechazar",
    classes: "bg-red-500/20 text-red-400",
  },
};

/** Props del componente. */
interface ReviewerActionBadgeProps {
  /** Veredicto del médico revisor. */
  action: ReviewerAction;
}

/**
 * Badge que indica el veredicto del médico revisor sobre una ficha.
 *
 * @param props veredicto a representar visualmente
 * @returns badge con color semántico y etiqueta en español
 */
export function ReviewerActionBadge({
  action,
}: ReviewerActionBadgeProps): JSX.Element {
  const { label, classes } = ACTION_MAP[action];

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${classes}`}
      aria-label={`Veredicto del revisor: ${label}`}
    >
      {label}
    </span>
  );
}
