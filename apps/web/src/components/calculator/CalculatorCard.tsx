/**
 * CalculatorCard — card de una calculadora en el índice `/calculadoras`.
 *
 * Replica el patrón de superficie del design system "Clinical Minimal"
 * (rounded-2xl + border + bg-surface) y enlaza al detalle de la calculadora.
 */

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Calculator } from "@/lib/calculators";

/** Props de `CalculatorCard`. */
export interface CalculatorCardProps {
  /** Calculadora a representar. */
  calculator: Calculator;
}

/**
 * Card enlazable que resume una calculadora (nombre, categoría, descripción).
 *
 * @param props la calculadora a mostrar
 * @returns la card como enlace al detalle `/calculadoras/[id]`
 */
export function CalculatorCard({ calculator }: CalculatorCardProps): JSX.Element {
  return (
    <Link
      href={`/calculadoras/${calculator.id}`}
      className="group flex h-full min-h-[44px] flex-col gap-2 rounded-2xl border border-border bg-surface p-5 transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="w-fit rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
        {calculator.category}
      </span>
      <h3 className="font-display text-base font-semibold text-text line-clamp-2">
        {calculator.name}
      </h3>
      <p className="text-sm text-text-muted line-clamp-2">{calculator.description}</p>
      <span className="mt-auto inline-flex items-center gap-1 pt-1 text-sm font-medium text-primary">
        Abrir
        <ArrowRight
          aria-hidden="true"
          className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
        />
      </span>
    </Link>
  );
}
