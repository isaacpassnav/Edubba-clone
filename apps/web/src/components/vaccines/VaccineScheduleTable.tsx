/**
 * VaccineScheduleTable — tabla compacta del calendario de vacunación por edad.
 *
 * Columnas: Momento (age_label) · Dosis (dose_label) · Vía (route) · Intervalo (interval).
 * Misma estética que `VaccinationCalendarBlock` de la ficha de medicamento:
 * overflow-x-auto, min-w-[480px], th scope=col, hover sutil en filas.
 *
 * Accesibilidad:
 *   - Tabla con `aria-label` descriptivo.
 *   - `<caption>` para lectores de pantalla (`sr-only`).
 *   - `th scope="col"` en cada encabezado de columna.
 *   - Filas alternadas con hover visible en modo oscuro y claro.
 *
 * Se usa dentro de `MonographSection` en la ficha de vacuna (/vacunas/[key]).
 * El padre garantiza que `entries` tenga al menos un elemento antes de renderizar.
 */

import type { VaccineScheduleEntry } from "@medex/types";

/** Props de VaccineScheduleTable. */
export interface VaccineScheduleTableProps {
  /** Entradas del calendario a mostrar. El padre garantiza ≥1 elemento. */
  entries: VaccineScheduleEntry[];
}

/**
 * Tabla responsive del esquema PAI para una vacuna específica.
 *
 * Renderiza cuatro columnas: Momento, Dosis, Vía e Intervalo.
 * Las celdas con valor `null` (route, interval) muestran "—" como placeholder
 * para mantener la estructura tabular sin celdas vacías.
 *
 * @param props entradas del calendario de vacunación
 * @returns tabla con overflow responsive, accesibilidad ARIA y estilo Clinical Minimal
 */
export function VaccineScheduleTable({
  entries,
}: VaccineScheduleTableProps): JSX.Element {
  return (
    <div className="overflow-x-auto">
      <table
        className="w-full min-w-[480px] text-left text-sm"
        aria-label="Calendario de vacunación por edad para esta vacuna"
      >
        {/* Descripción para lectores de pantalla */}
        <caption className="sr-only">
          Esquema de vacunación PAI — momentos de aplicación, número de dosis,
          vía de administración e intervalo entre dosis
        </caption>

        <thead>
          <tr className="border-b border-border bg-surface">
            <th
              scope="col"
              className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              Momento
            </th>
            <th
              scope="col"
              className="whitespace-nowrap px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              Dosis
            </th>
            <th
              scope="col"
              className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              Vía
            </th>
            <th
              scope="col"
              className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              Intervalo
            </th>
          </tr>
        </thead>

        <tbody>
          {entries.map((entry) => (
            <tr
              key={entry.id}
              className="border-b border-border last:border-0 transition-colors hover:bg-surface-elevated/50"
            >
              {/* Momento (age_label): texto principal de la fila */}
              <td className="px-3 py-2.5 align-top text-sm text-text">
                {entry.age_label}
              </td>
              {/* Dosis: nowrap para no cortar etiquetas como "1.ª dosis" */}
              <td className="whitespace-nowrap px-3 py-2.5 align-top text-sm text-text-muted">
                {entry.dose_label}
              </td>
              {/* Vía de administración: null → "—" */}
              <td className="px-3 py-2.5 align-top text-sm text-text-muted">
                {entry.route ?? "—"}
              </td>
              {/* Intervalo entre dosis: null → "—" */}
              <td className="px-3 py-2.5 align-top text-sm text-text-muted">
                {entry.interval ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
