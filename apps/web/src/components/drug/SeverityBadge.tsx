/**
 * SeverityBadge — etiqueta de severidad de una interacción farmacológica.
 *
 * Mapea `InteractionSeverity` a su token de color `severity.*` del design
 * system "Clinical Minimal". Cumple la regla color-no-único: la severidad se
 * comunica con un punto de color MÁS una etiqueta de texto en español, nunca
 * sólo con color.
 */

import type { InteractionSeverity } from "@medex/types";

/** Props de `SeverityBadge`. */
export interface SeverityBadgeProps {
  /** Severidad de la interacción a representar. */
  severity: InteractionSeverity;
}

/** Configuración visual por severidad: etiqueta en español y clases de color. */
const SEVERITY_CONFIG: Record<
  InteractionSeverity,
  { label: string; dotClassName: string; textClassName: string; bgClassName: string }
> = {
  none: {
    label: "Sin interacción",
    dotClassName: "bg-severity-none",
    textClassName: "text-severity-none",
    bgClassName: "bg-severity-none/10",
  },
  mild: {
    label: "Leve",
    dotClassName: "bg-severity-mild",
    textClassName: "text-severity-mild",
    bgClassName: "bg-severity-mild/10",
  },
  moderate: {
    label: "Moderada",
    dotClassName: "bg-severity-moderate",
    textClassName: "text-severity-moderate",
    bgClassName: "bg-severity-moderate/10",
  },
  severe: {
    label: "Grave",
    dotClassName: "bg-severity-severe",
    textClassName: "text-severity-severe",
    bgClassName: "bg-severity-severe/10",
  },
  contraindicated: {
    label: "Contraindicada",
    dotClassName: "bg-severity-contraindicated",
    textClassName: "text-severity-contraindicated",
    bgClassName: "bg-severity-contraindicated/15",
  },
};

/**
 * Badge de severidad con punto de color + etiqueta de texto.
 *
 * @param props severidad a representar
 * @returns la etiqueta accesible (color + texto)
 */
export function SeverityBadge({ severity }: SeverityBadgeProps): JSX.Element {
  const config = SEVERITY_CONFIG[severity];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ${config.bgClassName} ${config.textClassName}`}
    >
      {/* Punto de color: refuerzo visual, no único portador del significado. */}
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${config.dotClassName}`} />
      {config.label}
    </span>
  );
}
