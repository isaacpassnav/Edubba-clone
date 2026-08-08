"use client";

/**
 * Sección de nombres comerciales (marcas) de un fármaco — Edubba.
 *
 * Muestra las marcas con que se comercializa el principio activo (datos
 * DIGEMID, Perú) como chips. Como algunos fármacos tienen decenas o cientos de
 * marcas (p. ej. Paracetamol), se muestran las primeras `INITIAL_COUNT` y se
 * ofrece un botón "Ver todas / Ver menos" accesible para expandir.
 *
 * Es un Client Component por el estado de expansión; la ficha (Server Component)
 * le pasa la lista ya limpia y deduplicada.
 */

import { useState } from "react";
import { ChevronDown } from "lucide-react";

/** Cantidad de marcas visibles antes de expandir. */
const INITIAL_COUNT = 24;

/** Props de la sección de marcas. */
interface BrandNamesSectionProps {
  /** Nombres comerciales (ya limpios y deduplicados). */
  brands: string[];
}

/**
 * Lista de marcas comerciales con expansión "ver todas".
 *
 * @param props la lista de marcas a mostrar
 * @returns la sección de marcas, o `null` si no hay marcas
 */
export function BrandNamesSection({ brands }: BrandNamesSectionProps): JSX.Element | null {
  const [expanded, setExpanded] = useState(false);

  if (brands.length === 0) {
    return null;
  }

  const hasMore = brands.length > INITIAL_COUNT;
  const visible = expanded ? brands : brands.slice(0, INITIAL_COUNT);
  const hiddenCount = brands.length - INITIAL_COUNT;

  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap gap-2">
        {visible.map((brand) => (
          <li
            key={brand}
            className="rounded-md bg-surface px-2.5 py-1 text-sm text-text-muted"
          >
            {brand}
          </li>
        ))}
      </ul>

      {hasMore && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`}
          />
          {expanded ? "Ver menos" : `Ver todas (${hiddenCount} más)`}
        </button>
      )}

      <p className="text-xs text-text-muted">
        {brands.length} marca{brands.length === 1 ? "" : "s"} en Perú · fuente DIGEMID
      </p>
    </div>
  );
}
