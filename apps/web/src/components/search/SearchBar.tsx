"use client";

/**
 * SearchBar — buscador principal de la home search-first de Edubba.
 *
 * Input grande con lupa y placeholder dinámico, más acciones multimodales (voz,
 * código de barras y filtros clínicos). Busca el dataset mock con debounce de
 * 150ms por nombre genérico, marca, enfermedad/indicación, código ATC, DIGEMID y
 * clase, y muestra un dropdown accesible (combobox/listbox) con badge del tipo de
 * coincidencia, navegación por teclado, skeleton de carga y estado vacío.
 *
 * El botón de filtros (ícono Filter) vive dentro del input a la derecha de los
 * íconos de micrófono/escáner. Al hacer click despliega un panel popover con los
 * tres toggles clínicos. El badge numérico en el botón indica cuántos filtros están
 * activos. Cierra con Esc o click fuera.
 *
 * Diseño "Clinical Minimal": superficies oscuras, acento teal, foco visible.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { Filter, Mic, MicOff, ScanLine, Search } from "lucide-react";
import type { QuotaExceededError } from "@medex/types";
import { useDrugSearch, type DrugSearchFn } from "@/hooks/useDrugSearch";
import type { SearchFilters } from "@/lib/drug-api";
import { useRotatingPlaceholder } from "@/hooks/useRotatingPlaceholder";
import { useVoiceSearch } from "@/hooks/useVoiceSearch";
import type { DrugMatchType, DrugSearchResult, MockDrug } from "@/lib/mock-drugs";
import { HighlightedText } from "./HighlightedText";
import { BarcodeScanner } from "./BarcodeScanner";

// ---------------------------------------------------------------------------
// Definición de los filtros para el panel popover
// ---------------------------------------------------------------------------

/** Configuración estática de cada filtro del panel. */
interface FilterDef {
  key: keyof SearchFilters;
  label: string;
  /** Descripción accesible completa del filtro. */
  ariaLabel: string;
  /** Clases Tailwind para el indicador del dot cuando está activo. */
  dotActiveClass: string;
}

const FILTER_DEFS: readonly FilterDef[] = [
  {
    key: "essential",
    label: "Esencial OMS",
    ariaLabel: "Filtro: sólo medicamentos de la lista esencial de la OMS",
    dotActiveClass: "bg-primary",
  },
  {
    key: "nti",
    label: "Margen estrecho",
    ariaLabel:
      "Filtro: sólo fármacos de margen terapéutico estrecho (NTI), requieren monitoreo de dosis",
    dotActiveClass: "bg-severity-mild",
  },
  {
    key: "psychotropic",
    label: "Psicofármaco",
    ariaLabel:
      "Filtro: sólo psicofármacos (ansiolíticos, antidepresivos, antipsicóticos)",
    dotActiveClass: "bg-primary",
  },
] as const;

// ---------------------------------------------------------------------------
// Props y constantes
// ---------------------------------------------------------------------------

/** Props de `SearchBar`. */
export interface SearchBarProps {
  /** Valor inicial del input (p. ej. desde un chip "reciente"). */
  initialQuery?: string;
  /** Callback cuando se selecciona un fármaco del autocompletado. */
  onSelect?: (drug: MockDrug) => void;
  /**
   * Si es `true`, limpia el input tras `onSelect` en lugar de rellenarlo con el
   * genérico. Útil cuando el buscador AGREGA elementos a una lista (p. ej. el
   * verificador de interacciones). Por defecto `false` (comportamiento clásico).
   */
  clearOnSelect?: boolean;
  /**
   * Fuente de búsqueda. Si se omite, el hook usa la API REAL (`searchDrugs`).
   * Se inyecta el dataset mock en contextos como el verificador de interacciones.
   */
  searchFn?: DrugSearchFn;
  /**
   * Callback invocado cuando la API devuelve HTTP 429 (cuota diaria agotada).
   * La UI padre puede mostrar un aviso de upgrade.
   */
  onQuotaExceeded?: (error: QuotaExceededError) => void;
  /**
   * Filtros clínicos activos controlados por el padre (HomeSearch).
   * Al cambiar, el hook re-ejecuta la búsqueda automáticamente.
   */
  filters?: SearchFilters;
  /**
   * Callback para que el botón de filtros del SearchBar actualice el estado
   * de filtros en el padre (HomeSearch). Si se omite, el botón no se muestra.
   */
  onFiltersChange?: (key: keyof SearchFilters, value: boolean) => void;
  /**
   * Clave de recarga: al cambiar su valor, re-ejecuta la búsqueda con el término
   * actual del input. La usa el padre para reintentar tras renovar la cuota con el
   * CAPTCHA step-up (sin que el usuario tenga que volver a teclear).
   */
  reloadKey?: number;
}

