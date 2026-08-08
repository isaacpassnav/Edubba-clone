"use client";

/**
 * ShowMore — contenedor colapsable para contenido largo de la ficha.
 *
 * Colapsa su contenido a `collapsedHeight` con un degradado de desvanecido al
 * pie y un botón "Mostrar más / Mostrar menos". El botón SOLO aparece si el
 * contenido realmente desborda la altura colapsada (se mide tras el montaje),
 * por lo que puede envolver secciones de cualquier tamaño sin ensuciar las cortas.
 *
 * Recibe `children` ya renderizados (pueden venir de un Server Component): este
 * wrapper cliente solo gestiona el colapso/expansión.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

/** Props de `ShowMore`. */
export interface ShowMoreProps {
  /** Contenido a colapsar. */
  children: ReactNode;
  /** Altura colapsada en px (default 240). */
  collapsedHeight?: number;
}

/**
 * Contenedor colapsable con botón "Mostrar más".
 *
 * @param props contenido y altura colapsada
 * @returns el contenido, colapsado si excede la altura, con su toggle
 */
export function ShowMore({
  children,
  collapsedHeight = 240,
}: ShowMoreProps): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Mide si el contenido desborda la altura colapsada (tras montar y en resize).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    function measure(): void {
      if (el) setOverflows(el.scrollHeight > collapsedHeight + 8);
    }
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [collapsedHeight, children]);

  return (
    <div>
      <div
        ref={ref}
        className="relative overflow-hidden transition-[max-height] duration-300"
        style={{ maxHeight: expanded ? `${ref.current?.scrollHeight ?? 9999}px` : `${collapsedHeight}px` }}
      >
        {children}
        {/* Degradado de desvanecido al pie cuando está colapsado y desborda. */}
        {!expanded && overflows && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-surface to-transparent" />
        )}
      </div>

      {overflows && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          {expanded ? (
            <>
              Mostrar menos
              <ChevronUp aria-hidden="true" className="h-4 w-4" />
            </>
          ) : (
            <>
              Mostrar más
              <ChevronDown aria-hidden="true" className="h-4 w-4" />
            </>
          )}
        </button>
      )}
    </div>
  );
}
