"use client";

/**
 * Ruta `/interacciones` — Verificador de interacciones farmacológicas de Edubba.
 *
 * Permite AGREGAR de 2 a 5 fármacos (vía `SearchBar` con la búsqueda REAL del
 * catálogo completo) y muestra, usando el endpoint REAL
 * `POST /api/drugs/interactions` con interacciones curadas desde la DB:
 *   - chips removibles de los fármacos agregados,
 *   - una matriz NxN de severidad (color + etiqueta corta),
 *   - la lista de pares ordenada por severidad descendente (con `SeverityBadge`,
 *     efecto clínico y manejo),
 *   - y un resumen agregado al pie.
 *
 * El backend devuelve sólo los pares CON interacción conocida; los pares que NO
 * vuelven se muestran como "sin interacción conocida" (severidad `"none"`/—) en
 * la matriz y en la lista. Diseño "Clinical Minimal".
 *
 * AVISO: el set de interacciones críticas es curado y NO exhaustivo. Herramienta
 * de referencia educativa — no reemplaza el criterio clínico.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, FlaskConical, Loader2 } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { EmptyStateNotice } from "@/components/common/EmptyStateNotice";
import type { InteractionPair, InteractionSeverity } from "@medex/types";
import { SearchBar } from "@/components/search/SearchBar";
import { SeverityBadge } from "@/components/drug/SeverityBadge";
import { DrugChip } from "@/components/interaction/DrugChip";
import { InteractionMatrix } from "@/components/interaction/InteractionMatrix";
import { InteractionSummary } from "@/components/interaction/InteractionSummary";
import type {
  EvaluatedPair,
  InteractionCheckSummary,
  InteractionDrugRef,
} from "@/lib/interactions";
import { checkDrugInteractions } from "@/lib/drug-api";
import type { MockDrug } from "@/lib/mock-drugs";

/** Número máximo de fármacos que se pueden comparar a la vez. */
const MAX_DRUGS = 5;
/** Número mínimo de fármacos para poder evaluar interacciones. */
const MIN_DRUGS = 2;

/** Orden de severidad para ordenar los pares de mayor a menor gravedad. */
const SEVERITY_RANK: Record<InteractionSeverity, number> = {
  contraindicated: 4,
  severe: 3,
  moderate: 2,
  mild: 1,
  none: 0,
};

/** Estado del chequeo contra el endpoint real. */
type CheckStatus = "idle" | "loading" | "ready" | "error";

/** Resultado adaptado del endpoint real a las formas que consume la UI. */
interface AdaptedCheck {
  /** Todas las combinaciones (incluidas las `"none"`), para la matriz y la lista. */
  pairs: EvaluatedPair[];
  /** Resumen agregado con la forma que espera `InteractionSummary`. */
  summary: InteractionCheckSummary;
}

/** Chequeo vacío inicial (sin pares ni interacciones). */
const EMPTY_CHECK: AdaptedCheck = {
  pairs: [],
  summary: { total: 0, severe: 0, contraindicated: 0 },
};

/**
 * Construye un índice `idA|idB` (claves ordenadas) → par real, para resolver la
 * severidad/detalle de cada combinación sin importar el orden devuelto por la API.
 *
 * @param pairs pares con interacción conocida devueltos por el endpoint
 * @returns mapa de clave de par → `InteractionPair`
 */
function indexRealPairs(
  pairs: InteractionPair[],
): Map<string, InteractionPair> {
  const index = new Map<string, InteractionPair>();
  for (const pair of pairs) {
    const key = [pair.drug_a_id, pair.drug_b_id].sort().join("|");
    index.set(key, pair);
  }
  return index;
}

/**
 * Adapta la respuesta REAL del endpoint a las formas (`EvaluatedPair[]` +
 * `InteractionCheckSummary`) que consumen `InteractionMatrix`/`InteractionSummary`.
 *
 * Genera TODAS las combinaciones de los fármacos agregados: las presentes en la
 * respuesta toman su severidad/detalle real; las ausentes se marcan como `"none"`
 * (= sin interacción conocida). Los nombres se toman de los fármacos agregados.
 *
 * @param drugs fármacos agregados por el usuario (id + generic_name)
 * @param realPairs pares con interacción devueltos por la API
 * @returns los pares completos y el resumen, ya en las formas de la UI
 */
