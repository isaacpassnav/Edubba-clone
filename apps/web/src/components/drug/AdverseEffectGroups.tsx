/**
 * AdverseEffectGroups — efectos adversos ESTRUCTURADOS (modelo CIMA).
 *
 * Renderiza la jerarquía de la ficha técnica 4.8: agrupa por sistema/órgano y,
 * dentro de cada grupo, lista los efectos con su FRECUENCIA (badge) y una marca
 * de GRAVEDAD independiente (icono + texto, color-no-único para accesibilidad).
 *
 * Se usa cuando el fármaco tiene `adverse_effect_groups`; si no, la ficha cae al
 * componente plano `AdverseEffectsList` (data legacy).
 */

import { AlertOctagon } from "lucide-react";
import type {
  AdverseEffectFrequency,
  AdverseEffectGroup,
} from "@medex/types";

/** Props de `AdverseEffectGroups`. */
export interface AdverseEffectGroupsProps {
  /** Grupos de efectos adversos por sistema/órgano. */
  groups: AdverseEffectGroup[];
}

/** Etiqueta en español de cada frecuencia (convención CIMA/CIOMS). */
const FREQUENCY_LABEL: Record<AdverseEffectFrequency, string> = {
  muy_frecuente: "Muy frecuente",
  frecuente: "Frecuente",
  poco_frecuente: "Poco frecuente",
  rara: "Rara",
  muy_rara: "Muy rara",
  desconocida: "Frecuencia no conocida",
};

/**
 * Color del badge según la frecuencia (más frecuente = más visible).
 * Mantiene contraste suficiente en modo oscuro.
 */
const FREQUENCY_CLASS: Record<AdverseEffectFrequency, string> = {
  muy_frecuente: "bg-primary/15 text-primary",
  frecuente: "bg-primary/10 text-primary",
  poco_frecuente: "bg-surface-elevated text-text-muted",
  rara: "bg-surface-elevated text-text-muted",
  muy_rara: "bg-surface-elevated text-text-muted",
  desconocida: "bg-surface-elevated text-text-muted",
};

/**
 * Lista de efectos adversos agrupados por sistema/órgano.
 *
 * @param props grupos de efectos adversos
 * @returns los grupos con sus efectos, frecuencia y marca de gravedad
 */
export function AdverseEffectGroups({
  groups,
}: AdverseEffectGroupsProps): JSX.Element {
  return (
    <div className="space-y-5">
      {groups.map((group, gi) => (
        <div key={`${group.system}-${gi}`}>
          {/* Encabezado de sistema/órgano */}
          <h3 className="mb-2 text-sm font-semibold text-text">
            {group.system}
          </h3>
          <ul className="space-y-1.5">
            {group.effects.map((effect, ei) => (
              <li
                key={`${gi}-${ei}`}
                className="flex items-start gap-2 text-sm text-text-muted"
              >
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    effect.serious ? "bg-severity-severe" : "bg-text-muted"
                  }`}
                />
                {/* Texto + badges fluyen en una misma columna (min-w-0 permite el
                    wrap del texto largo sin empujar al bullet a su propia línea). */}
                <div className="min-w-0 flex-1">
                  <span className={effect.serious ? "text-text" : undefined}>
                    {effect.description}
                  </span>{" "}
                  {/* Badge de frecuencia (inline, alineado con el texto) */}
                  <span
                    className={`ml-0.5 inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 align-middle text-xs font-medium ${FREQUENCY_CLASS[effect.frequency]}`}
                  >
                    {FREQUENCY_LABEL[effect.frequency]}
                  </span>
                  {/* Marca de gravedad (independiente de la frecuencia) */}
                  {effect.serious && (
                    <span className="ml-1 inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-severity-severe/15 px-2 py-0.5 align-middle text-xs font-medium text-severity-severe">
                      <AlertOctagon aria-hidden="true" className="h-3 w-3" />
                      Grave
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
