/**
 * CalculatorResult — panel de resultado en vivo de una calculadora.
 *
 * Muestra el valor principal, su unidad, la interpretación clínica y la fórmula
 * aplicada. Usa `role="status"` con `aria-live="polite"` para anunciar cambios a
 * lectores de pantalla. Si no hay resultado (entrada incompleta), muestra un
 * estado vacío instructivo.
 */

import { Calculator as CalcIcon, AlertTriangle } from "lucide-react";
import type { CalculatorResult as Result } from "@/lib/calculators";

/** Props de `CalculatorResult`. */
export interface CalculatorResultProps {
  /** Resultado calculado, o `null` si la entrada está incompleta/inválida. */
  result: Result | null;
}

/**
 * Panel de resultado con interpretación y fórmula.
 *
 * @param props el resultado a mostrar (o `null`)
 * @returns el panel de resultado (region con `role="status"`)
 */
export function CalculatorResult({ result }: CalculatorResultProps): JSX.Element {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-border bg-surface-elevated p-6"
    >
      {result === null ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <CalcIcon aria-hidden="true" className="h-7 w-7 text-text-muted" />
          <p className="text-sm text-text-muted">
            Completa todos los campos para ver el resultado.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="text-sm text-text-muted">Resultado</p>
            <p className="font-display text-3xl font-semibold tracking-tight text-text">
              {result.value}
              <span className="ml-2 text-lg font-normal text-text-muted">
                {result.unit}
              </span>
            </p>
          </div>

          <div className="rounded-xl bg-surface p-3">
            <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
              Interpretación
            </p>
            <p className="mt-1 text-sm text-text">{result.interpretation}</p>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
              Fórmula
            </p>
            <p className="mt-1 font-mono text-sm text-text-muted">{result.formula}</p>
          </div>

          {result.warning ? (
            <div className="flex gap-2 rounded-xl border border-amber-400/50 bg-amber-50 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
              />
              <p className="text-sm text-amber-800 dark:text-amber-200">{result.warning}</p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