function adaptCheck(
  drugs: InteractionDrugRef[],
  realPairs: InteractionPair[],
): AdaptedCheck {
  const realIndex = indexRealPairs(realPairs);
  const pairs: EvaluatedPair[] = [];
  let severe = 0;
  let contraindicated = 0;

  for (let i = 0; i < drugs.length; i += 1) {
    for (let j = i + 1; j < drugs.length; j += 1) {
      const drugA = drugs[i];
      const drugB = drugs[j];
      // `noUncheckedIndexedAccess`: i y j son válidos por los límites del bucle,
      // pero comprobamos explícitamente para satisfacer al compilador.
      if (!drugA || !drugB) {
        continue;
      }

      const key = [drugA.id, drugB.id].sort().join("|");
      const real = realIndex.get(key);
      const severity: InteractionSeverity = real?.severity ?? "none";

      if (severity === "severe") {
        severe += 1;
      } else if (severity === "contraindicated") {
        contraindicated += 1;
      }

      pairs.push({
        drugA: { id: drugA.id, generic_name: drugA.generic_name },
        drugB: { id: drugB.id, generic_name: drugB.generic_name },
        severity,
        clinical_effect: real?.clinical_effect ?? null,
        management: real?.management ?? null,
      });
    }
  }

  const total = pairs.filter((p) => p.severity !== "none").length;

  return { pairs, summary: { total, severe, contraindicated } };
}

/**
 * Pantalla del verificador de interacciones.
 *
 * @returns la página `/interacciones`
 */
