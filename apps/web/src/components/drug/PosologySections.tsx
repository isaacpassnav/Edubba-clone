/**
 * PosologySections — posología ESTRUCTURADA por población (modelo CIMA).
 *
 * Renderiza una sección por población (Adultos, Niños y adolescentes, Edad
 * avanzada, Insuficiencia renal/hepática…) con su pauta. Se usa cuando el fármaco
 * tiene `posology_sections`; si no, la ficha cae al texto libre `posology`.
 */

import type { PosologySection } from "@medex/types";

/** Props de `PosologySections`. */
export interface PosologySectionsProps {
  /** Secciones de posología por población. */
  sections: PosologySection[];
}

/**
 * Posología desglosada por población.
 *
 * @param props secciones de posología
 * @returns una lista de definición población → pauta
 */
export function PosologySections({
  sections,
}: PosologySectionsProps): JSX.Element {
  return (
    <dl className="space-y-4">
      {sections.map((section, i) => (
        <div key={`${section.population}-${i}`}>
          <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            {section.population}
          </dt>
          <dd className="mt-0.5 whitespace-pre-line text-sm leading-relaxed text-text">
            {section.text}
          </dd>
        </div>
      ))}
    </dl>
  );
}
