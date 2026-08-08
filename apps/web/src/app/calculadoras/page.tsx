"use client";

/**
 * Ruta `/calculadoras` — índice de calculadoras clínicas de Edubba (estilo MDCalc).
 *
 * Buscador por nombre/categoría con filtrado en vivo y un grid de cards
 * (`CalculatorCard`) que enlazan a cada `/calculadoras/[id]`. Barra superior con
 * enlace "Volver" a la home. Diseño "Clinical Minimal".
 *
 * AVISO: herramienta de referencia educativa — no reemplaza el criterio clínico.
 */

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { CalculatorCard } from "@/components/calculator/CalculatorCard";
import { searchCalculators } from "@/lib/calculators";

/**
 * Pantalla índice de calculadoras clínicas.
 *
 * @returns la página `/calculadoras`
 */
export default function CalculatorsPage(): JSX.Element {
  const [query, setQuery] = useState("");

  // Filtra el registro por nombre/descripción/categoría en vivo.
  const results = useMemo(() => searchCalculators(query), [query]);

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Calculadoras clínicas
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          Herramientas de cálculo a pie de cama: dosificación, función renal y
          antropometría.
        </p>

        {/* Buscador por nombre/categoría */}
        <div className="mt-6">
          <label htmlFor="calc-search" className="sr-only">
            Buscar calculadora por nombre o categoría
          </label>
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-2 transition-colors focus-within:border-primary">
            <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-text-muted" />
            <input
              id="calc-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar: dosis, creatinina, IMC, pediatría…"
              autoComplete="off"
              spellCheck={false}
              className="h-11 w-full bg-transparent text-text placeholder:text-text-muted focus:outline-none"
            />
          </div>
        </div>

        {/* Grid de cards o estado vacío */}
        {results.length > 0 ? (
          <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((calculator) => (
              <li key={calculator.id}>
                <CalculatorCard calculator={calculator} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-8 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
            <p className="text-sm text-text-muted">
              Sin calculadoras para «{query.trim()}».
            </p>
          </div>
        )}

        {/* Disclaimer */}
        <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
          Herramienta de referencia educativa. No reemplaza criterio clínico.
        </p>
      </main>
    </div>
  );
}
