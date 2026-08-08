"use client";

/**
 * Ruta `/calculadoras/[id]` — detalle de una calculadora clínica (estilo MDCalc).
 *
 * Client Component: lee el `id` de la ruta, resuelve la calculadora del registro
 * y muestra el formulario de entradas junto al resultado EN VIVO (sin botón
 * submit), con interpretación, fórmula, fuente y disclaimer. Si el id no existe,
 * invoca `notFound()`.
 *
 * Diseño "Clinical Minimal".
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { CalculatorForm } from "@/components/calculator/CalculatorForm";
import { CalculatorResult } from "@/components/calculator/CalculatorResult";
import {
  getCalculator,
  type CalculatorInputs,
  type CalculatorResult as Result,
} from "@/lib/calculators";

/** Props de la página de detalle (ruta dinámica `[id]`). */
interface CalculatorDetailPageProps {
  params: { id: string };
}

/**
 * Pantalla de detalle de una calculadora con cálculo en vivo.
 *
 * @param props parámetros de ruta (contiene el id de la calculadora)
 * @returns la página `/calculadoras/[id]`, o un 404 vía `notFound()`
 */
export default function CalculatorDetailPage({
  params,
}: CalculatorDetailPageProps): JSX.Element {
  const calculator = getCalculator(params.id);

  if (!calculator) {
    notFound();
  }

  const [inputs, setInputs] = useState<CalculatorInputs>({});

  // Recalcula en vivo cada vez que cambian las entradas.
  const result = useMemo<Result | null>(
    () => calculator.compute(inputs),
    [calculator, inputs],
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        {/* Volver al listado (navegación contextual en el main) */}
        <Link
          href="/calculadoras"
          className="inline-flex items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Volver a Calculadoras
        </Link>

        {/* Encabezado */}
        <header className="mt-4 space-y-2">
          <span className="inline-block rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            {calculator.category}
          </span>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            {calculator.name}
          </h1>
          <p className="text-sm text-text-muted">{calculator.description}</p>
        </header>

        {/* Formulario + resultado en vivo */}
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
          <section aria-label="Datos de entrada">
            <h2 className="mb-3 font-display text-lg font-semibold text-text">
              Datos
            </h2>
            <CalculatorForm calculator={calculator} onChange={setInputs} />
          </section>

          <section aria-label="Resultado">
            <h2 className="mb-3 font-display text-lg font-semibold text-text">
              Resultado
            </h2>
            <CalculatorResult result={result} />
          </section>
        </div>

        {/* Fuente / referencia */}
        <section
          aria-label="Fuente"
          className="mt-8 rounded-2xl border border-border bg-surface p-4"
        >
          <h2 className="text-xs font-medium uppercase tracking-wide text-text-muted">
            Fuente
          </h2>
          <p className="mt-1 text-sm text-text-muted">{calculator.source}</p>
        </section>

        {/* Disclaimer */}
        <p className="mt-8 border-t border-border pt-4 text-xs text-text-muted">
          Herramienta de referencia educativa. No reemplaza criterio clínico.
        </p>
      </main>
    </div>
  );
}
