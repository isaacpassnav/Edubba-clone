"use client";

/**
 * ReviewerFlagsAccordion — desplegable de alertas del bot médico revisor.
 *
 * Muestra el recuento de alertas como título del acordeón (colapsado por
 * defecto). Al expandir, lista cada alerta en un ítem con estilo ámbar.
 * Accesible: usa aria-expanded, aria-controls e id en el panel.
 */

import { useState } from "react";
import { AlertTriangle, ChevronDown, Flag } from "lucide-react";

/** Props del componente. */
interface ReviewerFlagsAccordionProps {
  /** Lista de mensajes de alerta del bot revisor. */
  flags: string[];
}

/**
 * Acordeón de alertas del bot médico revisor. Colapsado por defecto.
 *
 * @param props flags — lista de strings de alerta
 * @returns el acordeón accesible con las alertas en color ámbar
 */
export function ReviewerFlagsAccordion({
  flags,
}: ReviewerFlagsAccordionProps): JSX.Element {
  const [open, setOpen] = useState<boolean>(false);
  const panelId = "reviewer-flags-panel";
  const triggerId = "reviewer-flags-trigger";

  return (
    <div
      className="rounded-xl border border-amber-500/30 bg-amber-500/5"
      role="region"
      aria-label={`Alertas del bot revisor — ${flags.length} alertas`}
    >
      {/* Botón del acordeón */}
      <button
        id={triggerId}
        type="button"
        onClick={() => { setOpen((prev) => !prev); }}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-inset"
      >
        <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-amber-400">
          <Flag aria-hidden={true} className="h-3.5 w-3.5 shrink-0" />
          Alertas del bot ({flags.length})
        </span>
        <ChevronDown
          aria-hidden={true}
          className={`h-4 w-4 shrink-0 text-amber-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {/* Panel colapsable */}
      {open && (
        <div
          id={panelId}
          role="list"
          aria-labelledby={triggerId}
          className="space-y-1.5 border-t border-amber-500/20 px-4 pb-4 pt-3"
        >
          {flags.map((flag) => (
            <div
              key={flag}
              role="listitem"
              className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-sm text-amber-300"
            >
              <AlertTriangle
                aria-hidden={true}
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
              />
              {flag}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