export default function InteractionsPage(): JSX.Element {
  const [drugs, setDrugs] = useState<InteractionDrugRef[]>([]);
  const [check, setCheck] = useState<AdaptedCheck>(EMPTY_CHECK);
  const [status, setStatus] = useState<CheckStatus>("idle");

  const atMax = drugs.length >= MAX_DRUGS;
  const canEvaluate = drugs.length >= MIN_DRUGS;

  /** Agrega un fármaco a la lista (sin duplicados, hasta el máximo). */
  const addDrug = useCallback((drug: MockDrug) => {
    setDrugs((prev) => {
      if (prev.length >= MAX_DRUGS) {
        return prev;
      }
      if (prev.some((d) => d.id === drug.id)) {
        return prev;
      }
      return [...prev, { id: drug.id, generic_name: drug.generic_name }];
    });
  }, []);

  /** Elimina un fármaco de la lista por su id. */
  const removeDrug = useCallback((id: string) => {
    setDrugs((prev) => prev.filter((d) => d.id !== id));
  }, []);

  // Identificador estable del conjunto actual de ids; evita relanzar el efecto
  // por cambios de referencia del array cuando los ids no cambiaron.
  const drugIdsKey = useMemo(
    () => drugs.map((d) => d.id).join(","),
    [drugs],
  );

  // Chequea las interacciones REALES contra el endpoint cuando hay 2-5 fármacos.
  // Con menos de `MIN_DRUGS` vuelve a reposo. Usa un flag de cancelación para
  // descartar respuestas obsoletas (el usuario agrega/quita rápido).
  useEffect(() => {
    if (!canEvaluate) {
      setStatus("idle");
      setCheck(EMPTY_CHECK);
      return;
    }

    const ids = drugs.map((d) => d.id);
    let cancelled = false;
    setStatus("loading");

    checkDrugInteractions(ids)
      .then((response) => {
        if (cancelled) {
          return;
        }
        setCheck(adaptCheck(drugs, response.pairs));
        setStatus("ready");
      })
      .catch((error: unknown) => {
        // `checkDrugInteractions` ya degrada errores; este catch cubre rechazos
        // inesperados. Se trata como error visible sin romper la UI.
        if (cancelled) {
          return;
        }
        console.error("[Edubba] Chequeo de interacciones rechazado:", error);
        setCheck(EMPTY_CHECK);
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
    // `drugIdsKey` representa el conjunto de ids; `drugs` se usa para los nombres
    // pero su contenido relevante (ids) ya está capturado por la clave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drugIdsKey, canEvaluate]);

  const { pairs, summary } = check;

  // Pares ordenados por severidad descendente (los más graves primero).
  const sortedPairs = useMemo<EvaluatedPair[]>(
    () =>
      [...pairs].sort(
        (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity],
      ),
    [pairs],
  );

  const showResults = canEvaluate && status === "ready";
  const showLoading = canEvaluate && status === "loading";
  const showError = canEvaluate && status === "error";

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Verificador de interacciones
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          Agrega de {MIN_DRUGS} a {MAX_DRUGS} fármacos para evaluar sus
          interacciones farmacológicas.
        </p>

        {/* Nota: set curado, no exhaustivo */}
        <div
          role="note"
          className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text-muted"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-moderate"
          />
          <span>
            Set de interacciones críticas curado — no exhaustivo. Verificá siempre
            con criterio clínico.
          </span>
        </div>

        {/* Buscador para AGREGAR fármacos (búsqueda REAL del catálogo completo) */}
        <section className="mt-6" aria-label="Agregar fármaco">
          {/* Sin `searchFn`: `SearchBar` usa por defecto la API REAL (`searchDrugs`). */}
          <SearchBar onSelect={addDrug} clearOnSelect />
          {atMax && (
            <p className="mt-2 text-xs text-text-muted">
              Has alcanzado el máximo de {MAX_DRUGS} fármacos. Quita uno para
              agregar otro.
            </p>
          )}
        </section>

        {/* Chips de fármacos agregados */}
        {drugs.length > 0 && (
          <section className="mt-4" aria-label="Fármacos agregados">
            <h2 className="sr-only">Fármacos agregados</h2>
            <ul className="flex flex-wrap gap-2">
              {drugs.map((drug) => (
                <li key={drug.id}>
                  <DrugChip
                    genericName={drug.generic_name}
                    onRemove={() => removeDrug(drug.id)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Estado vacío instructivo cuando faltan fármacos */}
        {!canEvaluate && (
          <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
            <FlaskConical
              aria-hidden="true"
              className="h-8 w-8 text-text-muted"
            />
            <p className="text-sm text-text-muted">
              {drugs.length === 0
                ? `Busca y agrega al menos ${MIN_DRUGS} fármacos para comenzar.`
                : `Agrega ${MIN_DRUGS - drugs.length} fármaco más para evaluar las interacciones.`}
            </p>
          </div>
        )}

        {/* Estado de carga del chequeo real */}
        {showLoading && (
          <div
            role="status"
            aria-live="polite"
            className="mt-8 flex items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-6 py-12 text-sm text-text-muted"
          >
            <Loader2
              aria-hidden="true"
              className="h-5 w-5 motion-safe:animate-spin"
            />
            Verificando interacciones…
          </div>
        )}

        {/* Estado de error del chequeo real */}
        {showError && (
          <div
            role="alert"
            className="mt-8 flex items-start gap-2 rounded-2xl border border-severity-severe/40 bg-severity-severe/10 px-6 py-5 text-sm text-text"
          >
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-severity-severe"
            />
            <span>
              No se pudo verificar las interacciones. Revisa tu conexión e
              inténtalo de nuevo quitando y volviendo a agregar un fármaco.
            </span>
          </div>
        )}

        {/* Resultados (≥2 fármacos, chequeo listo) */}
        {showResults && (
          <>
            {/* Sin NINGUNA interacción registrada: aviso estructurado + CTA feedback
                (en vez de un resultado "vacío y seco"). La matriz/lista igual se
                muestran abajo con los pares marcados "sin interacción conocida". */}
            {summary.total === 0 && (
              <div className="mt-8">
                <EmptyStateNotice
                  title="Sin interacciones registradas para esta combinación"
                  description="No encontramos interacciones en nuestro set curado para los fármacos seleccionados. Seguimos ampliándolo y actualizándolo con la evidencia más reciente."
                  clinical
                  feedbackHint="¿Conoces una interacción relevante o tienes una observación? Compártela con el botón de comentarios (abajo a la derecha)."
                />
              </div>
            )}

            {/* Matriz NxN */}
            <section className="mt-8" aria-label="Matriz de interacciones">
              <h2 className="mb-3 font-display text-lg font-semibold text-text">
                Matriz de interacciones
              </h2>
              <InteractionMatrix drugs={drugs} pairs={pairs} />
            </section>

            {/* Lista de pares, ordenada por severidad descendente */}
            <section className="mt-8" aria-label="Detalle de los pares">
              <h2 className="mb-3 font-display text-lg font-semibold text-text">
                Pares evaluados
              </h2>
              <ul className="flex flex-col gap-3">
                {sortedPairs.map((pair) => (
                  <li
                    key={`${pair.drugA.id}|${pair.drugB.id}`}
                    className="rounded-2xl border border-border bg-surface p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-base text-text">
                        {pair.drugA.generic_name}{" "}
                        <span className="text-text-muted">+</span>{" "}
                        {pair.drugB.generic_name}
                      </span>
                      <SeverityBadge severity={pair.severity} />
                    </div>

                    {pair.severity === "none" ? (
                      <p className="mt-2 text-sm text-text-muted">
                        Sin interacción conocida en el set curado.
                      </p>
                    ) : (
                      <dl className="mt-3 space-y-2 text-sm">
                        {pair.clinical_effect && (
                          <div>
                            <dt className="font-medium text-text">
                              Efecto clínico
                            </dt>
                            <dd className="text-text-muted">
                              {pair.clinical_effect}
                            </dd>
                          </div>
                        )}
                        {pair.management && (
                          <div>
                            <dt className="font-medium text-text">Manejo</dt>
                            <dd className="text-text-muted">{pair.management}</dd>
                          </div>
                        )}
                      </dl>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {/* Resumen al pie */}
            <section className="mt-8" aria-label="Resumen">
              <InteractionSummary summary={summary} />
            </section>
          </>
        )}

        {/* Disclaimer */}
        <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
          Herramienta de referencia educativa. No reemplaza criterio clínico.
        </p>
      </main>
    </div>
  );
}
