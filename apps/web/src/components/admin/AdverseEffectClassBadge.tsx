"use client";

/**
 * AdverseEffectClassBadge — badge de clasificación de efectos adversos.
 *
 * Colores semánticos:
 *   - common:  gris (frecuente)
 *   - rare:    azul (poco frecuente)
 *   - serious: rojo (grave)
 */

import type { AdverseEffectClass } from "@medex/types";

/** Mapa de clasificación → clases de color y etiqueta. */
const CLASS_MAP: Record<
  AdverseEffectClass,
  { label: string; classes: string }
> = {
  common: {
    label: "Frecuente",
    classes: "bg-surface-elevated text-text-muted",
  },
  rare: {
    label: "Poco frecuente",
    classes: "bg-blue-500/20 text-blue-400",
  },
  serious: {
    label: "Grave",
    classes: "bg-red-500/20 text-red-400",
  },
};

/** Props del componente. */
interface AdverseEffectClassBadgeProps {
  /** Clasificación del efecto adverso. */
  classification: AdverseEffectClass;
}

/**
 * Badge que indica la clasificación de un efecto adverso.
 *
 * @param props clasificación a representar visualmente
 * @returns badge con color semántico y etiqueta en español
 */
export function AdverseEffectClassBadge({
  classification,
}: AdverseEffectClassBadgeProps): JSX.Element {
  const { label, classes } = CLASS_MAP[classification];

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ${classes}`}
      aria-label={`Clasificacion: ${label}`}
    >
      {label}
    </span>
  );
}
