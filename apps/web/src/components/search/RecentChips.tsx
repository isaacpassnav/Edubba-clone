"use client";

/**
 * Chips de búsquedas recientes — accesos rápidos bajo el buscador.
 *
 * Se poblan desde el historial local del usuario (`useRecentDrugs`): cada chip
 * representa un fármaco visitado y, al pulsarlo, navega directo a su ficha
 * `/medicamento/{id}`. Si no hay historial todavía, muestra un hint sutil en
 * lugar de la lista. Mantiene el label "Recientes".
 */

import { Clock } from "lucide-react";
import type { RecentDrug } from "@/hooks/useRecentDrugs";

/** Props de `RecentChips`. */
export interface RecentChipsProps {
  /** Fármacos recientes a mostrar como chips (más reciente primero). */
  recents: readonly RecentDrug[];
  /** Callback al seleccionar un chip (recibe el fármaco elegido). */
  onSelect: (drug: RecentDrug) => void;
}

/**
 * Lista de chips de fármacos recientes, o un hint si no hay historial.
 *
 * @param props recientes y callback de selección
 * @returns grupo de chips accesible
 */
export function RecentChips({ recents, onSelect }: RecentChipsProps): JSX.Element {
  const hasRecents = recents.length > 0;

  return (
    <div className="flex flex-col items-center gap-3">
      <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-text-muted">
        <Clock aria-hidden="true" className="h-3.5 w-3.5" />
        Recientes
      </span>

      {hasRecents ? (
        <ul
          className="flex flex-wrap justify-center gap-2"
          aria-label="Fármacos recientes"
        >
          {recents.map((drug) => (
            <li key={drug.id}>
              <button
                type="button"
                onClick={() => onSelect(drug)}
                className="min-h-[44px] rounded-full border border-border bg-surface px-4 py-2 text-sm text-text transition-colors hover:border-primary hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {drug.generic_name}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">
          Tus búsquedas recientes aparecerán aquí
        </p>
      )}
    </div>
  );
}
