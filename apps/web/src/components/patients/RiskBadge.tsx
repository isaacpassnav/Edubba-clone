"use client";

/**
 * RiskBadge — badge de riesgo suicida reutilizable.
 *
 * Muestra el nivel de riesgo evaluado en una nota de sesión con color semántico:
 *   - none     → neutro (borde/texto muted)
 *   - low      → amber suave
 *   - moderate → naranja
 *   - high     → rojo prominente (severity-severe)
 *
 * Accesibilidad: usa aria-label explícito para que lectores de pantalla
 * anuncien el nivel sin depender del color.
 */

import type { SuicideRiskLevel } from "@medex/types";

// ---------------------------------------------------------------------------
// Constantes de UI
// ---------------------------------------------------------------------------

/** Etiquetas en español por nivel de riesgo. */
export const RISK_LEVEL_LABEL: Record<SuicideRiskLevel, string> = {
  none: "Sin riesgo",
  low: "Bajo",
  moderate: "Moderado",
  high: "Alto",
};

/**
 * Clases Tailwind de color por nivel.
 * Usa tokens del design system del repositorio para coherencia oscura/clara.
 */
const RISK_LEVEL_CLASSES: Record<SuicideRiskLevel, string> = {
  none: "border-border bg-surface text-text-muted",
  low: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  moderate: "border-orange-500/40 bg-orange-500/10 text-orange-400",
  high: "border-severity-severe/60 bg-severity-severe/15 text-severity-severe font-semibold",
};

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

/** Tamaño del badge. */
export type RiskBadgeSize = "sm" | "md";

export interface RiskBadgeProps {
  /** Nivel de riesgo suicida a mostrar. */
  level: SuicideRiskLevel;
  /**
   * Tamaño del badge:
   *   - `sm` → texto xs, padding ajustado (para listas compactas)
   *   - `md` → texto sm, padding estándar (para detalles/secciones)
   * Por defecto `sm`.
   */
  size?: RiskBadgeSize;
}

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

/**
 * Badge de nivel de riesgo suicida con color semántico y etiqueta accesible.
 *
 * @param props nivel de riesgo y tamaño opcional
 * @returns span con clases de color y aria-label
 */
export function RiskBadge({
  level,
  size = "sm",
}: RiskBadgeProps): JSX.Element {
  const sizeClasses =
    size === "md"
      ? "px-2.5 py-0.5 text-sm"
      : "px-2 py-0.5 text-xs";

  return (
    <span
      aria-label={`Riesgo suicida: ${RISK_LEVEL_LABEL[level]}`}
      className={`inline-flex shrink-0 items-center rounded-md border ${sizeClasses} ${RISK_LEVEL_CLASSES[level]}`}
    >
      {level === "high" && (
        <span aria-hidden="true" className="mr-1">
          &#9888;
        </span>
      )}
      {RISK_LEVEL_LABEL[level]}
    </span>
  );
}