/** Número de filas del skeleton de carga. */
const SKELETON_ROWS = 4;

/** Etiqueta y estilo del badge según el campo donde coincidió la búsqueda. */
const MATCH_BADGE: Record<DrugMatchType, { label: string; className: string }> = {
  generic: { label: "Genérico", className: "bg-surface text-text-muted" },
  brand: { label: "Marca", className: "bg-surface text-text-muted" },
  indication: { label: "Enfermedad", className: "bg-primary/15 text-primary" },
  atc: { label: "ATC", className: "bg-surface text-text-muted" },
  digemid: { label: "DIGEMID", className: "bg-surface text-text-muted" },
  class: { label: "Clase", className: "bg-surface text-text-muted" },
};

// ---------------------------------------------------------------------------
// Subcomponentes
// ---------------------------------------------------------------------------

/**
 * Renderiza la línea de contexto de un resultado: muestra dónde coincidió la
 * búsqueda (marca, enfermedad, código…) con el término resaltado.
 *
 * @param result resultado de búsqueda con su contexto de match
 * @param query término actual, para el resaltado
 * @returns el subtítulo contextual del resultado
 */
function ResultContext({
  result,
  query,
}: {
  result: DrugSearchResult;
  query: string;
}): JSX.Element {
  const { drug, matchType, matchText, matchCountry } = result;
  const drugClass = drug.drug_class ?? "Sin clase registrada";

  switch (matchType) {
    case "brand":
      return (
        <>
          Marca <HighlightedText text={matchText} query={query} />
          {matchCountry ? ` (${matchCountry})` : ""} · {drugClass}
        </>
      );
    case "indication":
      return (
        <>
          Indicación: <HighlightedText text={matchText} query={query} />
        </>
      );
    case "atc":
      return (
        <>
          ATC <HighlightedText text={matchText} query={query} /> · {drugClass}
        </>
      );
    case "digemid":
      return (
        <>
          DIGEMID <HighlightedText text={matchText} query={query} /> · {drugClass}
        </>
      );
    case "class":
      return <HighlightedText text={matchText} query={query} />;
    case "generic":
    default:
      return (
        <>
          {drugClass}
          {drug.atc_code ? ` · ATC ${drug.atc_code}` : ""}
        </>
      );
  }
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Buscador de fármacos con autocompletado accesible, multi-campo y filtros clínicos.
 *
 * El botón Filter (a la derecha de Mic/Scan) abre un panel popover con los tres
 * toggles clínicos. El estado de filtros lo controla el padre (HomeSearch) vía
 * `filters` + `onFiltersChange`. Si `onFiltersChange` no se provee, el botón de
 * filtros no se renderiza (compatible con usos sin filtros como el verificador de
 * interacciones).
 *
 * @param props valor inicial, callbacks y filtros activos
 * @returns el campo de búsqueda con su dropdown de resultados y panel de filtros
 */
export function SearchBar({
  initialQuery = "",
  onSelect,
  clearOnSelect = false,
  searchFn,
  onQuotaExceeded,
  filters,
  onFiltersChange,
  reloadKey,
}: SearchBarProps): JSX.Element {
  const [query, setQuery] = useState(initialQuery);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  // `mounted` evita el desajuste de hidratación: en el server y en el PRIMER
  // render del cliente vale false, así el botón de voz/escáner (que dependen de
  // APIs del navegador) se renderiza igual en ambos. Tras montar pasa a true.
  const [mounted, setMounted] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const optionIdPrefix = useId();
  const filterPanelId = useId();

  const { status, results, quotaError } = useDrugSearch(query, {
    searchFn,
    filters,
    reloadKey,
  });
  const placeholder = useRotatingPlaceholder({ enabled: query.trim().length === 0 });

  // Notifica al padre cuando la cuota se agota (una sola vez por evento).
  useEffect(() => {
    if (status === "quota_exceeded" && quotaError) {
      onQuotaExceeded?.(quotaError);
    }
  }, [status, quotaError, onQuotaExceeded]);

  const showLoading = status === "loading" || status === "typing";
  const showResults = status === "results" && results.length > 0;
  const showEmpty = status === "empty";
  const dropdownOpen =
    isOpen && query.trim().length > 0 && (showLoading || showResults || showEmpty);

  // Cuenta de filtros activos para el badge del botón.
  const activeFilterCount = filters
    ? Object.values(filters).filter(Boolean).length
    : 0;

  /** Actualiza el término y reabre el dropdown al teclear. */
  const handleChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setQuery(event.target.value);
    setIsOpen(true);
    setActiveIndex(-1);
  }, []);

  /**
   * Selecciona un fármaco: por defecto rellena el input con el genérico; si
   * `clearOnSelect` es `true`, lo limpia (modo "agregar a una lista"). En ambos
   * casos cierra el dropdown y notifica vía `onSelect`.
   */
  const handleSelect = useCallback(
    (drug: MockDrug) => {
      setQuery(clearOnSelect ? "" : drug.generic_name);
      setIsOpen(false);
      setActiveIndex(-1);
      onSelect?.(drug);
      inputRef.current?.focus();
    },
    [onSelect, clearOnSelect],
  );

  /** Navegación por teclado: ↑/↓ mueve, Enter selecciona, Esc cierra. */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        setActiveIndex(-1);
        return;
      }

      if (!showResults) {
        return;
      }

      if (event.key === "ArrowDown") {
        event.preventDefault();
        setIsOpen(true);
        setActiveIndex((prev) => (prev + 1) % results.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setIsOpen(true);
        setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
      } else if (event.key === "Enter") {
        // Enter sin flechas → toma el primer resultado; con flechas → el activo.
        event.preventDefault();
        const result = activeIndex >= 0 ? results[activeIndex] : results[0];
        if (result) {
          handleSelect(result.drug);
        }
      }
    },
    [showResults, results, activeIndex, handleSelect],
  );

  /**
   * Aplica un término externo (voz o escáner) al buscador: rellena el input,
   * abre el dropdown y enfoca, disparando la búsqueda real existente.
   */
  const applyExternalTerm = useCallback((term: string) => {
    setQuery(term);
    setIsOpen(true);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }, []);

  // Búsqueda por voz (Web Speech API, es-PE). Al obtener el transcript final
  // rellena el input y dispara la búsqueda real.
  const voice = useVoiceSearch({ onResult: applyExternalTerm });

  /** Alterna la escucha de voz: inicia si está en reposo, detiene si escucha. */
  const handleVoiceClick = useCallback(() => {
    if (voice.status === "idle") {
      voice.start();
    } else {
      voice.stop();
    }
  }, [voice]);

  /** Abre el modal del escáner de código de barras. */
  const handleScanClick = useCallback(() => {
    setScannerOpen(true);
  }, []);

  /** Alterna el panel de filtros; cierra el dropdown de resultados al abrir. */
  const handleFilterToggle = useCallback(() => {
    setFilterPanelOpen((prev) => {
      if (!prev) {
        // Al abrir el panel de filtros, cerramos el dropdown de resultados para
        // evitar que ambos paneles se superpongan.
        setIsOpen(false);
      }
      return !prev;
    });
  }, []);

  // Cierra el panel de filtros al presionar Esc o hacer click fuera.
  useEffect(() => {
    if (!filterPanelOpen) return;

    const handleKeyUp = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setFilterPanelOpen(false);
        filterBtnRef.current?.focus();
      }
    };

    const handleClickOutside = (event: MouseEvent): void => {
      const target = event.target as Node;
      const btnEl = filterBtnRef.current;
      const panelEl = filterPanelRef.current;
      if (
        btnEl && !btnEl.contains(target) &&
        panelEl && !panelEl.contains(target)
      ) {
        setFilterPanelOpen(false);
      }
    };

    document.addEventListener("keyup", handleKeyUp);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keyup", handleKeyUp);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [filterPanelOpen]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Soporte de cámara/voz: solo tras montar (evita mismatch de hidratación).
  const cameraSupported =
    mounted && typeof navigator !== "undefined" && Boolean(navigator.mediaDevices);
  const voiceSupported = mounted && voice.isSupported;

  const voiceListening = voice.status === "listening";
  const voiceProcessing = voice.status === "processing";

  const activeOptionId =
    activeIndex >= 0 ? `${optionIdPrefix}-${activeIndex}` : undefined;

  // Decide si mostrar el botón de filtros: solo si el padre provee onFiltersChange.
  const showFilterButton = onFiltersChange !== undefined;

  return (
    <div className="relative w-full">
      {/* Caja de entrada */}
      <div className="flex items-center gap-1 rounded-2xl border border-border bg-surface px-3 py-2 shadow-lg transition-colors focus-within:border-primary sm:gap-2 sm:px-4">
        <Search
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-text-muted"
        />

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          // --- ARIA combobox ---
          role="combobox"
          aria-label="Buscar por medicamento, marca, enfermedad, código ATC o DIGEMID"
          aria-expanded={dropdownOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          autoComplete="off"
          spellCheck={false}
          className="h-11 w-full bg-transparent font-display text-lg text-text placeholder:text-text-muted focus:outline-none"
        />

        {/* Acción: voz (Web Speech API, es-PE). Táctil ≥44px. */}
        {voiceSupported ? (
          <button
            type="button"
            onClick={handleVoiceClick}
            aria-pressed={voiceListening}
            aria-label={
              voiceListening
                ? "Detener búsqueda por voz"
                : voiceProcessing
                  ? "Procesando voz"
                  : "Buscar por voz"
            }
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              voiceListening
                ? "bg-primary/15 text-primary"
                : "text-text-muted hover:bg-surface-elevated hover:text-text"
            }`}
          >
            <Mic
              aria-hidden="true"
              // `motion-safe`: el pulso respeta `prefers-reduced-motion`.
              className={`h-5 w-5 ${voiceListening ? "motion-safe:animate-pulse" : ""}`}
            />
          </button>
        ) : (
          <button
            type="button"
            disabled
            aria-disabled="true"
            aria-label="Búsqueda por voz no disponible en este navegador"
            className="flex h-11 w-11 shrink-0 cursor-not-allowed items-center justify-center rounded-xl text-text-muted/40"
          >
            <MicOff aria-hidden="true" className="h-5 w-5" />
          </button>
        )}

        {/* Acción: código de barras (ZXing). Oculto si no hay cámara. */}
        {cameraSupported && (
          <button
            type="button"
            onClick={handleScanClick}
            aria-label="Escanear código de barras"
            aria-haspopup="dialog"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ScanLine aria-hidden="true" className="h-5 w-5" />
          </button>
        )}

        {/* Acción: filtros clínicos. Solo visible si el padre gestiona filtros. */}
        {showFilterButton && (
          <button
            ref={filterBtnRef}
            type="button"
            onClick={handleFilterToggle}
            aria-label={
              activeFilterCount > 0
                ? `Filtros clínicos (${activeFilterCount} activo${activeFilterCount !== 1 ? "s" : ""})`
                : "Filtros clínicos"
            }
            aria-expanded={filterPanelOpen}
            aria-haspopup="true"
            aria-controls={filterPanelId}
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              filterPanelOpen || activeFilterCount > 0
                ? "bg-primary/15 text-primary"
                : "text-text-muted hover:bg-surface-elevated hover:text-text"
            }`}
          >
            <Filter aria-hidden="true" className="h-5 w-5" />
            {/* Badge numérico de filtros activos */}
            {activeFilterCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold leading-none text-background"
              >
                {activeFilterCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Feedback de voz: transcript parcial / error (cortés con lectores). */}
      {(voiceListening || voiceProcessing || voice.error) && (
        <p
          role="status"
          aria-live="polite"
          className="mt-2 px-1 text-sm text-text-muted"
        >
          {voice.error
            ? voice.error
            : voiceListening
              ? voice.interimTranscript
                ? `«${voice.interimTranscript}»`
                : "Escuchando…"
              : "Procesando…"}
        </p>
      )}

      {/* Modal del escáner de código de barras */}
      <BarcodeScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={applyExternalTerm}
      />

      {/* Panel popover de filtros clínicos */}
      {filterPanelOpen && showFilterButton && filters && onFiltersChange && (
        <div
          ref={filterPanelRef}
          id={filterPanelId}
          role="group"
          aria-label="Filtros de búsqueda clínica"
          className="absolute right-0 top-full z-20 mt-2 w-64 overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xl"
        >
          <div className="px-4 py-3">
            <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
              Filtros clínicos
            </p>
          </div>
          <div className="divide-y divide-border border-t border-border">
            {FILTER_DEFS.map((def) => {
              const isActive = filters[def.key] === true;
              return (
                <label
                  key={def.key}
                  className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-surface"
                >
                  <div className="flex items-center gap-2.5">
                    {/* Dot indicador */}
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full transition-colors ${
                        isActive ? def.dotActiveClass : "bg-text-muted/30"
                      }`}
                    />
                    <span className="text-sm text-text">{def.label}</span>
                  </div>
                  {/* Toggle switch accesible */}
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={() => {
                      onFiltersChange(def.key, !isActive);
                    }}
                    aria-label={def.ariaLabel}
                    className="h-4 w-4 shrink-0 cursor-pointer accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </label>
              );
            })}
          </div>
          {/* Indicador de filtros activos al pie */}
          <div className="border-t border-border px-4 py-2.5">
            <p
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="text-xs text-text-muted"
            >
              {activeFilterCount === 0
                ? "Sin filtros activos"
                : `${activeFilterCount} filtro${activeFilterCount !== 1 ? "s" : ""} activo${activeFilterCount !== 1 ? "s" : ""}`}
            </p>
          </div>
        </div>
      )}

      {/* Dropdown de autocompletado */}
      {dropdownOpen && (
        <div className="absolute left-0 right-0 top-full z-10 mt-2 overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xl">
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Resultados de búsqueda"
            className="max-h-80 overflow-y-auto py-2"
          >
            {/* Estado: cargando → skeleton */}
            {showLoading &&
              Array.from({ length: SKELETON_ROWS }).map((_, index) => (
                <li
                  key={`skeleton-${index}`}
                  aria-hidden="true"
                  className="px-4 py-2"
                >
                  <div className="h-4 w-1/2 animate-pulse rounded bg-surface" />
                  <div className="mt-2 h-3 w-3/4 animate-pulse rounded bg-surface" />
                </li>
              ))}

            {/* Estado: con resultados */}
            {showResults &&
              results.map((result, index) => {
                const isActive = index === activeIndex;
                const badge = MATCH_BADGE[result.matchType];
                return (
                  <li
                    key={result.drug.id}
                    id={`${optionIdPrefix}-${index}`}
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(event) => {
                      // Evita el blur del input antes del click.
                      event.preventDefault();
                      handleSelect(result.drug);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                    className={`flex cursor-pointer items-start justify-between gap-3 px-4 py-2 transition-colors ${
                      isActive ? "bg-surface" : "hover:bg-surface"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-display text-base text-text">
                          {result.matchType === "generic" ? (
                            <HighlightedText text={result.drug.generic_name} query={query} />
                          ) : (
                            result.drug.generic_name
                          )}
                        </span>
                        {/* Flags clínicos (si el fármaco real los trae). */}
                        {result.drug.is_essential_who && (
                          <span
                            title="Medicamento esencial (lista OMS)"
                            className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary"
                          >
                            Esencial OMS
                          </span>
                        )}
                        {result.drug.therapeutic_margin_narrow && (
                          <span
                            title="Margen terapéutico estrecho: requiere ajuste/monitoreo de dosis"
                            className="shrink-0 rounded bg-severity-mild/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-severity-mild"
                          >
                            Margen estrecho
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-sm text-text-muted">
                        <ResultContext result={result} query={query} />
                      </div>
                    </div>

                    {/* Badge del tipo de coincidencia */}
                    <span
                      className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </li>
                );
              })}

            {/* Estado: sin resultados (con sugerencia + nudge de feedback) */}
            {showEmpty && (
              <li
                role="option"
                aria-selected={false}
                aria-disabled="true"
                className="px-4 py-3 text-sm text-text-muted"
              >
                Sin resultados para «{query.trim()}». Prueba con el nombre
                genérico, la marca o el código. ¿Falta un fármaco? Repórtalo con
                el botón de comentarios (abajo a la derecha).
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
