"use client";

/**
 * InteractionSummary — resumen al pie del verificador de interacciones.
 *
 * Comunica cuántas interacciones se encontraron y cuántas son graves, usando
 * el resumen agregado de `checkInteractions`. Si hay contraindicaciones, también
 * las destaca. Texto, no sólo color.
 */

import type { InteractionCheckSummary } from "@/lib/interactions";

/** Props de `InteractionSummary`. */
export interface InteractionSummaryProps {
  /** Resumen agregado del chequeo. */
  summary: InteractionCheckSummary;
}

/**
 * Frase de resumen del chequeo de interacciones.
 *
 * @param props resumen agregado
 * @returns la línea de resumen accesible
 */
export function InteractionSummary({
  summary,
}: InteractionSummaryProps): JSX.Element {
  const { total, severe, contraindicated } = summary;

  return (
    <p
      role="status"
      className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text"
    >
      <span className="font-display font-medium">
        {total} {total === 1 ? "interacción encontrada" : "interacciones encontradas"}
      </span>
      {", "}
      <span className={severe > 0 ? "text-severity-severe" : "text-text-muted"}>
        {severe} {severe === 1 ? "grave" : "graves"}
      </span>
      {contraindicated > 0 && (
        <>
          {", "}
          <span className="text-severity-contraindicated">
            {contraindicated}{" "}
            {contraindicated === 1 ? "contraindicada" : "contraindicadas"}
          </span>
        </>
      )}
      {"."}
    </p>
  );
}
