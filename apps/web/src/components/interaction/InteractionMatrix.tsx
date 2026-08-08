"use client";

/**
 * InteractionMatrix — matriz NxN de severidad de interacciones.
 *
 * Filas y columnas son los fármacos agregados. Cada celda fuera de la diagonal
 * muestra el color de severidad (token `severity.*`) MÁS una etiqueta corta de
 * texto (regla color-no-único). La diagonal va en blanco (mismo fármaco).
 *
 * Se renderiza como `<table>` accesible: encabezados con `scope`, `aria-label`
 * en la tabla y `aria-label` por celda con la severidad legible completa.
 */

import type { InteractionSeverity } from "@medex/types";
import type {
  EvaluatedPair,
  InteractionDrugRef,
} from "@/lib/interactions";

/** Props de `InteractionMatrix`. */
export interface InteractionMatrixProps {
  /** Fármacos agregados (definen filas y columnas, en orden). */
  drugs: InteractionDrugRef[];
  /** Pares evaluados, para resolver la severidad de cada celda. */
  pairs: EvaluatedPair[];
}

/** Etiqueta corta (celda) y etiqueta larga (accesible) por severidad. */
const SEVERITY_CELL: Record<
  InteractionSeverity,
  { short: string; long: string; cellClassName: string }
> = {
  none: { short: "—", long: "Sin interacción", cellClassName: "bg-severity-none/15 text-severity-none" },
  mild: { short: "Leve", long: "Leve", cellClassName: "bg-severity-mild/20 text-severity-mild" },
  moderate: { short: "Mod", long: "Moderada", cellClassName: "bg-severity-moderate/20 text-severity-moderate" },
  severe: { short: "Grave", long: "Grave", cellClassName: "bg-severity-severe/20 text-severity-severe" },
  contraindicated: {
    short: "Contra",
    long: "Contraindicada",
    cellClassName: "bg-severity-contraindicated/25 text-severity-contraindicated",
  },
};

/**
 * Construye un índice de severidad por par de ids (clave ordenada `idA|idB`).
 *
 * @param pairs pares evaluados
 * @returns mapa de clave de par → severidad
 */
function buildSeverityIndex(
  pairs: EvaluatedPair[],
): Map<string, InteractionSeverity> {
  const index = new Map<string, InteractionSeverity>();
  for (const pair of pairs) {
    const key = [pair.drugA.id, pair.drugB.id].sort().join("|");
    index.set(key, pair.severity);
  }
  return index;
}

/**
 * Matriz visual de severidades entre los fármacos agregados.
 *
 * @param props fármacos (ejes) y pares evaluados
 * @returns la tabla NxN accesible de severidades
 */
export function InteractionMatrix({
  drugs,
  pairs,
}: InteractionMatrixProps): JSX.Element {
  const severityIndex = buildSeverityIndex(pairs);

  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <table
        aria-label="Matriz de interacciones entre los fármacos agregados"
        className="w-full border-collapse text-sm"
      >
        <thead>
          <tr>
            {/* Celda de esquina vacía (sticky junto a la cabecera de fila). */}
            <th
              scope="col"
              className="sticky left-0 z-10 bg-background p-2 text-left"
            >
              <span className="sr-only">Fármaco</span>
            </th>
            {drugs.map((drug) => (
              <th
                key={drug.id}
                scope="col"
                className="p-2 text-center font-display text-xs font-medium text-text-muted"
              >
                {drug.generic_name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {drugs.map((rowDrug) => (
            <tr key={rowDrug.id}>
              <th
                scope="row"
                className="sticky left-0 z-10 whitespace-nowrap bg-background p-2 text-left font-display text-xs font-medium text-text-muted"
              >
                {rowDrug.generic_name}
              </th>
              {drugs.map((colDrug) => {
                // Diagonal: mismo fármaco → celda en blanco.
                if (rowDrug.id === colDrug.id) {
                  return (
                    <td
                      key={colDrug.id}
                      aria-hidden="true"
                      className="border border-border bg-background p-2"
                    />
                  );
                }

                const key = [rowDrug.id, colDrug.id].sort().join("|");
                const severity = severityIndex.get(key) ?? "none";
                const cell = SEVERITY_CELL[severity];

                return (
                  <td
                    key={colDrug.id}
                    className="border border-border p-1 text-center"
                    aria-label={`${rowDrug.generic_name} con ${colDrug.generic_name}: ${cell.long}`}
                  >
                    <span
                      className={`inline-flex min-w-[44px] items-center justify-center rounded-md px-2 py-1 text-xs font-medium ${cell.cellClassName}`}
                    >
                      {cell.short}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
