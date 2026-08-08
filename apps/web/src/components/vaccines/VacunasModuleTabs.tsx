"use client";

/**
 * VacunasModuleTabs — segmented control que unifica el módulo de Vacunas.
 *
 * Muestra dos pestañas: "Calendario" (→ /vacunacion) y "Fichas" (→ /vacunas).
 * La pestaña activa se determina con `usePathname`:
 *   - Pathname comienza por `/vacunacion` → Calendario activo.
 *   - Pathname comienza por `/vacunas`    → Fichas activo.
 *
 * Accesibilidad:
 *   - `role="tablist"` en el contenedor.
 *   - Cada enlace tiene `role="tab"` y `aria-current="page"` cuando está activo.
 *   - Los enlaces son `<Link>` de Next.js para prefetch y SPA navigation.
 *
 * Estilo "Clinical Minimal": usa tokens `surface`, `border`, `primary`,
 * `text` y `text-muted` para coherencia con el resto de la app.
 * El modo oscuro está cubierto por los mismos tokens (dark-first por defecto).
 */

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Definición de cada pestaña del módulo de Vacunas. */
interface VacunaTab {
  /** Ruta de destino. */
  href: string;
  /** Etiqueta visible. */
  label: string;
  /** Prefijo de pathname que activa esta pestaña. */
  matchPrefix: string;
}

/** Pestañas del módulo, en orden de presentación. */
const TABS: VacunaTab[] = [
  {
    href: "/vacunacion",
    label: "Calendario",
    matchPrefix: "/vacunacion",
  },
  {
    href: "/vacunas",
    label: "Fichas",
    matchPrefix: "/vacunas",
  },
];

/**
 * Segmented control para navegar entre las secciones del módulo de Vacunas.
 *
 * Se coloca bajo el encabezado de cada página del módulo (/vacunacion y /vacunas)
 * para que el usuario pueda alternar entre el Calendario y las Fichas sin perder
 * el contexto visual de la sección.
 *
 * @returns el control de tabs de navegación del módulo
 */
export function VacunasModuleTabs(): JSX.Element {
  const pathname = usePathname();

  return (
    <div
      role="tablist"
      aria-label="Secciones del módulo de Vacunas"
      className="mt-6 inline-flex rounded-xl border border-border bg-surface p-1"
    >
      {TABS.map((tab) => {
        // Una pestaña está activa si el pathname comienza por su prefijo.
        const isActive =
          pathname === tab.matchPrefix ||
          pathname.startsWith(tab.matchPrefix + "/");

        return (
          <Link
            key={tab.href}
            href={tab.href}
            role="tab"
            aria-current={isActive ? "page" : undefined}
            aria-selected={isActive}
            className={[
              "rounded-lg px-4 py-1.5 text-sm font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              "focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              isActive
                ? "bg-primary text-white"
                : "text-text-muted hover:bg-surface-elevated hover:text-text",
            ].join(" ")}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
