"use client";

/**
 * DrugChip — chip removible de un fármaco agregado al verificador de interacciones.
 *
 * Muestra el nombre genérico y un botón de eliminar accesible (≥44px, con
 * `aria-label` descriptivo). Diseño "Clinical Minimal".
 */

import { X } from "lucide-react";

/** Props de `DrugChip`. */
export interface DrugChipProps {
  /** Nombre genérico del fármaco a mostrar. */
  genericName: string;
  /** Callback al pulsar el botón de eliminar. */
  onRemove: () => void;
}

/**
 * Chip de un fármaco con botón de eliminar.
 *
 * @param props nombre genérico y handler de eliminación
 * @returns el chip removible
 */
export function DrugChip({ genericName, onRemove }: DrugChipProps): JSX.Element {
  return (
    <span className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface-elevated py-1 pl-3 pr-1 text-sm text-text">
      <span className="font-display">{genericName}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Quitar ${genericName} de la lista`}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </span>
  );
}
