/**
 * MonographSection — sección reutilizable de la ficha de medicamento.
 *
 * Encapsula el patrón título (h2) + contenido sobre una superficie del design
 * system "Clinical Minimal". Asocia el título a la región mediante `aria-labelledby`.
 */

import { useId, type ReactNode } from "react";

/** Props de `MonographSection`. */
export interface MonographSectionProps {
  /** Título de la sección (se renderiza como h2). */
  title: string;
  /** Contenido de la sección. */
  children: ReactNode;
}

/**
 * Sección de monografía con encabezado h2 y contenido.
 *
 * @param props título y contenido de la sección
 * @returns la sección semántica (region) con su título
 */
export function MonographSection({ title, children }: MonographSectionProps): JSX.Element {
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border border-border bg-surface p-6"
    >
      <h2
        id={headingId}
        className="mb-4 font-display text-lg font-semibold text-text"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}
