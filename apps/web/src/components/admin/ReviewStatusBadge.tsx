"use client";

/**
 * ReviewStatusBadge — badge visual para el estado de revisión de una ficha.
 *
 * Colores por estado:
 *   - pending:   ámbar (en revisión)
 *   - published: verde (visible al público)
 *   - rejected:  rojo (descartado)
 */

import type { DrugReviewStatus } from "@medex/types";

/** Mapa de estado → clases de color y etiqueta. */
const STATUS_MAP: Record<
  DrugReviewStatus,
  { label: string; classes: string }
> = {
  pending: {
    label: "Pendiente",
    classes: "bg-amber-500/20 text-amber-400",
  },
  published: {
    label: "Publicado",
    classes: "bg-emerald-500/20 text-emerald-400",
  },
  rejected: {
    label: "Rechazado",
    classes: "bg-red-500/20 text-red-400",
  },
};

/** Props del componente. */
interface ReviewStatusBadgeProps {
  /** Estado de revisión de la ficha. */
  status: DrugReviewStatus;
}

/**
 * Badge que indica el estado de revisión de una ficha farmacológica.
 *
 * @param props estado a representar visualmente
 * @returns badge con color semántico y etiqueta en español
 */
export function ReviewStatusBadge({
  status,
}: ReviewStatusBadgeProps): JSX.Element {
  const { label, classes } = STATUS_MAP[status];

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${classes}`}
      aria-label={`Estado: ${label}`}
    >
      {label}
    </span>
  );
}
