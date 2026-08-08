/**
 * AdverseEffectsList — efectos adversos agrupados por clasificación.
 *
 * Agrupa los `AdverseEffect` en común / raro / grave. El grupo "grave" usa el
 * acento `severity.severe` con un icono de alerta, comunicando la gravedad con
 * color MÁS texto e icono (color-no-único).
 */

import { AlertOctagon } from "lucide-react";
import type { AdverseEffect, AdverseEffectClass } from "@medex/types";

/** Props de `AdverseEffectsList`. */
export interface AdverseEffectsListProps {
  /** Efectos adversos a clasificar y mostrar. */
  effects: AdverseEffect[];
}

/** Orden y etiqueta en español de cada clasificación. */
const CLASS_ORDER: readonly AdverseEffectClass[] = ["common", "rare", "serious"];

/** Etiqueta de cada grupo de clasificación. */
const CLASS_LABEL: Record<AdverseEffectClass, string> = {
  common: "Comunes",
  rare: "Raros",
  serious: "Graves",
};

/**
 * Lista de efectos adversos agrupados por clasificación.
 *
 * @param props efectos adversos
 * @returns los grupos de efectos (común/raro/grave) con sus acentos
 */
export function AdverseEffectsList({ effects }: AdverseEffectsListProps): JSX.Element {
  return (
    <div className="space-y-5">
      {CLASS_ORDER.map((cls) => {
        const items = effects.filter((effect) => effect.classification === cls);
        if (items.length === 0) {
          return null;
        }

        const isSerious = cls === "serious";

        return (
          <div key={cls}>
            <h3
              className={`mb-2 flex items-center gap-1.5 text-sm font-semibold ${
                isSerious ? "text-severity-severe" : "text-text"
              }`}
            >
              {isSerious && <AlertOctagon aria-hidden="true" className="h-4 w-4" />}
              {CLASS_LABEL[cls]}
            </h3>
            <ul className="space-y-1.5">
              {items.map((effect, index) => (
                <li
                  key={`${cls}-${index}`}
                  className={`flex gap-2 text-sm ${
                    isSerious ? "text-text" : "text-text-muted"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      isSerious ? "bg-severity-severe" : "bg-text-muted"
                    }`}
                  />
                  {effect.description}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
