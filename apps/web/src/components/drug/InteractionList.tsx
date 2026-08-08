/**
 * InteractionList — lista de interacciones farmacológicas de la ficha.
 *
 * Cada interacción muestra el fármaco implicado (enlazado a su ficha), su
 * `SeverityBadge`, el efecto clínico esperado y la recomendación de manejo.
 */

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { DrugInteractionEntry } from "@/lib/mock-drug-details";
import { SeverityBadge } from "./SeverityBadge";

/** Props de `InteractionList`. */
export interface InteractionListProps {
  /** Interacciones a mostrar. */
  interactions: DrugInteractionEntry[];
}

/**
 * Lista de interacciones con severidad, efecto y manejo.
 *
 * @param props interacciones del fármaco
 * @returns la lista de interacciones, o un mensaje si no hay ninguna
 */
export function InteractionList({ interactions }: InteractionListProps): JSX.Element {
  if (interactions.length === 0) {
    return (
      <p className="text-sm text-text-muted">
        No se registran interacciones relevantes en este mock.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {interactions.map((interaction) => (
        <li
          key={interaction.drug_id}
          className="rounded-xl border border-border bg-surface-elevated p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={`/medicamento/${interaction.drug_id}`}
              className="inline-flex items-center gap-1 font-display font-medium text-text transition-colors hover:text-primary focus-visible:text-primary"
            >
              {interaction.generic_name}
              <ArrowUpRight aria-hidden="true" className="h-4 w-4 text-text-muted" />
            </Link>
            <SeverityBadge severity={interaction.severity} />
          </div>

          <dl className="mt-3 space-y-2 text-sm">
            <div>
              <dt className="font-medium text-text">Efecto clínico</dt>
              <dd className="text-text-muted">{interaction.clinical_effect}</dd>
            </div>
            <div>
              <dt className="font-medium text-text">Manejo</dt>
              <dd className="text-text-muted">{interaction.management}</dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
