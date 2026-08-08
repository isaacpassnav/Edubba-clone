"use client";

/**
 * Hook de búsqueda de fármacos con debounce y estados explícitos.
 *
 * Aísla toda la lógica de datos del componente `SearchBar`: aplica un debounce
 * de 150ms, llama a la fuente de búsqueda inyectada y expone una máquina de
 * estados simple (idle / typing / loading / results / empty / quota_exceeded)
 * junto con las coincidencias.
 *
 * Por defecto consulta la API REAL (`searchDrugs`); se puede inyectar otra
 * fuente vía `searchFn` (p. ej. `searchMockDrugs` para el verificador de
 * interacciones) sin tocar la UI.
 *
 * Cuando la API responde con HTTP 429, el estado pasa a `quota_exceeded` y se
 * expone `quotaError` con los detalles para que la UI muestre el aviso.
 *
 * Filtros clínicos: cuando se pasa `filters` en las opciones y no se inyecta
 * una fuente personalizada, el hook construye internamente un wrapper de
 * `searchDrugs` que propaga los filtros activos a los query params. Las fuentes
 * inyectadas (mock) no reciben filtros, ya que no los soportan.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { QuotaExceededError } from "@medex/types";
import type { DrugSearchResult } from "@/lib/drug-match";
import { searchDrugs, type SearchFilters } from "@/lib/drug-api";

/** Estados posibles de una búsqueda en curso. */
export type SearchStatus =
  | "idle"
  | "typing"
  | "loading"
  | "results"
  | "empty"
  | "quota_exceeded";

/** Retorno del hook `useDrugSearch`. */
export interface UseDrugSearchResult {
  /** Estado actual de la máquina de búsqueda. */
  status: SearchStatus;
  /** Coincidencias listas para render (máx. `limit`), con su contexto de match. */
  results: DrugSearchResult[];
  /** Datos del error de cuota, presentes cuando `status === "quota_exceeded"`. */
  quotaError: QuotaExceededError | null;
}

/** Función que resuelve un término de búsqueda a una lista de resultados. */
export type DrugSearchFn = (query: string) => Promise<DrugSearchResult[]>;

/** Opciones del hook. */
export interface UseDrugSearchOptions {
  /** Retraso del debounce en ms (por defecto 150). */
  debounceMs?: number;
  /** Máximo de resultados a devolver (por defecto 8). */
  limit?: number;
  /**
   * Fuente de búsqueda. Por defecto la API REAL (`searchDrugs`); inyectable para
   * usar el dataset mock (p. ej. en el verificador de interacciones).
   * Las fuentes inyectadas no reciben los filtros clínicos (no los soportan).
   */
  searchFn?: DrugSearchFn;
  /**
   * Filtros clínicos activos que se propagan a `searchDrugs` (la API real).
   * Solo se aplican cuando NO se inyecta una fuente personalizada.
   * Al cambiar cualquier filtro se re-ejecuta la búsqueda con el mismo debounce.
   */
  filters?: SearchFilters;
  /**
   * Clave de recarga: al cambiar su valor, re-ejecuta la búsqueda con el MISMO
   * término (sin que el usuario teclee). Se usa para reintentar tras renovar la
   * cuota vía CAPTCHA step-up. Cualquier valor distinto al anterior fuerza el retry.
   */
  reloadKey?: number;
}

/**
 * Comprueba si un error lanzado es un error de cuota agotada de la API.
 *
 * @param error el error capturado en el catch
 * @returns `true` si es un error de cuota con datos adjuntos
 */
function isQuotaError(
  error: unknown,
): error is Error & { quotaError: QuotaExceededError } {
  return (
    error instanceof Error &&
    error.message === "quota_exceeded" &&
    "quotaError" in error
  );
}

/**
 * Busca fármacos a partir de un término, con debounce y cancelación segura.
 *
 * @param query término de búsqueda controlado por el componente
 * @param options configuración opcional (debounce, límite, fuente de búsqueda, filtros)
 * @returns estado de la búsqueda, las coincidencias acotadas y el error de cuota
 */
export function useDrugSearch(
  query: string,
  options: UseDrugSearchOptions = {},
): UseDrugSearchResult {
  const { debounceMs = 150, limit = 8, searchFn, filters, reloadKey = 0 } = options;

  const [status, setStatus] = useState<SearchStatus>("idle");
  const [results, setResults] = useState<DrugSearchResult[]>([]);
  const [quotaError, setQuotaError] = useState<QuotaExceededError | null>(null);

  // Identificador de la petición vigente: descarta respuestas obsoletas
  // (race conditions cuando el usuario teclea rápido).
  const requestId = useRef(0);

  // Serializar los filtros a una cadena estable para la dependencia del efecto,
  // evitando re-renders infinitos por referencias de objeto distintas entre renders.
  const filtersKey = JSON.stringify(filters ?? null);

  /**
   * Fuente de búsqueda efectiva:
   * - Si el llamador inyectó una `searchFn` personalizada (mock), la usamos tal cual.
   * - Si no, construimos un closure sobre `searchDrugs` que propaga los filtros activos.
   *
   * `useMemo` estabiliza la referencia cuando `filtersKey` no cambia, evitando que el
   * `useEffect` se re-dispare por recreación de la función en cada render.
   */
  const effectiveSearchFn: DrugSearchFn = useMemo(() => {
    if (searchFn !== undefined) {
      return searchFn;
    }
    // Parsear desde la clave para obtener una referencia estable.
    const activeFilters =
      (JSON.parse(filtersKey) as SearchFilters | null) ?? undefined;
    return (q: string) => searchDrugs(q, undefined, activeFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchFn, filtersKey]);

  useEffect(() => {
    const trimmed = query.trim();

    // Sin término: volvemos a reposo y limpiamos resultados.
    if (trimmed.length === 0) {
      requestId.current += 1;
      setStatus("idle");
      setResults([]);
      setQuotaError(null);
      return;
    }

    // Mientras corre el debounce, indicamos "typing" (sin spinner aún).
    setStatus("typing");

    const currentRequest = ++requestId.current;
    const timer = setTimeout(() => {
      setStatus("loading");

      effectiveSearchFn(trimmed)
        .then((matches) => {
          // Descarta respuestas de peticiones ya superadas.
          if (currentRequest !== requestId.current) {
            return;
          }
          setQuotaError(null);
          const limited = matches.slice(0, limit);
          setResults(limited);
          setStatus(limited.length > 0 ? "results" : "empty");
        })
        .catch((error: unknown) => {
          if (currentRequest !== requestId.current) {
            return;
          }

          // Cuota agotada: estado específico con datos del error.
          if (isQuotaError(error)) {
            setQuotaError(error.quotaError);
            setResults([]);
            setStatus("quota_exceeded");
            return;
          }

          // La fuente real ya degrada errores a []; este catch cubre fuentes
          // inyectadas que sí rechacen. Se trata como "sin resultados" para no
          // romper la UI.
          setQuotaError(null);
          setResults([]);
          setStatus("empty");
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
    // `reloadKey` en deps: al cambiar, fuerza el retry con el mismo término (post-CAPTCHA).
  }, [query, debounceMs, limit, effectiveSearchFn, reloadKey]);

  return { status, results, quotaError };
}
