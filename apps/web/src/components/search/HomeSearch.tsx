"use client";

/**
 * HomeSearch — sección interactiva del hero de la home.
 *
 * Compone el SearchBar grande (con el botón de filtros clínicos integrado) y los
 * chips de fármacos recientes. Al seleccionar un fármaco —del autocompletado o de
 * un chip reciente— lo registra en el historial y navega a su ficha. Mantiene
 * `page.tsx` como server component delegando aquí todo lo interactivo.
 *
 * Los filtros clínicos (Esencial OMS / Margen estrecho / Psicofármaco) ya no se
 * muestran como chips siempre visibles bajo el input: viven dentro del botón
 * Filter del SearchBar, que abre un panel popover al hacer click.
 *
 * Cuando la API responde con HTTP 429 (cuota diaria agotada), muestra un aviso
 * no intrusivo con un CTA para mejorar el plan.
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { QuotaExceededError } from "@medex/types";
import { SearchBar } from "./SearchBar";
import { QuotaNotice } from "./QuotaNotice";
import { RecentChips } from "./RecentChips";
import { useRecentDrugs, type RecentDrug } from "@/hooks/useRecentDrugs";
import type { MockDrug } from "@/lib/mock-drugs";
import type { SearchFilters } from "@/lib/drug-api";

/** Estado inicial de los filtros clínicos — todos desactivados. */
const INITIAL_FILTERS: SearchFilters = {
  essential: false,
  nti: false,
  psychotropic: false,
};

/**
 * Compone el SearchBar grande (con filtros integrados), chips de recientes
 * y el aviso de cuota agotada.
 *
 * @returns bloque interactivo del hero
 */
export function HomeSearch(): JSX.Element {
  const router = useRouter();
  const { recents, addRecent } = useRecentDrugs();
  const [quotaError, setQuotaError] = useState<QuotaExceededError | null>(null);
  /**
   * Contador de recargas: al renovar la cuota vía CAPTCHA step-up, se incrementa
   * para que el SearchBar reintente la búsqueda con el término actual.
   */
  const [reloadKey, setReloadKey] = useState(0);

  /** Estado de los filtros clínicos; controlado aquí y pasado al SearchBar. */
  const [filters, setFilters] = useState<SearchFilters>(INITIAL_FILTERS);

  /**
   * Toggle de un filtro individual: invierte el valor booleano del campo indicado.
   * Pasado al SearchBar como `onFiltersChange` para que el panel popover lo invoque.
   *
   * @param key nombre del filtro a cambiar
   * @param value nuevo valor del filtro
   */
  const handleFilterChange = useCallback(
    (key: keyof SearchFilters, value: boolean): void => {
      setFilters((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  /**
   * Al seleccionar un fármaco del autocompletado: lo registra en el historial
   * (antes de navegar, para no perderlo al desmontar) y abre su ficha.
   */
  const handleDrugSelect = useCallback(
    (drug: MockDrug) => {
      addRecent({ id: drug.id, generic_name: drug.generic_name });
      router.push(`/medicamento/${drug.id}`);
    },
    [addRecent, router],
  );

  /** Al pulsar un chip reciente: lo reordena al frente y navega a su ficha. */
  const handleRecentSelect = useCallback(
    (drug: RecentDrug) => {
      addRecent(drug);
      router.push(`/medicamento/${drug.id}`);
    },
    [addRecent, router],
  );

  /**
   * Recibe el error de cuota desde el SearchBar para mostrarlo al usuario.
   *
   * @param error detalles del error 429 devuelto por la API
   */
  const handleQuotaExceeded = useCallback((error: QuotaExceededError): void => {
    setQuotaError(error);
  }, []);

  /** Descarta el aviso de cuota. */
  const dismissQuota = useCallback((): void => {
    setQuotaError(null);
  }, []);

  /**
   * Tras renovar la cuota con el CAPTCHA step-up: bumpea reloadKey para que el
   * SearchBar reintente la búsqueda con el término actual.
   */
  const handleRenewed = useCallback((): void => {
    setReloadKey((prev) => prev + 1);
  }, []);

  return (
    <div className="flex w-full flex-col items-center gap-8">
      <div className="w-full">
        {/* SearchBar incluye el botón de filtros clínicos (ícono Filter) a la
            derecha de mic/scan. Los filtros ya no se muestran como chips
            siempre visibles — viven en el popover del botón Filter. */}
        <SearchBar
          onSelect={handleDrugSelect}
          onQuotaExceeded={handleQuotaExceeded}
          filters={filters}
          onFiltersChange={handleFilterChange}
          reloadKey={reloadKey}
        />

        <p className="mt-2 text-center text-sm text-text-muted">
          por nombre genérico, marca, código ATC o DIGEMID
        </p>

        {/* Aviso de cuota agotada con CAPTCHA step-up — no intrusivo, descartable */}
        {quotaError && (
          <QuotaNotice
            quotaError={quotaError}
            onDismiss={dismissQuota}
            onRenewed={handleRenewed}
          />
        )}
      </div>

      <RecentChips recents={recents} onSelect={handleRecentSelect} />
    </div>
  );
}
