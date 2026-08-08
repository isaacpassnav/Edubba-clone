"use client";

/**
 * FarmacosHub — buscador de revisión de Fármacos (dentro de /admin).
 *
 * Reusa el MISMO buscador de la app (`SearchBar`: autocompletado, voz, escáner,
 * filtros clínicos, API real) para que el revisor encuentre cualquier fármaco en
 * producción —incluidos los psicofármacos, que se detectan por defecto y pueden
 * acotarse con el filtro "Psicofármaco"— y abrirlo para proponer cambios.
 *
 * Al seleccionar un fármaco navega a /admin/farmacos/[id] (editor de propuesta),
 * no a su ficha pública. Botón "Agregar fármaco" para proponer uno nuevo.
 */

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { QuotaExceededError } from "@medex/types";
import { SearchBar } from "@/components/search/SearchBar";
import type { SearchFilters } from "@/lib/drug-api";
import type { MockDrug } from "@/lib/mock-drugs";

/** Estado inicial de los filtros clínicos — todos desactivados. */
const INITIAL_FILTERS: SearchFilters = {
  essential: false,
  nti: false,
  psychotropic: false,
};

/**
 * Buscador del hub de fármacos. Mismo SearchBar que la app, con la selección
 * redirigida al editor de propuesta.
 *
 * @returns el buscador de revisión + acceso a "Agregar fármaco"
 */
export function FarmacosHub(): JSX.Element {
  const router = useRouter();
  const [filters, setFilters] = useState<SearchFilters>(INITIAL_FILTERS);
  const [quotaError, setQuotaError] = useState<QuotaExceededError | null>(null);

  /** Toggle de un filtro clínico individual. */
  const handleFilterChange = useCallback(
    (key: keyof SearchFilters, value: boolean): void => {
      setFilters((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  /** Al seleccionar un fármaco: abrir su editor de propuesta. */
  const handleSelect = useCallback(
    (drug: MockDrug) => {
      router.push(`/admin/farmacos/${encodeURIComponent(drug.id)}`);
    },
    [router],
  );

  return (
    <div className="space-y-4">
      {/* Acción: agregar fármaco nuevo */}
      <div className="flex justify-end">
        <Link
          href="/admin/farmacos/nuevo"
          className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-border px-3 py-2 text-sm font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Plus aria-hidden={true} className="h-4 w-4" />
          Agregar fármaco
        </Link>
      </div>

      {/* Mismo buscador de la app */}
      <SearchBar
        onSelect={handleSelect}
        onQuotaExceeded={setQuotaError}
        filters={filters}
        onFiltersChange={handleFilterChange}
      />
      <p className="text-sm text-text-muted">
        Busca por nombre genérico, marca, código ATC o DIGEMID. Selecciona un
        fármaco para revisarlo y proponer cambios.
      </p>

      {quotaError && (
        <p
          role="alert"
          className="rounded-xl border border-severity-mild/40 bg-severity-mild/10 px-4 py-3 text-sm text-text"
        >
          Alcanzaste el límite diario de búsquedas ({quotaError.limit}).
        </p>
      )}
    </div>
  );
}
