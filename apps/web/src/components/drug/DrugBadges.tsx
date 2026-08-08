/**
 * DrugBadges — distintivos del encabezado de la ficha de medicamento.
 *
 * Muestra los indicadores "Esencial OMS" y "Margen terapéutico estrecho"
 * cuando aplican. El margen estrecho usa un acento ámbar (severity.mild) por
 * su relevancia de seguridad. Cada badge combina icono + texto (color-no-único).
 */

import { AlertTriangle, ShieldCheck } from "lucide-react";

/** Props de `DrugBadges`. */
export interface DrugBadgesProps {
  /** Si el fármaco está en la lista de medicamentos esenciales de la OMS. */
  isEssentialWho: boolean;
  /** Si el fármaco tiene margen terapéutico estrecho. */
  therapeuticMarginNarrow: boolean;
}

/**
 * Fila de distintivos del fármaco.
 *
 * @param props flags de "esencial OMS" y "margen estrecho"
 * @returns los badges aplicables, o `null` si no hay ninguno
 */
export function DrugBadges({
  isEssentialWho,
  therapeuticMarginNarrow,
}: DrugBadgesProps): JSX.Element | null {
  if (!isEssentialWho && !therapeuticMarginNarrow) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {isEssentialWho && (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary">
          <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
          Esencial OMS
        </span>
      )}

      {therapeuticMarginNarrow && (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-severity-mild/15 px-2.5 py-1 text-xs font-medium text-severity-mild">
          <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
          Margen terapéutico estrecho
        </span>
      )}
    </div>
  );
}
