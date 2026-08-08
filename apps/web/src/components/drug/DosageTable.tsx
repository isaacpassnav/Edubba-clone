/**
 * DosageTable — tabla de dosificación por población de la ficha de medicamento.
 *
 * Renderiza una fila por guía de dosificación con la población, el rango de
 * dosis (dose_min–dose_max + unidad), frecuencia, vía y notas. Es responsive:
 * tabla en pantallas medianas/grandes y tarjetas apiladas en móvil.
 */

import type { DosagePopulation } from "@medex/types";
import type { DosageGuideEntry } from "@/lib/mock-drug-details";

/** Props de `DosageTable`. */
export interface DosageTableProps {
  /** Guías de dosificación a mostrar. */
  guides: DosageGuideEntry[];
}

/** Etiqueta en español por población de dosificación. */
const POPULATION_LABEL: Record<DosagePopulation, string> = {
  adult: "Adultos",
  pediatric: "Pediátrico",
  elderly: "Adulto mayor",
  renal: "Insuficiencia renal",
  hepatic: "Insuficiencia hepática",
};

/**
 * Formatea el rango de dosis a partir de dose_min, dose_max y la unidad.
 *
 * @param guide guía de dosificación
 * @returns texto del rango (p. ej. "500–2550 mg/día") o un guion si no hay datos
 */
function formatDoseRange(guide: DosageGuideEntry): string {
  const { dose_min, dose_max, unit } = guide;

  if (dose_min !== null && dose_max !== null) {
    return dose_min === dose_max
      ? `${dose_min} ${unit}`
      : `${dose_min}–${dose_max} ${unit}`;
  }
  if (dose_min !== null) {
    return `desde ${dose_min} ${unit}`;
  }
  if (dose_max !== null) {
    return `hasta ${dose_max} ${unit}`;
  }
  return "—";
}

/**
 * Tabla de dosificación por población.
 *
 * @param props guías de dosificación
 * @returns la tabla (escritorio) y las tarjetas equivalentes (móvil)
 */
export function DosageTable({ guides }: DosageTableProps): JSX.Element {
  return (
    <>
      {/* --- Tabla en pantallas medianas y grandes --- */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Dosificación por población</caption>
          <thead>
            <tr className="border-b border-border text-left text-text-muted">
              <th scope="col" className="py-2 pr-4 font-medium">Población</th>
              <th scope="col" className="py-2 pr-4 font-medium">Dosis</th>
              <th scope="col" className="py-2 pr-4 font-medium">Frecuencia</th>
              <th scope="col" className="py-2 pr-4 font-medium">Vía</th>
              <th scope="col" className="py-2 font-medium">Notas</th>
            </tr>
          </thead>
          <tbody>
            {guides.map((guide, index) => (
              <tr
                key={`${guide.population}-${index}`}
                className="border-b border-border/60 align-top last:border-0"
              >
                <th scope="row" className="py-3 pr-4 text-left font-medium text-text">
                  {POPULATION_LABEL[guide.population]}
                </th>
                <td className="py-3 pr-4 text-text">{formatDoseRange(guide)}</td>
                <td className="py-3 pr-4 text-text-muted">{guide.frequency ?? "—"}</td>
                <td className="py-3 pr-4 text-text-muted">{guide.route ?? "—"}</td>
                <td className="py-3 text-text-muted">{guide.special_notes ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* --- Tarjetas apiladas en móvil --- */}
      <ul className="space-y-3 sm:hidden">
        {guides.map((guide, index) => (
          <li
            key={`${guide.population}-${index}`}
            className="rounded-xl border border-border bg-surface-elevated p-4"
          >
            <p className="font-display font-medium text-text">
              {POPULATION_LABEL[guide.population]}
            </p>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex gap-2">
                <dt className="text-text-muted">Dosis:</dt>
                <dd className="text-text">{formatDoseRange(guide)}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-text-muted">Frecuencia:</dt>
                <dd className="text-text">{guide.frequency ?? "—"}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-text-muted">Vía:</dt>
                <dd className="text-text">{guide.route ?? "—"}</dd>
              </div>
              {guide.special_notes && (
                <div className="flex gap-2">
                  <dt className="text-text-muted">Notas:</dt>
                  <dd className="text-text">{guide.special_notes}</dd>
                </div>
              )}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
