"use client";

/**
 * Ruta `/escalas` — índice de escalas clínicas de Edubba.
 *
 * Escalas es un módulo BASELINE: TODOS los planes (trial, estudiante, profesional,
 * ilimitado) ven el catálogo COMPLETO sin restricción por profesión ni por plan.
 *
 * La navegación se hace por un BUSCADOR en vivo (estilo calculadoras): el usuario
 * filtra por nombre, condición o profesión. Las cards muestran las profesiones
 * indicadas como badges informativos (no como filtro de acceso).
 *
 * Client Component: el filtrado es interactivo y en cliente. El gate de sesión lo
 * aplica el layout server (`escalas/layout.tsx`).
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { Brain, ChevronRight, Search } from "lucide-react";
import type { Profession } from "@medex/types";
import { SCALES } from "@/lib/scales/registry";
import type { ClinicalScale } from "@/lib/scales/types";

/** Mapa de profesión a etiqueta legible en español (badges de las cards). */
const PROFESSION_LABELS: Partial<Record<Profession, string>> = {
  psychologist: "Psicólogo/a o Psiquiatra",
  physician: "Médico/a",
  nurse: "Enfermero/a",
  pharmacist: "Farmacéutico/a",
  other: "Otro",
};

/**
 * Normaliza texto para la búsqueda: minúsculas, sin acentos/diacríticos y trim.
 * Permite que "depresion" encuentre "depresión" y "medico" encuentre "Médico/a".
 *
 * @param value cadena a normalizar
 * @returns cadena normalizada para comparación
 */
function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Indica si una escala coincide con la consulta normalizada.
 * Busca en nombre, nombre completo, descripción y las profesiones indicadas
 * (tanto la etiqueta legible como el valor crudo).
 *
 * @param scale escala a evaluar
 * @param normalizedQuery consulta ya normalizada (puede ser vacía = match total)
 * @returns `true` si la escala coincide con la consulta
 */
function matchesQuery(scale: ClinicalScale, normalizedQuery: string): boolean {
  if (normalizedQuery === "") {
    return true;
  }
  const haystack = normalize(
    [
      scale.name,
      scale.fullName,
      scale.description,
      ...scale.professions.map((prof) => `${PROFESSION_LABELS[prof] ?? prof} ${prof}`),
    ].join(" "),
  );
  return haystack.includes(normalizedQuery);
}

/**
 * Página índice de escalas clínicas — catálogo completo con buscador.
 *
 * @returns la página `/escalas`
 */
export default function ScalesPage(): JSX.Element {
  const [query, setQuery] = useState("");
  const normalizedQuery = normalize(query);

  // Filtra el catálogo completo por la consulta en vivo (todas si está vacía).
  const filteredScales = useMemo<ClinicalScale[]>(
    () => SCALES.filter((scale) => matchesQuery(scale, normalizedQuery)),
    [normalizedQuery],
  );

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <div className="flex items-center gap-3">
        <Brain aria-hidden="true" className="h-7 w-7 text-primary" />
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Escalas clínicas
        </h1>
      </div>
      <p className="mt-2 text-sm text-text-muted">
        Instrumentos estandarizados de evaluación en salud. Dominio público — sin
        costo de licencia.
      </p>

      {/* Buscador por nombre, condición o profesión */}
      <div className="mt-6">
        <label htmlFor="scale-search" className="sr-only">
          Buscar escala por nombre, condición o profesión
        </label>
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-2 transition-colors focus-within:border-primary">
          <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-text-muted" />
          <input
            id="scale-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar: PHQ-9, ansiedad, depresión, enfermería, médicos…"
            autoComplete="off"
            spellCheck={false}
            className="h-11 w-full bg-transparent text-text placeholder:text-text-muted focus:outline-none"
          />
        </div>
      </div>

      {/* Listado de escalas */}
      {filteredScales.length > 0 ? (
        <ul
          className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2"
          aria-label="Escalas clínicas disponibles"
        >
          {filteredScales.map((scale) => (
            <li key={scale.id}>
              <Link
                href={`/escalas/${scale.id}`}
                className="group flex h-full min-h-[44px] flex-col gap-2 rounded-2xl border border-border bg-surface p-5 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`Abrir escala ${scale.name}: ${scale.fullName}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-base font-semibold text-text group-hover:text-primary">
                      {scale.name}
                    </p>
                    <p className="mt-0.5 text-xs text-text-muted line-clamp-1">{scale.fullName}</p>
                  </div>
                  <ChevronRight
                    aria-hidden="true"
                    className="mt-1 h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                  />
                </div>
                <p className="text-sm text-text-muted line-clamp-2">
                  {scale.description}
                </p>
                {/* Badges de profesiones indicadas (informativos, no restrictivos) */}
                <div className="flex flex-wrap gap-1.5" aria-label="Profesiones indicadas">
                  {scale.professions.map((prof) => (
                    <span
                      key={prof}
                      className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
                    >
                      {PROFESSION_LABELS[prof] ?? prof}
                    </span>
                  ))}
                </div>
                <p className="mt-auto text-xs text-text-muted">
                  {scale.items.length} ítems · {scale.license.replace("_", " ")}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-8 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
          <p className="text-sm text-text-muted">
            Sin escalas para «{query.trim()}».
          </p>
        </div>
      )}

      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Instrumentos de tamizaje. No constituyen diagnóstico ni reemplazan la
        evaluación clínica profesional.
      </p>
    </main>
  );
}
